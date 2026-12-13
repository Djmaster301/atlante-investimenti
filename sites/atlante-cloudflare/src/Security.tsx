import {useEffect, useRef, useState, type ReactNode} from 'react'
import {Check, Copy, Fingerprint, KeyRound, LockKeyhole, ShieldCheck, X} from 'lucide-react'
import {paired,syncKeyStorage,canChangeSecurity} from './sync'
import {protectFiles} from './device'
import {createPasskey,displayError,generateCode,inspectVault,isProtected,lockNow,makeVault,modeName,supported,unlock} from './vault'

const privacyEvent='atlante-vault-updated'
function reloadAll(){
  localStorage.setItem(privacyEvent,crypto.randomUUID())
  document.documentElement.classList.add('curtained')
  location.reload()
}
function usePrivacy(active:boolean){
  useEffect(()=>{
    const doc=document.documentElement
    let hidden=0,last=Date.now(),timer=0
    const hide=()=>{if(!active)return; hidden=hidden||Date.now();doc.classList.add('curtained')}
    const check=()=>{
      if(!active)return
      if((hidden&&Date.now()-hidden>=30000)||Date.now()-last>=300000){lockNow();return}
      if(!document.hidden){hidden=0;doc.classList.remove('curtained')}
    }
    const visibility=()=>document.hidden?hide():check()
    function activity(){
      if(!active||document.hidden)return
      if(Date.now()-last>=300000){lockNow();return}
      last=Date.now()
    }
    const changed=(e:StorageEvent)=>{
      if(e.key===privacyEvent||e.key==='atlante-linked-v1'){doc.classList.add('curtained');location.reload()}
    }
    const events=['pointerdown','keydown','touchmove','wheel']
    if(active){
      timer=window.setInterval(check,5000)
      for(const event of events)window.addEventListener(event,activity,{passive:true})
      document.addEventListener('visibilitychange',visibility)
      window.addEventListener('pagehide',hide)
      window.addEventListener('pageshow',check)
      visibility()
    }
    window.addEventListener('storage',changed)
    return ()=>{
      clearInterval(timer)
      for(const event of events)window.removeEventListener(event,activity)
      document.removeEventListener('visibilitychange',visibility)
      window.removeEventListener('pagehide',hide)
      window.removeEventListener('pageshow',check)
      window.removeEventListener('storage',changed)
    }
  },[active])
}
export function Gate({children}:{children:ReactNode}){
  const [phase,set]=useState<'loading'|'locked'|'open'|'error'>('loading')
  const [recover,show]=useState(false),[code,type]=useState(''),[msg,tell]=useState(''),[busy,wait]=useState(false)
  useEffect(()=>{
    inspectVault().then(v=>set(v?'locked':'open')).catch(e=>{tell(displayError(e));set('error')})
  },[])
  usePrivacy(phase==='open'&&isProtected())
  async function enter(){
    wait(true);tell('')
    try{
      await unlock(recover?code:undefined)
      if(paired)await syncKeyStorage(false)
      type('');set('open')
    }catch(e){tell(displayError(e))}finally{wait(false)}
  }
  if(phase==='open')return children
  return <main className="lockscreen">
    <article>
      <img src="/mark.svg" width={60} alt=""/>
      <h1>Atlante</h1>
      {phase==='loading'?<p>Verifica dell’archivio…</p>:phase==='error'?<>
        <p role="alert">{msg}</p>
        <button className="btn" onClick={()=>location.reload()}>Riprova</button>
      </>:<>
        <p><LockKeyhole size={15}/> {modeName} · Accesso protetto</p>
        <form onSubmit={e=>{e.preventDefault();enter()}}>
          {recover?<label>{paired?'Codice di abbinamento del Mac':'Codice di recupero'}
            <input autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} required type="password" maxLength={70} value={code} onChange={e=>type(e.target.value)}/>
          </label>:<div className="lock-print"><Fingerprint size={58} strokeWidth={1.4}/></div>}
          {msg&&<p role="alert">{msg}</p>}
          <button className="btn" disabled={busy}>{busy?'Verifica…':recover?'Sblocca con il codice':'Sblocca con passkey'}</button>
          <button type="button" className="plain" disabled={busy} onClick={()=>{type('');tell('');show(!recover)}}>{recover?'Torna alla passkey':'Usa il codice di recupero'}</button>
        </form>
      </>}
    </article>
  </main>
}

