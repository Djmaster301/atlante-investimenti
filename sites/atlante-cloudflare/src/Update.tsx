import {useEffect,useState} from 'react'
import {RefreshCw} from 'lucide-react'
import {offlineReady} from './device'
import {useLink} from './sync'

export function Update({busy}:{busy:boolean}){
  const [waiting,set]=useState<ServiceWorker|null>(null),[changing,apply]=useState(false)
  const sync=useLink()
  useEffect(()=>{
    if(!('serviceWorker' in navigator))return
    const sw=navigator.serviceWorker
    let reg:ServiceWorkerRegistration,observed:ServiceWorker,active=true,last=Date.now()
    const inspect=()=>{
      if(!active||!reg)return
      if(sw.controller&&reg.waiting)set(reg.waiting)
      if(reg.installing&&observed!==reg.installing){
        observed?.removeEventListener('statechange',inspect)
        observed=reg.installing
        observed.addEventListener('statechange',inspect)
      }
    }
    const resume=()=>{
      if(!document.hidden&&reg&&Date.now()-last>900000){
        last=Date.now()
        reg.update().catch(()=>{})
      }
    }
    offlineReady.then(()=>sw.getRegistration()).then(r=>{
      if(!active||!r)return
      reg=r;reg.addEventListener('updatefound',inspect);inspect()
    }).catch(()=>{})
    document.addEventListener('visibilitychange',resume)
    return ()=>{
      active=false
      document.removeEventListener('visibilitychange',resume)
      reg?.removeEventListener('updatefound',inspect)
      observed?.removeEventListener('statechange',inspect)
    }
  },[])
  if(!waiting)return null
  return <div className="notice update-row" role="status">
    <span>Nuova versione disponibile. Salva le modifiche prima di ricaricare.</span>
    <button className="secondary" disabled={changing||busy||sync.busy||sync.pending} onClick={()=>{
      if(waiting.state==='activated'||waiting.state==='redundant'){location.reload();return}
      apply(true)
      navigator.serviceWorker.addEventListener('controllerchange',()=>location.reload(),{once:true})
      waiting.postMessage({type:'ACTIVATE_UPDATE'})
    }}><RefreshCw size={15}/> {changing?'Aggiornamento…':'Aggiorna app'}</button>
  </div>
}
