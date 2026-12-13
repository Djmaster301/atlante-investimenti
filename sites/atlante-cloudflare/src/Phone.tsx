import {useEffect,useRef,useState} from 'react'
import {CheckCircle2, CircleDashed, Download, RefreshCw, Smartphone, Upload, WifiOff, ShieldCheck, Database} from 'lucide-react'
import {api,Modal,stamp,date} from './base'
import {offlineReady} from './device'

const installed=()=>matchMedia('(display-mode: standalone)').matches || !!(navigator as any).standalone
let installEvent:any
window.addEventListener('beforeinstallprompt',(e)=>{
  e.preventDefault()
  installEvent=e
})
function Install({close}:any){
  const [possible,set]=useState(!!installEvent)
  return <Modal close={close}>
    <h2 className="pr">Atlante sulla schermata Home</h2>
    <p>Apri Atlante nel browser del telefono. Puoi usarlo subito con i dati di esempio.</p>
    {possible&&<button className="btn" onClick={async()=>{
      try{await installEvent.prompt(); await installEvent.userChoice}finally{installEvent=null;set(false)}
    }}><Download size={17}/>Installa Atlante</button>}
    <h3>iPhone · Safari</h3>
    <p>Tocca <b>Condividi</b> e scegli <b>Aggiungi alla schermata Home</b>. Se disponibile attiva <b>Apri come app web</b>, poi tocca <b>Aggiungi</b>.</p>
    <h3>Android · Chrome</h3>
    <p>Apri il menu <b>⋮</b>, scegli <b>Aggiungi a schermata Home</b> o <b>Installa app</b> e conferma.</p>
    <div className="note">Apri Atlante dall’icona mentre sei online e attendi “Disponibile offline”. Importa i dati personali dall’app installata. Il browser potrebbe usare un archivio separato.</div>
  </Modal>
}
export function PhoneStatus({go}:any){
  const [ready,set]=useState<boolean|null>(null),[online,connected]=useState(navigator.onLine),[guide,show]=useState(false)
  const [standalone,update]=useState(installed)
  useEffect(()=>{
    const refresh=()=>connected(navigator.onLine)
    const done=()=>{update(true);show(false)}
    offlineReady.then(set)
    window.addEventListener('online',refresh)
    window.addEventListener('offline',refresh)
    window.addEventListener('appinstalled',done)
    return ()=>{
      window.removeEventListener('online',refresh)
      window.removeEventListener('offline',refresh)
      window.removeEventListener('appinstalled',done)
    }
  },[])
  const Icon=ready===null?CircleDashed:ready?CheckCircle2:WifiOff
  return <div className="phone-status">
    <span role="status"><Icon size={15}/>{!online?'Senza connessione':ready==null?'Preparazione offline…':ready?'Disponibile offline':'Solo online'}</span>
    {standalone?<button onClick={()=>go('settings')}><Database size={14}/>Aggiorna dati</button>:<button onClick={()=>show(true)}><Smartphone size={15}/> Installa</button>}
    {guide&&<Install close={()=>show(false)}/>}
  </div>
}
export function PhoneTransfers({backup}:any){
  const [guide,show]=useState(false),[info,set]=useState<any>(),[busy,lock]=useState(false),[msg,status]=useState(''),[mode,choose]=useState('markets'),[agree,confirm]=useState(false)
  const abort=useRef<AbortController|null>(null)
  useEffect(()=>()=>{abort.current?.abort()},[])
  async function inspect(file?:File){
    if(!file)return
    set(null);choose('markets');confirm(false);lock(true);status('Controllo dell’archivio…')
    try{
      if(file.size>32*1024*1024)throw Error('Dimensione massima 32 MB.')
      const metadata=await api('/api/inspect',await file.arrayBuffer())
      set(metadata);status('')
    }catch(e:any){status('Backup non valido. '+e.message)}finally{lock(false)}
  }
  async function restore(){
    if(!info || ((mode==='full'||info.older>0)&&!agree))return
    lock(true);status('Salvataggio sul dispositivo…')
    try{
      await api('/api/restore',{mode,signature:info.signature})
      sessionStorage.setItem('transfer',mode==='full'?'Backup ripristinato.':'Mercati importati. Il registro del telefono è stato conservato.')
      location.reload()
    }catch(e:any){status(e.message);lock(false)}
  }
  async function crypto(){
    lock(true);status('Collegamento a Kraken…')
    const controller=new AbortController()
    abort.current=controller
    try{
      if(!navigator.onLine)throw Error('Per aggiornare le quotazioni connettiti a Internet.')
      const pairs:string[]=await api('/api/market-list')
      const body:Record<string,string>={}
      let failures=0
      for(const [i,t] of pairs.entries()){
        if(controller.signal.aborted) return
        if(!/^[A-Z0-9]{2,12}$/.test(t))continue
        status('Quotazioni in euro · '+(i+1)+' di '+pairs.length)
        const timer=setTimeout(()=>controller.abort(),15000)
        try{
          const r=await fetch('https://api.kraken.com/0/public/OHLC?pair='+(t==='BTC'?'XBT':t)+'EUR&interval=1440',{credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal})
          if(!r.ok)throw Error()
          body[t]=await r.text()
          failures=0
        }catch{
          if(++failures>=3||controller.signal.aborted)break
        }finally{clearTimeout(timer)}
        if(i+1<pairs.length)await new Promise(r=>setTimeout(r,1100))
      }
      if(controller.signal.aborted){status('Aggiornamento interrotto. Nessuna modifica.');return}
      if(!Object.keys(body).length)throw Error('Kraken non raggiungibile. Riprova o importa un backup dal Mac.')
      abort.current=null
      status('Verifica delle chiusure…')
      const result=await api('/api/kraken',body)
      sessionStorage.setItem('transfer','Serie verificate su Kraken · '+result.count+' di '+pairs.length+(result.count===pairs.length?'.':'. Per le altre restano i prezzi precedenti.'))
      location.reload()
    }catch(e:any){status(e.message)}finally{abort.current=null;lock(false)}
  }
  useEffect(()=>{
    status(sessionStorage.getItem('transfer')||'')
    sessionStorage.removeItem('transfer')
  },[])
  return <article className="card phone-transfers">
    <div className="row fwrap"><h2>Dati sul telefono</h2><button className="plain" onClick={()=>show(true)}><Smartphone size={16}/>Come installare</button></div>
    <p>Portafoglio, osservati e diario sono salvati su questo dispositivo. Il trasferimento con il Mac è manuale.</p>
    <p className="hint">Sul Mac apri Impostazioni, scarica il backup completo ZIP e trasferiscilo con AirDrop o tramite File. Selezionalo qui per verificarlo prima di importare.</p>
    <div className="cluster fwrap">
      <label className="btn file-pick"><Upload size={16}/>Importa dal Mac
        <input aria-label="Seleziona backup ZIP" type="file" accept=".zip,application/zip,application/x-zip-compressed" disabled={busy} onChange={(e)=>{inspect(e.target.files?.[0]);e.target.value=''}}/>
      </label>
      <button className="secondary" disabled={busy} onClick={backup}><Download size={16}/>Esporta ZIP</button>
    </div>
    {info&&<div className="transfer-options">
      <b><ShieldCheck size={16}/> Archivio verificato</b>
      <p>{stamp(info.at)} · {info.tickers} strumenti · {info.entries} movimenti registrati</p>
      <p>Chiusura più recente nel file · {date(info.lastDay,true)}</p>
      {info.older>0&&<p className="notice">Per {info.older} strumenti il telefono ha quotazioni più recenti. L’importazione le sostituirà con quelle precedenti.</p>}
      <fieldset disabled={busy}>
        <legend>Cosa vuoi trasferire?</legend>
        <label><input type="radio" name="mode" checked={mode==='markets'} onChange={()=>{choose('markets');confirm(false)}}/>Solo mercati, notizie e bilanci</label>
        <label><input type="radio" name="mode" checked={mode==='full'} onChange={()=>{choose('full');confirm(false)}}/>Tutto, inclusi registro e rapporti AI</label>
      </fieldset>
      {mode==='full'?<label className="notice"><input type="checkbox" checked={agree} onChange={e=>confirm(e.target.checked)}/>Confermo di voler sostituire tutti i dati e le preferenze del telefono. Ho salvato una copia di ciò che voglio conservare.</label>:info.older>0?<label className="notice"><input type="checkbox" checked={agree} onChange={e=>confirm(e.target.checked)}/>Confermo di voler usare le serie più vecchie.</label>:<p>Il registro del telefono rimane invariato.</p>}
      <div className="cluster fwrap">
        <button className="btn" disabled={busy||((mode==='full'||info.older>0)&&!agree)} onClick={restore}>{mode==='full'?'Sostituisci tutto':'Importa mercati'}</button>
        <button className="secondary" disabled={busy} onClick={()=>set(null)}>Annulla</button>
      </div>
    </div>}
    <p className="hint">Le quotazioni delle cripto supportate si possono verificare anche direttamente su Kraken. Vengono richieste tutte le coppie in euro disponibili nel catalogo, senza inviare il tuo portafoglio.</p>
    <div className="cluster fwrap">
      <button className="secondary" disabled={busy||!!info} onClick={crypto}><RefreshCw size={15}/>Aggiorna cripto</button>
      {busy&&abort.current&&<button className="plain" onClick={()=>abort.current?.abort()}>Interrompi</button>}
    </div>
    {msg&&<p role="status" className="note">{msg}</p>}
    <p className="hint">Puoi cifrare questo archivio con una passkey. I backup esportati restano in chiaro. Proteggi il telefono ed esporta una copia prima di rimuovere l’app o cancellare i dati del browser.</p>
    {guide&&<Install close={()=>show(false)}/>}
  </article>
}