export function SecurityCard(){
  const [expanded,show]=useState(false),[busy,wait]=useState(false),[msg,tell]=useState('')
  const [code,type]=useState(''),[ack,accept]=useState(false),[copied,copy]=useState(false)
  const [step,advance]=useState(false)
  const ref=useRef<Awaited<ReturnType<typeof createPasskey>>|null>(null)
  const enabled=isProtected()
  function toggle(){
    show(!expanded);tell('');copy(false);advance(false);ref.current=null;accept(false)
    type(!expanded&&!paired&&!enabled?generateCode():'')
  }
  async function change(){
    if(!canChangeSecurity()){tell('Attendi la conclusione della sincronizzazione.');return}
    wait(true);tell('')
    try{
      if(enabled){
        if(!ack)throw Error('Conferma prima di continuare.')
        if(paired)await syncKeyStorage(true)
        try{await protectFiles(null,null)}catch(e){if(paired)await syncKeyStorage(false);throw e}
        reloadAll()
      }else if(!step){
        if(!ack||!/^[a-f0-9]{32}$/i.test(code.replace(/[\s-]/g,'')))throw Error('Verifica il codice di recupero.')
        ref.current=await createPasskey()
        advance(true)
      }else if(ref.current){
        const {vault,session}=await makeVault(ref.current,code)
        if(!canChangeSecurity())throw Error('Sincronizzazione in corso. Riprova tra poco.')
        await protectFiles(session.storage,vault)
        if(paired){
          try{await syncKeyStorage(false)}catch{reloadAll();return}
        }
        reloadAll()
      }
    }catch(e){tell(displayError(e))}finally{wait(false)}
  }
  return <article className="card feature-panel">
    <div className="feature-title">
      <span className="feature-icon"><Fingerprint size={23}/></span>
      <div><h2>Passkey</h2><small>{enabled?'Protezione attiva':modeName+' · Blocco disattivato'}</small></div>
      {(enabled||supported())&&<button className="secondary" disabled={busy} onClick={toggle}>{expanded?<><X size={15}/>Chiudi</>:enabled?'Gestisci':'Configura'}</button>}
    </div>
    {!enabled&&!supported()?<p>Questo browser non offre le passkey. Apri Atlante in Safari aggiornato.</p>:enabled?
      <><p>Blocco dopo 30 secondi in background o 5 minuti di inattività. Le modifiche non salvate si perdono al blocco.</p>
       {!expanded&&<button className="plain" onClick={lockNow}><LockKeyhole size={16}/>Blocca adesso</button>}</>:
      <p>Proteggi {paired?'la copia del Mac':'questo archivio'} su questo dispositivo. iOS verifica la tua identità con Face ID, Touch ID o il codice del dispositivo.</p>}
    {expanded&&<form onSubmit={e=>{e.preventDefault();change()}}>
      {enabled?<p>La copia locale tornerà leggibile senza passkey. Il dispositivo continuerà a conservare la passkey nel gestore password finché non la elimini da lì.</p>:
      <>
        {paired?<label>Codice di abbinamento del Mac
          <input required type="password" maxLength={70} autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} value={code} onChange={e=>type(e.target.value)}/>
          <small>Lo trovi in Collega iPhone sul Mac. Servirà anche per il recupero.</small>
        </label>:<>
          <h3>Salva il codice di recupero</h3>
          <p>Conservalo in un gestore password. Senza codice o passkey non potrai più aprire questa copia.</p>
          <div className="rescue"><code>{code}</code>
          {navigator.clipboard&&<button className="plain" type="button" onClick={async()=>{try{await navigator.clipboard.writeText(code);copy(true)}catch{tell('Seleziona il codice e copialo manualmente.')}}}>{copied?<Check size={18}/>:<Copy size={18}/>} {copied?'Copiato':'Copia'}</button>}</div>
        </>}
        <p>La protezione vale solo per la modalità attiva. Gli ZIP esportati restano in chiaro.</p>
      </>}
      <label className="feature-check"><input type="checkbox" checked={ack} onChange={e=>accept(e.target.checked)}/>{enabled?'Confermo di voler disattivare il blocco':'Ho conservato il codice di recupero'}</label>
      {step&&<p className="note">Passkey creata. Confermala una seconda volta per verificare la chiave e attivare la cifratura.</p>}
      <button className="btn" disabled={busy||!ack}>{enabled?<ShieldCheck size={17}/>:<KeyRound size={17}/>}{busy?'Verifica…':enabled?'Disattiva protezione':step?'Conferma e proteggi':'Crea passkey'}</button>
      {msg&&<p className="notice" role="alert">{msg}</p>}
    </form>}
  </article>
}
