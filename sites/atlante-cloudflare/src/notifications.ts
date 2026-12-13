type Link={access:string,channel:string,key:CryptoKey}
export type Status={publicKey:string|null,currentId:string|null,at?:number,state:string,lastSent?:number,testAt?:number}
const text=new TextEncoder()
const hex=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')
async function request(link:Link,path:string,method='GET',headers:Record<string,string>={},body?:ArrayBuffer){
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),16000)
  try {
    const r=await fetch('/sync/'+path,{method,headers:{'X-Atlante-Channel':link.channel,'Authorization':'Bearer '+link.access,...headers},
      mode:'same-origin',credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'same-origin',body,signal:ctrl.signal})
    if(r.status===409)throw Error('La registrazione è cambiata. Verifica il dispositivo e riprova.')
    if(!r.ok)throw Error('Servizio notifiche non disponibile. Riapri Atlante con una connessione.')
    return r
  }finally{clearTimeout(timer)}
}
export async function notificationStatus(link:Link):Promise<Status>{
  return (await request(link,'push-state')).json()
}
export async function preferences(link:Link,id:string,sub:PushSubscription){
  const r=await request(link,'push')
  if(r.headers.get('X-Atlante-Id')!==id)throw Error('Registrazione aggiornata. Riprova.')
  const raw=await r.arrayBuffer()
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.slice(0,12),additionalData:text.encode('push:'+id)},link.key,raw.slice(12))
  const config=JSON.parse(new TextDecoder().decode(data))
  return config.subscription.endpoint===sub.endpoint?config.kinds as string[]:null
}
export async function subscribe(link:Link,status:Status,kinds:string[],test:boolean,reg:ServiceWorkerRegistration,replace:boolean){
  if(!status.publicKey)throw Error('Attendi il collegamento al Mac.')
  if(Notification.permission!=='granted'&&await Notification.requestPermission()!=='granted')throw Error('Autorizza le notifiche nelle impostazioni del dispositivo.')
  const key=Uint8Array.from(atob(status.publicKey.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0))
  const manager=reg.pushManager
  let sub=await manager.getSubscription()
  if(status.currentId&&!replace&&(!sub||!await preferences(link,status.currentId,sub)))throw Error('La registrazione è cambiata. Riapri le impostazioni.')
  if(sub&&status.state==='expired'||sub?.options?.applicationServerKey&&new Uint8Array(sub.options.applicationServerKey).some((b,i)=>b!==key[i])){
    await sub!.unsubscribe()
    sub=null
  }
  sub??=await manager.subscribe({userVisibleOnly:true,applicationServerKey:key})
  if(!/^https:\/\/(?:web\.push\.apple\.com|fcm\.googleapis\.com)\//.test(sub.endpoint)){
    await sub.unsubscribe()
    throw Error('Questo servizio di notifiche non è supportato. Usa Atlante dalla schermata Home di iPhone.')
  }
  const id=hex(),iv=crypto.getRandomValues(new Uint8Array(12))
  const data=text.encode(JSON.stringify({subscription:sub.toJSON(),kinds,test,at:Date.now()}))
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:text.encode('push:'+id)},link.key,data)
  const bytes=new Uint8Array(iv.length+encrypted.byteLength)
  bytes.set(iv);bytes.set(new Uint8Array(encrypted),12)
  await request(link,'push','PUT',{'X-Atlante-Id':id,'Content-Type':'application/octet-stream',
    ...(status.currentId?{'X-Atlante-Previous':status.currentId}:{})},bytes.buffer)
  return id
}
export async function unsubscribe(link:Link,id?:string){
  const reg=await navigator.serviceWorker?.getRegistration()
  const sub=await reg?.pushManager?.getSubscription()
  if(!sub&&!id)return
  const current=id||(await notificationStatus(link)).currentId
  if(current&&(id||(sub&&await preferences(link,current,sub))))await request(link,'push','DELETE',{'X-Atlante-Id':current})
  if(sub)await sub.unsubscribe()
}
