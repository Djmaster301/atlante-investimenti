import {createECDH,randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import {keys} from '../../../atlante-sync/protocol.mjs'
import {decodeSubscription} from '../../../atlante-sync/notify.mjs'
export async function setup(ctx,p,env,worker,url,code){
  const cdp=await ctx.newCDPSession(p)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',ctap2Version:'ctap2_1',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,hasPrf:true,automaticPresenceSimulation:true}})
  const pub=()=>createECDH('prime256v1').generateKeys().toString('base64url')
  const config={subscription:{endpoint:'https://web.push.apple.com/synthetic',keys:{auth:randomBytes(16).toString('base64url'),p256dh:pub()}}}
  await ctx.addInitScript(({subscription})=>{
    const current=()=>sessionStorage.mockSub?{
      endpoint:subscription.endpoint,unsubscribe:async()=>{sessionStorage.removeItem('mockSub');return true},
      toJSON:()=>subscription
    }:null
    Object.defineProperty(window,'Notification',{value:{
      get permission(){return sessionStorage.allowed?'granted':'default'},
      requestPermission:async()=>{sessionStorage.allowed='yes';return 'granted'}
    }})
    PushManager.prototype.getSubscription=async()=>current()
    PushManager.prototype.subscribe=async options=>{
      if(!options.userVisibleOnly||options.applicationServerKey.length!==65||!sessionStorage.allowed)throw Error('Missing consent')
      sessionStorage.mockSub='yes';return current()
    }
  },config)
  const {channel,key}=keys({code,token:'local',url})
  const headers={'Authorization':'Bearer '+env.macToken,'X-Atlante-Channel':channel,'Content-Type':'application/json'}
  const publicKey=pub()
  const publish=async(id,state,testAt=null)=>{
    const response=await worker.fetch(new Request(url+'/sync/push-state',{method:'PUT',headers,body:JSON.stringify({id,state,at:Date.now(),publicKey,testAt,lastSent:null})}),env)
    assert.equal(response.status,200)
  }
  await publish(null,'idle')
  return async()=>{
    const button=name=>p.getByRole('button',{name,exact:true})
    const card=p.locator('.push-panel')
    const get=async()=>{
      const res=await worker.fetch(new Request(url+'/sync/push',{headers}),env)
      if(res.status===204)return null
      const id=res.headers.get('X-Atlante-Id'),bytes=Buffer.from(await res.arrayBuffer())
      assert(!bytes.includes('synthetic'))
      return {...decodeSubscription(key,id,bytes),id}
    }
    await button('Attiva notifiche').waitFor()
    assert(!await p.evaluate(()=>sessionStorage.allowed))
    await card.scrollIntoViewIfNeeded()
    await p.screenshot({path:'/tmp/at-phone-config.png'})
    await button('Attiva notifiche').click()
    await button('Invia prova').waitFor()
    const before=await get()
    assert.equal(before.test,false)
    assert(before.kinds.includes('custom'))
    await card.getByLabel('Notizie e mercati').check()
    await button('Salva categorie').click()
    await button('Invia prova').waitFor()
    const after=await get()
    assert(after.kinds.includes('news'))
    assert.notEqual(before.id,after.id)
    await publish(after.id,'ready')
    await p.reload()
    await button('Invia prova').click()
    await card.getByText('In attesa del Mac').waitFor()
    const sent=await get()
    assert.equal(sent.test,true)
    await publish(sent.id,'sent',Date.now())
    await p.reload()
    await card.getByText(/Prova accettata/).waitFor()
    await button('Disattiva notifiche').click()
    await button('Attiva notifiche').waitFor()
    assert.equal(await get(),null)
    assert(!await p.evaluate(()=>sessionStorage.mockSub))
    console.log('Push consent, private registration, categories, test and revocation OK')
    await button('Configura').first().click()
    await p.getByLabel('Codice di abbinamento del Mac').fill(code)
    await p.getByLabel('Ho conservato il codice di recupero').check()
    await button('Crea passkey').click()
    await button('Conferma e proteggi').click()
    await button('Sblocca con passkey').waitFor()
    const saved=()=>p.evaluate(()=>new Promise(resolve=>{
      const r=indexedDB.open('atlante-keyring',1)
      r.onsuccess=()=>{
        const db=r.result,op=db.transaction('key').objectStore('key').get('pair')
        op.onsuccess=()=>{db.close();resolve(!!op.result)}
      }
    }))
    assert.equal(await saved(),false)
    await button('Sblocca con passkey').click()
    await button('Sincronizza').click()
    await p.getByText(/Sincronizzato con il Mac/).first().waitFor()
    await button('Blocca adesso').click()
    await button('Usa il codice di recupero').click()
    await p.locator('input[type=password]').fill(code)
    await button('Sblocca con il codice').click()
    await button('Gestisci').click()
    await p.getByLabel('Confermo di voler disattivare il blocco').check()
    await button('Disattiva protezione').click()
    await button('Configura').first().waitFor()
    assert.equal(await saved(),true)
    console.log('Linked copy, key protection, passkey, Mac code recovery, unlocking and sync OK')
  }
}
