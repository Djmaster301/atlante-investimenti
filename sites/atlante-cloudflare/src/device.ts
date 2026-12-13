import {dataKey} from './vault'
import {paired,channel,linkedApi} from './sync'
let engine:Worker|undefined, seq=0
const calls = new Map<number, { resolve:(x:any)=>void, reject:(e:Error)=>void }>()
async function localApi(url:string,body?:any):Promise<any>{
  if(!url.startsWith('/api/')) throw Error('Percorso non supportato')
  if(!engine){
    engine=new Worker('/phone-worker.mjs',{type:'module'})
    engine.onmessage=({data})=>{
      const cb=calls.get(data.id)
      calls.delete(data.id)
      if(data.stale) window.dispatchEvent(new CustomEvent('storageError',{detail:data.error}))
      if(data.error) cb?.reject(Error(data.error))
      else cb?.resolve(data.value)
    }
    engine.onerror=()=>{
      for(const cb of calls.values())cb.reject(Error('Motore locale non disponibile. Riapri con una connessione.'))
      calls.clear()
      engine?.terminate()
      engine=undefined
    }
  }
  return new Promise((resolve,reject)=>{
    const id=++seq
    calls.set(id,{resolve,reject})
    engine!.postMessage({id,storageKey:dataKey(),channel:paired?channel:null,path:url.slice(5),body},body instanceof ArrayBuffer?[body]:[])
  })
}
export const offlineReady = (async()=>{
  if (!('serviceWorker' in navigator)) return false
  try{
    const sw=navigator.serviceWorker
    const current=await sw.getRegistration()
    if(current?.active){
      if(navigator.onLine)current.update().catch(()=>{})
      return true
    }
    const r=await sw.register('/sw.js',{updateViaCache:'none'})
    if(r.installing?.state==='redundant')return false
    return await Promise.race([navigator.serviceWorker.ready.then(()=>true),new Promise<boolean>(resolve=>setTimeout(()=>resolve(false),90000))])
  }catch{return false}
})()

export function deviceApi(url:string,body?:any){
  return paired?linkedApi(localApi,url,body):localApi(url,body)
}

export function protectFiles(key:CryptoKey|null,vault:any){
  return localApi('/api/set-vault',{key,vault})
}
