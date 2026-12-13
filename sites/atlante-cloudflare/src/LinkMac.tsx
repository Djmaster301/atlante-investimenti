import {isProtected} from './vault'
import {useState} from 'react'
import { Laptop, RefreshCw, ShieldCheck, Unlink, Download, CloudOff } from 'lucide-react'
import {api,stamp} from './base'
import {connect,disconnect,paired,pull,receipt,useLink} from './sync'

export function LinkBar({go}:any){
  const sync=useLink()
  const Indicator=sync.offline?CloudOff:sync.busy?RefreshCw:Laptop
  if(import.meta.env.VITE_STANDALONE==='1')return <button className="link-bar" onClick={()=>go('settings')}>
    <ShieldCheck size={17}/><span>Dati salvati su questo dispositivo</span><b>Gestisci</b>
  </button>
  const ack=receipt()
  return <button className={'link-bar '+(sync.pending||sync.offline||ack?.error?'delayed':'')} onClick={()=>go('settings')}>
    <Indicator size={17} className={sync.busy?'spin':''}/>
    <span>{paired?(sync.message||'Verifica del Mac…'):'Collega il tuo Mac'}
      {paired&&ack?.error&&<small>Ultima modifica da verificare</small>}
    </span>
    <b>{paired?(sync.last?new Date(sync.last).toLocaleTimeString('it-IT',{hour:'2-digit',minute:'2-digit'}):'Stato'):'Configura'}</b>
  </button>
}
export function LinkMac({backup}:any){
  const sync=useLink(),last=receipt()
  const [code,setCode]=useState(''),[msg,tell]=useState(''),[busy,lock]=useState(false),[asking,ask]=useState(false)
  async function run(action:()=>Promise<any>){
    lock(true);tell('')
    try{const r=await action();if(r?.message)tell(r.message)}catch(e:any){tell(e.message)}finally{lock(false)}
  }
  if(import.meta.env.VITE_STANDALONE==='1')return <article className="card link-card">
    <h2><ShieldCheck size={18}/> Archivio sul dispositivo</h2>
    <p>Puoi esplorare il portafoglio di esempio e gestire un registro personale in questo browser. Usa una passkey per proteggerlo e conserva una copia ZIP prima di cambiare dispositivo.</p>
  </article>
  return <article className="card link-card">
    <div className="row fwrap"><h2><Laptop size={19}/> {paired?'Mac collegato':'Collega il tuo Mac'}</h2><ShieldCheck size={18}/></div>
    {!paired?<form onSubmit={e=>{e.preventDefault();run(()=>connect(code))}}>
      <p>Se hai configurato il servizio sul tuo Mac, apri <b>Collega iPhone</b>. Copia il codice e incollalo qui nell’app aperta dalla schermata Home.</p>
      <label>Codice di abbinamento
        <input required type="password" autoComplete="off" autoCorrect="off" spellCheck={false} autoCapitalize="none" inputMode="text" value={code} onChange={e=>setCode(e.target.value)} placeholder="32 caratteri" maxLength={70}/>
      </label>
      <button className="btn" disabled={busy||!code.trim()}>{busy?'Verifica in corso…':'Collega al Mac'}</button>
      <p className="hint">Il Mac mantiene il registro principale. Il canale di sincronizzazione è privato e cifrato. Il sito pubblico mostra solo dati di esempio ai nuovi visitatori. Le eventuali prove locali di questo dispositivo rimangono separate.</p>
    </form>:<>
      <p role="status">{sync.message}</p>
      <dl>
        <div><dt>Ultimo contatto del Mac</dt><dd>{sync.seen?stamp(new Date(sync.seen).toISOString()):'Da verificare'}</dd></div>
        <div><dt>Ultima copia ricevuta</dt><dd>{sync.last?stamp(new Date(sync.last).toISOString()):'In attesa'}</dd></div>
      </dl>
      {last&&<p className={last.error?'notice':'note'}>{last.error||'Ultima modifica confermata'} · {stamp(new Date(last.at).toISOString())}</p>}
      <p className="hint">L’iPhone verifica le modifiche quando riapri Atlante e ogni 15 secondi mentre è in primo piano. Tieni il Mac acceso, connesso e con Atlante attivo. I prezzi hanno una data propria in ogni scheda.</p>
      <div className="cluster fwrap">
        <button className="btn" disabled={busy||sync.busy} onClick={()=>run(pull)}><RefreshCw size={15}/>Sincronizza</button>
        <button className="secondary" disabled={busy||sync.pending||sync.busy||sync.offline} onClick={()=>run(()=>api('/api/refresh',{kind:'all'}))}>Aggiorna fonti sul Mac</button>
        <button className="secondary" disabled={busy} onClick={backup}><Download size={15}/>Esporta ZIP</button>
      </div>
      <p className="hint">{isProtected()?'Questa copia è protetta con passkey.':'Puoi proteggere questa copia con una passkey.'} Conserva il codice e i backup in un luogo privato.</p>
      {asking?<div className="notice">Scollegando questo dispositivo verranno rimosse la chiave, la copia sincronizzata locale e le notifiche di questo dispositivo. Il Mac e la copia cifrata online restano attivi.
        <div className="cluster fwrap"><button className="secondary" onClick={()=>ask(false)}>Annulla</button><button className="plain neg" onClick={()=>run(disconnect)}>Conferma e scollega</button></div>
      </div>:<button className="plain" disabled={sync.busy||sync.pending||busy} onClick={()=>ask(true)}><Unlink size={14}/> Scollega iPhone</button>}
    </>}
    {msg&&<p role="status" className="notice">{msg}</p>}
  </article>
}
