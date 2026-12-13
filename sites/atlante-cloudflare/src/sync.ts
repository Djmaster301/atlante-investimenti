import {unsubscribe} from './notifications'
import {isProtected,syncKey,syncAccess,phoneCredential} from './vault'
import {useEffect,useState} from 'react'

const text=new TextEncoder()
const hex=(input:ArrayBuffer)=>[...new Uint8Array(input)].map(x=>x.toString(16).padStart(2,'0')).join('')
const sha=(x:string)=>crypto.subtle.digest('SHA-256',text.encode(x))
type Pair={access:string,key:CryptoKey,channel:string}
type Execute=(path:string,b?:any)=>Promise<any>
type State={message:string,last:number,seen:number,pending:boolean,busy:boolean,offline:boolean}
const flag='atlante-linked-v1'
export const channel=localStorage.getItem(flag)||''
export const paired=/^[0-9a-f]{64}$/.test(channel)
const waitKey='awaiting-'+channel
let state:State={message:'',last:0,seen:0,pending:false,busy:false,offline:false}
const watchers=new Set<(s:State)=>void>()
function announce(patch:Partial<State>){
  state={...state,...patch}
  for(const notify of watchers)notify(state)
}
export function useLink(){
  const [s,set]=useState(state)
  useEffect(()=>{watchers.add(set);set(state);return ()=>{watchers.delete(set)}},[])
  return s
}
async function keyring(action:'get'|'put'|'delete',item?:Pair):Promise<Pair>{
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('atlante-keyring',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('key')
    req.onerror=()=>reject(Error('Portachiavi locale non disponibile.'))
    req.onsuccess=()=>{
      const db=req.result
      const tx=db.transaction('key',action==='get'?'readonly':'readwrite'), store=tx.objectStore('key')
      const op=action==='get'?store.get('pair'):action==='delete'?store.delete('pair'):store.put(item,'pair')
      tx.oncomplete=()=>{db.close();resolve(op.result as Pair)}
      tx.onabort=()=>{db.close();reject(Error('Impossibile salvare la chiave su questo dispositivo.'))}
    }
  })
}
async function request(pair:Pair,path:string,extra:Record<string,string>={},body?:ArrayBuffer){
  if(!navigator.onLine)throw Error('Senza connessione. Ultima copia in sola lettura.')
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),30000)
  try{
    const r=await fetch('/sync/'+path,{method:body?'PUT':'GET',headers:{'X-Atlante-Channel':pair.channel,'Authorization':'Bearer '+pair.access,...extra,...(body?{'Content-Type':'application/octet-stream'}:{})},credentials:'same-origin',referrerPolicy:'same-origin',mode:'same-origin',redirect:'error',cache:'no-store',signal:ctrl.signal,body})
    if(r.status===403)throw Error('Codice non riconosciuto o accesso scaduto. Verifica il codice sul Mac.')
    if(r.status===409)throw Error('Archivio cambiato o modifica già in attesa. Sincronizza prima di continuare.')
    if(!r.ok||r.headers.get('content-type')?.includes('text/html'))throw Error('Servizio di sincronizzazione non disponibile. Riapri Atlante online.')
    return r
  }catch(e:any){
    if(e instanceof TypeError||ctrl.signal.aborted)throw Error('Collegamento interrotto. Riapri Atlante online per controllare lo stato.')
    throw e
  }finally{clearTimeout(timer)}
}
async function snapshot(pair:Pair,version:string){
  const r=await request(pair,'snapshot',{'X-Atlante-Version':version})
  const bytes=new Uint8Array(await r.arrayBuffer())
  if(bytes.length>33554432||bytes.length<29)throw Error('Dimensione archivio non valida.')
  const data=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:text.encode('snapshot:'+version)},pair.key,bytes.slice(12)))
  const n=data.indexOf(10)
  if(n<1||n>8192)throw Error('Copia non riconosciuta.')
  const meta=JSON.parse(new TextDecoder().decode(data.slice(0,n)))
  if(!Number.isFinite(meta.at))throw Error('Data mancante nella copia.')
  return {meta,bytes:data.slice(n+1).buffer}
}
export async function connect(code:string){
  const clean=code.toLowerCase().replace(/[\s-]/g,'')
  if(!/^[a-f0-9]{32}$/.test(clean))throw Error('Servono i 32 caratteri del codice mostrato sul Mac.')
  const raw=await sha('atlante-key:'+clean)
  const pair={access:await phoneCredential(raw),channel:hex(await sha('atlante-channel:'+clean)),key:await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt'])}
  const status=await (await request(pair,'status')).json()
  if(!status.version)throw Error('Codice non riconosciuto o prima copia non ancora pronta. Controlla il Mac.')
  await snapshot(pair,status.version)
  await keyring('put',pair)
  localStorage.setItem(flag,pair.channel)
  history.replaceState(null,'',location.pathname)
  location.reload()
}
export async function disconnect(){
  if(inFlight||state.pending||state.busy)throw Error('Attendi la conclusione della sincronizzazione.')
  try{await unsubscribe(accessSync())}catch{throw Error('Disattiva prima le notifiche con una connessione attiva.')}
  await keyring('delete')
  localStorage.removeItem('atlante-receipt-'+channel)
  localStorage.removeItem(flag)
  indexedDB.deleteDatabase('atlante-replica-'+channel)
  location.reload()
}
let identity:Pair, version='',localExecute:Execute
let checking:Promise<void>|undefined
let waiting=false
let lastAck:any
let inFlight=false
function changed(){window.dispatchEvent(new CustomEvent('atlante-changed'))}
async function receive(){
  if(!identity||!localExecute)return
  const status=await(await request(identity,'status')).json()
  if(!status.version||!/^[a-f0-9]{32}$/.test(status.version))throw Error('Il Mac non ha ancora pubblicato una copia.')
  const recent=Date.now()-status.seen<140000
  if(status.version!==version){
    announce({busy:true,message:'Ricezione dal Mac…'})
    const {meta,bytes}=await snapshot(identity,status.version)
    if(meta.at<state.last)throw Error('Ricevuta una copia precedente. È stata mantenuta quella più recente.')
    const checked=await localExecute('/api/inspect',bytes)
    await localExecute('/api/restore',{mode:'full',signature:checked.signature,replica:{version:status.version,at:meta.at,ack:meta.ack}})
    version=status.version
    lastAck=meta.ack
    announce({last:meta.at})
    changed()
  }
  const sent=localStorage.getItem(waitKey)
  const acked=!!sent&&lastAck?.id===sent
  if(acked){
    localStorage.removeItem(waitKey)
    if(!waiting)window.dispatchEvent(new CustomEvent('atlante-message',{detail:lastAck.error||'Modifica confermata dal Mac'}))
    localStorage.setItem('atlante-receipt-'+channel,JSON.stringify({error:lastAck.error||null,at:Date.now()}))
  }
  if(sent&&!acked&&!status.pending){
    localStorage.removeItem(waitKey)
    localStorage.setItem('atlante-receipt-'+channel,JSON.stringify({error:'Conferma non ricevuta. Verifica il registro prima di ripetere l’operazione.',at:Date.now()}))
  }
  const pending=!!status.pending&&!acked
  announce({seen:status.seen,pending,busy:false,offline:false,message:pending?'Modifica in attesa del Mac':recent?'Sincronizzato con il Mac':'Ultima copia · Mac non raggiungibile'})
}
export async function pull(){
  if(!paired)return
  if(!checking)checking=receive().catch((e:any)=>{
    announce({offline:true,busy:false,message:e.message||'Sincronizzazione sospesa'})
    if(!version)throw e
  }).finally(()=>{checking=undefined})
  return checking
}
let boot:Promise<void>|undefined
export function startSync(execute:Execute){
  if(!paired)return Promise.resolve()
  return boot??=(async()=>{
    localExecute=execute
    identity=isProtected()?{channel,key:syncKey()!,access:syncAccess()!}:await keyring('get')
    if(!identity?.access||identity.channel!==channel)throw Error('Riassocia il Mac per accedere ai dati.')
    const saved=await execute('/api/replica')
    version=saved?.version||''
    lastAck=saved?.ack
    if(version)announce({last:saved.at,message:'Verifica della copia…'})
    if(!version)await pull()
    else void pull().catch(()=>{})
    const check=()=>{if(!document.hidden&&!waiting)void pull().catch(()=>{})}
    window.addEventListener('online',check)
    window.addEventListener('offline',()=>announce({offline:true,message:'Senza connessione · sola lettura'}))
    document.addEventListener('visibilitychange',check)
    window.setInterval(check,15000)
  })()
}
const mutations=new Set(['prefs','screen-save','screen-drop','alert-rule','drop-rule','feedback','check','movements','void','undo-quote','quote','hypothesis','lesson','lab/register','lab/stop','batch-ai','refresh'])
export async function linkedApi(execute:Execute,url:string,body:any){
  const path=url.slice(5)
  await startSync(execute)
  if(['kraken','restore','inspect'].includes(path))throw Error('La copia sincronizzata si aggiorna dal Mac.')
  if(!mutations.has(path))return execute(url,body)
  if(inFlight||state.pending||state.busy)throw Error('Attendi la conferma del Mac prima di inviare altre modifiche.')
  if(!navigator.onLine)throw Error('Riconnettiti per inviare modifiche al Mac.')
  inFlight=true
  try{
    if(localStorage.getItem(waitKey)){
      await pull()
      if(localStorage.getItem(waitKey)){
        throw Error('Controlla la richiesta precedente in Impostazioni prima di inviarne altre.')
      }
    }
    const id=hex(crypto.getRandomValues(new Uint8Array(16)).buffer)
    const iv=crypto.getRandomValues(new Uint8Array(12))
    const part=text.encode(JSON.stringify({version,route:path,body,id,at:Date.now()}))
    const block=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:text.encode('pending:'+id)},identity.key,part)
    const bytes=new Uint8Array(block.byteLength+12)
    bytes.set(iv);bytes.set(new Uint8Array(block),12)
    localStorage.setItem(waitKey,id)
    waiting=true
    announce({busy:true,message:'Invio al Mac…'})
    try{
      await request(identity,'pending',{'X-Atlante-Version':version,'X-Atlante-Id':id},bytes.buffer)
    }catch(e:any){
      announce({busy:false,message:e.message})
      await pull()
      throw e
    }
    announce({pending:true,busy:false,message:'In attesa della conferma del Mac…'})
    const until=Date.now()+24000
    do{
      await new Promise(r=>setTimeout(r,2000))
      await pull()
      if(lastAck?.id===id){
        if(lastAck.error)throw Error(lastAck.error)
        if(path==='hypothesis'||path==='lesson')return execute('/api/diary')
        if(path.startsWith('lab/'))return execute('/api/lab/status')
        if(path==='batch-ai'||path==='refresh')return {message:'Richiesta accettata. I risultati arriveranno dal Mac.'}
        return execute('/api/home')
      }
      if(state.offline||Date.now()-state.seen>140000)break
    }while(Date.now()<until)
    throw Error('Modifica inviata. Non ripeterla. Controlla la conferma in Impostazioni.')
  }finally{waiting=false;inFlight=false}
}
export function receipt(){
  try{return JSON.parse(localStorage.getItem('atlante-receipt-'+channel)||'null')}catch{return null}
}

export async function syncKeyStorage(enabled:boolean){
  if(!paired)return
  if(enabled){
    if(!identity?.key)throw Error('Collega di nuovo il Mac.')
    await keyring('put',identity)
  }else await keyring('delete')
}
export function accessSync(){
  if(!paired||!identity?.key)throw Error('Prima collega il Mac.')
  return identity
}
export function canChangeSecurity(){
  return !inFlight&&!state.busy&&!state.pending
}
