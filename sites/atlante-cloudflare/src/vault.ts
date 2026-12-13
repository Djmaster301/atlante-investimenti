// Device-only encryption. The host still authenticates visitors independently.
const encoder=new TextEncoder()
const keyName=localStorage.getItem('atlante-linked-v1')||''
const linked=/^[0-9a-f]{64}$/.test(keyName)
const dbName=linked?'atlante-replica-'+keyName:'atlante-device-v1'
export const modeName=linked?'Copia del Mac':'Archivio locale'
const random=(n:number)=>crypto.getRandomValues(new Uint8Array(n))
const sha=(text:string)=>crypto.subtle.digest('SHA-256',encoder.encode(text))
const hex=(input:ArrayBuffer)=>Array.from(new Uint8Array(input),x=>x.toString(16).padStart(2,'0')).join('')
const importAES=(raw:ArrayBuffer)=>crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt'])
export const generateCode=()=>hex(random(16).buffer).match(/.{4}/g)!.join(' ')
type CredentialRef={id:ArrayBuffer,salt:Uint8Array<ArrayBuffer>}
type Sealed={iv:Uint8Array<ArrayBuffer>,cipher:ArrayBuffer}
export type Vault=CredentialRef&{v:1,pass:Sealed,recovery:Sealed}
type Session={storage:CryptoKey,transport?:CryptoKey,access?:string}
let current:Vault|null=null, keys:Session|undefined
export const isProtected=()=>!!current
export const dataKey=()=>keys?.storage
export const syncKey=()=>keys?.transport
export const syncAccess=()=>keys?.access
export async function phoneCredential(raw:ArrayBuffer){
  return hex(await crypto.subtle.digest('SHA-256',raw))
}
export const supported=()=>!!(isSecureContext&&window.PublicKeyCredential&&navigator.credentials?.create&&navigator.credentials?.get&&crypto.subtle)
export const lockNow=()=>{
  if(!current)return
  document.documentElement.classList.add('curtained')
  keys=undefined
  location.reload()
}
export async function inspectVault():Promise<Vault|null>{
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(dbName,1)
    req.onupgradeneeded=()=>req.result.createObjectStore('files')
    const fail=()=>reject(Error('Impossibile controllare la protezione del dispositivo.'))
    req.onerror=fail
    req.onsuccess=()=>{
      const db=req.result
      const tx=db.transaction('files','readonly'), op=tx.objectStore('files').get('vault')
      tx.oncomplete=()=>{
        db.close()
        if(op.result!=null&&op.result.v!==1){fail();return}
        current=op.result??null
        resolve(current)
      }
      tx.onabort=()=>{db.close();fail()}
    }
  })
}
function params(iv:Uint8Array<ArrayBuffer>,purpose:string){
  return {name:'AES-GCM',iv,additionalData:encoder.encode('atlante:1:'+dbName+':'+purpose)}
}
async function seal(key:CryptoKey,plain:Uint8Array<ArrayBuffer>,purpose:string){
  const iv=random(12)
  return {iv,cipher:await crypto.subtle.encrypt(params(iv,purpose),key,plain)}
}
async function open(key:CryptoKey,data:Sealed,purpose:string){
  const raw=new Uint8Array(await crypto.subtle.decrypt(params(data.iv,purpose),key,data.cipher))
  try{
    if(raw.length!==(linked?64:32))throw Error('Chiave non compatibile.')
    return {storage:await importAES(raw.slice(0,32).buffer),transport:linked?await importAES(raw.slice(32).buffer):undefined,
      access:linked?await phoneCredential(raw.slice(32).buffer):undefined}
  }finally{raw.fill(0)}
}
function b64(raw:Uint8Array){
  return btoa(String.fromCharCode(...raw)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
}
function checkClient(credential:PublicKeyCredential,challenge:Uint8Array,type:string){
  const client=JSON.parse(new TextDecoder().decode(credential.response.clientDataJSON))
  if(client.origin!==location.origin||client.type!==type||client.crossOrigin||client.challenge!==b64(challenge))
    throw Error('Verifica della passkey non riuscita.')
}
const unsupported='Questa passkey non consente la cifratura. Usa Safari aggiornato con una passkey compatibile con PRF.'
export async function createPasskey():Promise<CredentialRef>{
  if(!supported())throw Error(unsupported)
  const challenge=random(32),user=random(24),salt=random(32)
  const c=await navigator.credentials.create({publicKey:{
    rp:{name:'Atlante',id:location.hostname},
    user:{id:user,name:'Atlante · '+modeName+' '+hex(user.buffer).slice(0,4),displayName:'Atlante · '+modeName},
    challenge,timeout:60000,attestation:'none',
    authenticatorSelection:{authenticatorAttachment:'platform',residentKey:'required',userVerification:'required'},
    pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
    extensions:{prf:{}} as AuthenticationExtensionsClientInputs
  }}) as PublicKeyCredential
  if(!c)throw Error('Creazione annullata.')
  checkClient(c,challenge,'webauthn.create')
  if((c.getClientExtensionResults() as any).prf?.enabled===false)throw Error(unsupported)
  return {id:c.rawId,salt}
}
async function prf(ref:CredentialRef){
  const challenge=random(32)
  const c=await navigator.credentials.get({publicKey:{
    challenge,rpId:location.hostname,timeout:60000,userVerification:'required',
    allowCredentials:[{type:'public-key',id:ref.id}],
    extensions:{prf:{eval:{first:ref.salt}}} as AuthenticationExtensionsClientInputs
  }}) as PublicKeyCredential
  if(!c)throw Error('Verifica annullata.')
  checkClient(c,challenge,'webauthn.get')
  const authData=new Uint8Array((c.response as AuthenticatorAssertionResponse).authenticatorData)
  if(hex(c.rawId)!==hex(ref.id)||authData.length<37||(authData[32]&5)!==5||hex(authData.slice(0,32).buffer)!==hex(await sha(location.hostname)))
    throw Error('Verifica del dispositivo non riuscita.')
  const result=(c.getClientExtensionResults() as any).prf?.results?.first
  if(!result||result.byteLength!==32)throw Error(unsupported)
  return importAES(result)
}
function cleanCode(code:string){
  const raw=code.toLowerCase().replace(/[\s-]/g,'')
  if(!/^[a-f0-9]{32}$/.test(raw))throw Error('Inserisci tutti i 32 caratteri del codice.')
  return raw
}
async function recoveryKey(code:string){
  const clean=cleanCode(code)
  if(linked&&hex(await sha('atlante-channel:'+clean))!==keyName)throw Error('Codice del Mac non valido.')
  return importAES(await sha('atlante-recovery-v1:'+dbName+':'+clean))
}
export async function makeVault(ref:CredentialRef,code:string){
  const wrap=await prf(ref), rescue=await recoveryKey(code)
  const raw=random(linked?64:32)
  try{
    if(linked)raw.set(new Uint8Array(await sha('atlante-key:'+cleanCode(code))),32)
    const vault:Vault={...ref,v:1,pass:await seal(wrap,raw,'pass'),recovery:await seal(rescue,raw,'recovery')}
    const session=await open(wrap,vault.pass,'pass')
    await open(rescue,vault.recovery,'recovery')
    return {vault,session}
  }finally{raw.fill(0)}
}
export async function unlock(code?:string){
  if(!current)throw Error('Archivio non disponibile.')
  if(code==null)keys=await open(await prf(current),current.pass,'pass')
  else keys=await open(await recoveryKey(code),current.recovery,'recovery')
}
export function displayError(e:any){
  if(e?.name==='NotAllowedError'||e?.name==='AbortError')return 'Verifica annullata o passkey non disponibile. Puoi riprovare o usare il recupero.'
  if(e?.name==='OperationError')return 'Chiave o codice non valido. I dati sono rimasti protetti.'
  if(e?.name==='NotSupportedError'||e?.name==='SecurityError')return unsupported
  return e?.message||'Operazione non riuscita.'
}
