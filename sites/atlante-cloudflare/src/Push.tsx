import {useEffect,useRef,useState} from 'react'
import {BellRing} from 'lucide-react'
import {accessSync,paired} from './sync'
import {notificationStatus,preferences,subscribe,unsubscribe,type Status} from './notifications'
const groups=[
  ['Soglie personali','custom'],['Prezzi e volumi','move','volume'],['Trimestrali','earnings'],
  ['Esiti del diario','outcome'],['Notizie e mercati','company','macro','insider','crypto','news'],['Qualità dei dati','stale']
]
const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(/Mac/.test(navigator.userAgent)&&navigator.maxTouchPoints>1)
const home=(navigator as any).standalone||matchMedia('(display-mode: standalone)').matches
const advice=ios&&!home?'Apri Atlante dalla schermata Home. In Safari scegli Condividi e Aggiungi alla schermata Home.':
  !paired?'Collega il Mac per ricevere nuovi avvisi anche con Atlante chiuso su iPhone.':
  !('PushManager' in window&&'Notification' in window&&'serviceWorker' in navigator)?'Su iPhone occorre iOS 16.4 o successivo e l’app aperta dalla schermata Home.':''
const when=(t:number)=>new Date(t).toLocaleString('it-IT',{dateStyle:'short',timeStyle:'short'})
export function PushCard(){
  const [info,setInfo]=useState<Status>(),[mine,setMine]=useState(false),[replace,setReplace]=useState(false)
  const [kinds,setKinds]=useState(['custom','move','volume','earnings']),[msg,tell]=useState(''),[busy,lock]=useState(false)
  const [failed,fail]=useState(false),[dirty,edit]=useState(false)
  const current=useRef<string|null>(undefined),serial=useRef(0),reg=useRef<ServiceWorkerRegistration>(undefined)
  async function check(){
    if(advice||document.hidden)return
    const n=++serial.current
    try{
      const link=accessSync(),s=await notificationStatus(link)
      const sw=await navigator.serviceWorker.getRegistration()
      if(!sw?.active||!sw.pushManager)throw Error()
      reg.current=sw
      if(n!==serial.current)return
      if(current.current!==s.currentId){
        const sub=await sw.pushManager.getSubscription()
        const previous=sub&&s.currentId?await preferences(link,s.currentId,sub):null
        if(n!==serial.current)return
        setMine(!!previous);setReplace(false);edit(false)
        if(previous)setKinds(previous)
        current.current=s.currentId
      }
      fail(false);setInfo(s)
    }catch{if(n===serial.current)fail(true)}
  }
  useEffect(()=>{
    if(advice||busy)return
    void check()
    const timer=setInterval(check,20000)
    document.addEventListener('visibilitychange',check)
    return ()=>{++serial.current;clearInterval(timer);document.removeEventListener('visibilitychange',check)}
  },[busy])
  async function save(mode:'activate'|'test'|'stop'){
    if(!info||!reg.current||busy)return
    ++serial.current;lock(true);tell('')
    try{
      if(mode==='stop'){
        await unsubscribe(accessSync(),info.currentId)
        tell('Registrazione rimossa. Il Mac non invierà altri avvisi a questo dispositivo.')
      }else{
        await subscribe(accessSync(),info,kinds,mode==='test',reg.current,replace)
        tell(mode==='test'?'Prova richiesta.':'Preferenze inviate. Il Mac controllerà i nuovi avvisi.')
      }
      current.current=undefined
    }catch(e){tell(e instanceof Error&&e.name==='Error'?e.message:'Operazione non riuscita. Controlla la rete e i permessi di Atlante.')}
    finally{lock(false)}
  }
  const other=!!info?.currentId&&!mine,denied=!advice&&Notification.permission==='denied'
  const state=info?.state,expired=state==='expired'
  const headline=advice?'Da configurare':failed?'Verifica sospesa':!info?'Verifica in corso…':other?'Su un altro dispositivo':
    !mine?'Disattivate':state==='pending'?'In attesa del Mac':expired?'Registrazione scaduta':state==='error'?'Invio da verificare':'Attive su questo dispositivo'
  return <article className="card feature-panel push-panel">
    <div className="feature-title"><span className="feature-icon"><BellRing size={21}/></span>
      <div><h2>Notifiche</h2><small>{headline}</small></div></div>
    {advice?<p>{advice}</p>:<>
      <p>Un avviso generico ti invita ad aprire Atlante. Titoli, importi e soglie restano fuori dalla schermata di blocco.</p>
      {failed?<p className="notice">Impossibile verificare il servizio. Controlla la connessione. <button className="plain" onClick={check}>Riprova</button></p>:
       info&&!info.publicKey?<p>Avvia il servizio notifiche sul Mac. Questa pagina si aggiorna automaticamente.</p>:
       info&&<>
        {Date.now()-info.at>300000&&<p className="notice">Mac non raggiungibile di recente. Gli avvisi richiedono il Mac attivo e connesso.</p>}
        {denied&&<p className="notice">Per autorizzare gli avvisi, apri Impostazioni → Notifiche → Atlante.</p>}
        {other&&<label className="feature-check"><input type="checkbox" checked={replace} onChange={e=>setReplace(e.target.checked)}/>Sostituisci l’altro dispositivo. Solo uno alla volta può ricevere notifiche.</label>}
        {(!other||replace)&&<>
          <fieldset disabled={busy||denied}><legend>Avvisami per</legend>
          {groups.map(([label,...keys])=><label key={label} className="feature-check">
            <input type="checkbox" checked={keys.every(k=>kinds.includes(k))} onChange={e=>{
              setKinds(e.target.checked?[...new Set([...kinds,...keys])]:kinds.filter(k=>!keys.includes(k)));edit(true);tell('')
            }}/>{label}</label>)}</fieldset>
          <div className="cluster fwrap">
            {(!mine||dirty||expired)&&<button className="btn" disabled={!kinds.length||busy||denied} onClick={()=>save('activate')}>{mine&&!expired?'Salva categorie':'Attiva notifiche'}</button>}
            {mine&&!expired&&!dirty&&<button className="secondary" disabled={busy||denied||state==='pending'} onClick={()=>save('test')}>Invia prova</button>}
            {mine&&<button className="plain neg" disabled={busy} onClick={()=>save('stop')}>Disattiva notifiche</button>}
          </div>
          {mine&&info.testAt&&<p>Prova accettata dal servizio di consegna il {when(info.testAt)}.</p>}
          {mine&&info.lastSent&&<p>Ultimo invio del Mac il {when(info.lastSent)}.</p>}
          {mine&&state==='error'&&<p className="notice">Il Mac segnala un problema. Controlla la connessione e riprova.</p>}
        </>}
       </>}
      <p role="status">{busy?'Attendi…':msg}</p>
    </>}
  </article>
}
