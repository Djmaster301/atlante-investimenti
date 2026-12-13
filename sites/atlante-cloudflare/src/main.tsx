import {Update} from './Update'
import {Gate} from './Security'
import { LinkBar } from './LinkMac'
import { paired, disconnect, useLink } from './sync'
import { PhoneStatus } from './Phone'
import Briefing from './Briefing'
import Diary from './Diary'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './style.css'
import {
  LayoutDashboard,
  ChartCandlestick,
  Star,
  Newspaper,
  Bell,
  Wallet,
  FlaskConical,
  Settings2,
  Ellipsis,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
  Database,
  Trash2,
  ArrowRightLeft,
} from 'lucide-react'
import { api, Modal, Instrument, Change, name, cats } from './base'
import { Today, Scanner, News } from './Markets'
import Dossier from './Dossier'
import Portfolio from './Portfolio'
import { Alerts, Settings } from './Settings'
import Lab from './Lab'
import { Earnings } from './Calendar'
import { ClipboardList, BookOpen, CalendarDays } from 'lucide-react'
import Compare from './Compare'
import './phone.css'
import './features.css'

const pages: any = {
  home: ['Panoramica', LayoutDashboard],
  brief: ['Riepilogo', ClipboardList],
  scanner: ['Scanner', ChartCandlestick],
  compare: ['Confronta', ArrowRightLeft],
  watch: ['Osservati', Star],
  news: ['Notizie', Newspaper],
  calendar: ['Trimestrali', CalendarDays],
  alerts: ['Avvisi', Bell],
  portfolio: ['Portafoglio', Wallet],
  lab: ['Laboratorio', FlaskConical],
  diary: ['Diario', BookOpen],
  settings: ['Impostazioni', Settings2],
}
function page() {
  let h = location.hash.slice(1)
  return Object.hasOwn(pages, h) ? h : 'home'
}
function SearchBox({ data, open, close }: any) {
  const [q, set] = useState('')
  const items = data.assets
    .filter((x: any) =>
      [x.id, x.name, name(x), cats[x.kind], x.sector]
        .join(' ')
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
    )
    .sort(
      (a: any, b: any) => Number(b.id.startsWith(q.toUpperCase())) - Number(a.id.startsWith(q.toUpperCase())),
    )
    .slice(0, 14)
  const choose = (id: string) => {
    close()
    open(id)
  }
  return (
    <Modal close={close}>
      <h2>Cerca strumenti</h2>
      <label className="searchinline full">
        <Search size={16} />
        <input
          autoFocus
          aria-label="Cerca strumenti"
          value={q}
          placeholder="Nome, classe o simbolo"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && items.length) {
              e.preventDefault()
              choose(items[0].id)
            }
          }}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {items.map((a: any) => (
        <div className="row macro" key={a.id}>
          <Instrument a={a} open={choose} />
          <Change v={a.r1} />
        </div>
      ))}
      {!items.length && <p>Nessun risultato tra gli strumenti disponibili sul telefono.</p>}
    </Modal>
  )
}
function WatchBox({ data, stock, save, close, toast }: any) {
  const prev = data.prefs.watch[stock.id]
  const [value, setValue] = useState(prev || '')
  async function change(remove = false) {
    const watch = { ...data.prefs.watch }
    if (remove) delete watch[stock.id]
    else watch[stock.id] = value.trim()
    if (await save({ watch })) close()
  }
  return (
    <Modal close={close}>
      <h2>Osserva {stock.id}</h2>
      {toast && <p className="notice">{toast}</p>}
      <p>{stock.name}</p>
      <label>
        Motivo e condizioni di riesame
        <textarea
          autoFocus
          maxLength={500}
          rows={4}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Cosa sto verificando? Quale evento cambierebbe la mia tesi?"
        />
      </label>
      <div className="row fwrap">
        <button className="btn" disabled={!value.trim()} onClick={() => change()}>
          Salva nella lista
        </button>
        {prev && (
          <button className="plain neg" onClick={() => change(true)}>
            <Trash2 size={16} />
            Rimuovi
          </button>
        )}
      </div>
    </Modal>
  )
}
function App() {
  const sync = useLink()
  const [data, set] = useState<any>(),
    [route, routeSet] = useState(page),
    [focus, open] = useState(''),
    [star, follow] = useState<any>(),
    [search, find] = useState(false),
    [mobile, menu] = useState(false),
    [toast, show] = useState(''),
    [failure, fail] = useState(''),
    [job, work] = useState<any>({}),
    [ids, compare] = useState(['VWCE.DE', 'BTC', 'AGGH.MI', 'USD'])
  const timer = useRef<any>(0),
    counter = useRef(0)
  function notify(t: string) {
    show(t)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => show(''), 5500)
  }
  function go(key: string) {
    location.hash = key
    routeSet(key)
    menu(false)
    open('')
    window.scrollTo(0, 0)
  }
  function apply(d: any) {
    set(d)
    work(d.job)
    fail('')
  }
  async function refresh() {
    let seq = ++counter.current
    try {
      let d = await api('/api/home')
      if (seq === counter.current) apply(d)
    } catch (e: any) {
      fail(e.message)
    }
  }
  async function post(path: string, body: any) {
    try {
      let d = await api('/api/' + path, body)
      counter.current++
      apply(d)
      return true
    } catch (e: any) {
      notify(e.message)
      return false
    }
  }
  const save = (prefs: any) => post('prefs', prefs)
  useEffect(() => {
    refresh()
    const issue = (e:any) => fail(e.detail)
    const note=(e:any)=>notify(e.detail)
    window.addEventListener('atlante-changed',refresh)
    window.addEventListener('atlante-message',note)
    window.addEventListener('storageError', issue)
    const nav = () => {
      routeSet(page())
      open('')
      menu(false)
      window.scrollTo(0, 0)
    }
    const keys = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') menu(false)
      if ((ev.ctrlKey || ev.metaKey) && ev.key === 'k' && !document.querySelector('dialog')) {
        ev.preventDefault()
        find(true)
      }
    }
    window.addEventListener('keydown', keys)
    window.addEventListener('hashchange', nav)
    return () => {
      window.removeEventListener('atlante-changed',refresh)
      window.removeEventListener('atlante-message',note)
      window.removeEventListener('storageError', issue)
      window.removeEventListener('keydown', keys)
      window.removeEventListener('hashchange', nav)
    }
  }, [])
  if (!data)
    return (
      <div className="splash">
        <img src="/mark.svg" width={54} />
        <h1>Atlante</h1>
        {failure ? (
          <><button className="btn" onClick={() => location.reload()}>
            {failure} · Riprova
          </button>{paired&&<button className="plain" onClick={()=>{if(confirm('Rimuovere la copia collegata su questo telefono e tornare alla modalità locale?'))disconnect()}}>Scollega il Mac</button>}</>
        ) : (
          <><progress aria-label="Caricamento"/><p>Apertura dell’archivio sul dispositivo…<br/><small>Al primo avvio resta connesso a Internet.</small></p></>
        )}
      </div>
    )
  const map = Object.fromEntries(data.assets.map((a: any) => [a.id, a]))
  const count = data.alerts.filter((a: any) => a.answer == null).length
  const ctx = { data, map, open, go, save, post, notify, follow, job, ids, compare }
  const nav = (keys: string[]) =>
    keys.map((k) => {
      const [title, Icon] = pages[k]
      return (
        <button
          key={k}
          className={'navitem ' + (route === k ? 'active' : '')}
          aria-current={route === k ? 'page' : undefined}
          onClick={() => go(k)}
        >
          <Icon size={18} />
          {title}
          {k === 'alerts' && count > 0 && <b>{count}</b>}
        </button>
      )
    })
  return (
    <div className="shell">
      {mobile && <button className="scrim" onClick={() => menu(false)} aria-label="Chiudi menu" />}
      <aside className={mobile ? 'visible' : ''}>
        <div className="brand">
          <img src="/mark.svg" width={34} />
          Atlante
          <button className="mobile iconbtn" aria-label="Chiudi" onClick={() => menu(false)}>
            <X />
          </button>
        </div>
        <div className="navgroup">Mercati</div>
        {nav(['home', 'brief', 'scanner', 'compare', 'watch', 'news', 'calendar', 'alerts'])}
        <div className="navgroup">Strategie</div>
        {nav(['portfolio', 'lab', 'diary'])}
        <div className="bottom">
          {nav(['settings'])}
          <div className="local">
            <ShieldCheck size={19} />
            <div>
              Solo simulazione<small>Archivio locale · EUR</small>
            </div>
          </div>
        </div>
      </aside>
      <main>
        <header>
          <div className="cluster">
            <img className="mobile brandmark" src="/mark.svg" width="36" height="36" alt="Atlante" />
            <div>
              <h1>{pages[route][0]}</h1>
              <small className="day">
                {new Date().toLocaleDateString('it-IT', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
              </small>
            </div>
          </div>
          <div className="cluster actions">
            <button className="quick" aria-label="Cerca" onClick={() => find(true)}>
              <Search size={16} />
              <span>Cerca strumento</span>
              <kbd>⌘ K</kbd>
            </button>
            <button
              className="iconbtn"
              aria-label="Trasferimento e impostazioni"
              title="Trasferimento e impostazioni"
              onClick={() => go('settings')}
            >
              <Settings2 size={19} />
            </button>
            <button className="iconbtn bell" aria-label="Avvisi" onClick={() => go('alerts')}>
              <Bell size={19} />
              {!!count && <i />}
            </button>
          </div>
        </header>
        {failure && (
          <button className="notice" onClick={() => location.reload()}>
            {failure} · Ricarica
          </button>
        )}
        {(job.busy || job.error) && (
          <div className="notice" role="status">
            {job.busy && <RefreshCw className="spin" size={16} />}
            {job.error || job.label}
          </div>
        )}
        <div className="stack content">
          <Update busy={!!job.busy}/>
          {(route==='home'||(paired&&(sync.busy||sync.pending||sync.offline)&&route!=='settings'))&&<LinkBar go={go}/>}
          {route === 'diary' ? (
            <Diary {...ctx} />
          ) : route === 'brief' ? (
            <Briefing {...ctx} />
          ) : route === 'home' ? (
            <><PhoneStatus go={go}/><Today {...ctx} /></>
          ) : route === 'lab' ? (
            <Lab assets={data.assets} api={api} />
          ) : route === 'compare' ? (
            <Compare {...ctx} />
          ) : route === 'portfolio' ? (
            <Portfolio {...ctx} />
          ) : route === 'settings' ? (
            <Settings {...ctx} />
          ) : route === 'alerts' ? (
            <Alerts {...ctx} />
          ) : route === 'calendar' ? (
            <Earnings {...ctx} />
          ) : route === 'news' ? (
            <News {...ctx} />
          ) : (
            <Scanner key={route} watchOnly={route === 'watch'} {...ctx} />
          )}
        </div>
        <footer className="row fwrap">
          <span>Ricerca personale · Prezzi di chiusura · Nessun ordine reale</span>
          <button className="plain" onClick={() => go('settings')}>
            <Database size={14} />
            {data.snapshots} istantanee · Fonti
          </button>
        </footer>
      </main>
      <nav className="dock" aria-label="Navigazione principale">
        {['home','scanner','watch','portfolio','more'].map((k,i)=>{
          const Icon = pages[k]?.[1] || Ellipsis
          const active=route===k || (i===4 && !['home','scanner','watch','portfolio'].includes(route))
          return <button key={k} aria-current={active?'page':undefined} aria-expanded={i===4?mobile:undefined} onClick={()=>i===4?menu(!mobile):go(k)}>
            <Icon size={22} strokeWidth={active?2.45:1.75} />{['Oggi','Mercati','Osservati','Portafoglio','Altro'][i]}
          </button>
        })}
      </nav>
      {focus && map[focus] && <Dossier key={focus} id={focus} {...ctx} close={() => open('')} />}
      {search && <SearchBox data={data} open={open} close={() => find(false)} />}
      {star && <WatchBox toast={toast} data={data} stock={star} save={save} close={() => follow(null)} />}
      {toast && (
        <button role="status" className="toast" onClick={() => show('')}>
          {toast} <X size={15} />
        </button>
      )}
    </div>
  )
}
navigator.serviceWorker?.addEventListener('message',e=>{
  if(e.data?.type==='OPEN_FROM_NOTIFICATION'&&['settings','alerts'].includes(e.data.page))location.hash=e.data.page
})
createRoot(document.getElementById('root')!).render(<Gate><App /></Gate>)
