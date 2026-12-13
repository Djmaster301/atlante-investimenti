import {paired} from './sync'
import Robustness from './Robustness'
import Validation from './Validation'
import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  Archive,
  Check,
  ChartNoAxesCombined,
  ChevronDown,
  Download,
  FileText,
  FlaskConical,
  History,
  Landmark,
  Layers3,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react'
import { Line, LineChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import './lab.css'

const kinds = {
  stock: 'Azioni',
  etf: 'ETF azionari',
  bond: 'Obbligazioni',
  cash: 'Monetario',
  realestate: 'Immobiliare',
  commodity: 'Materie prime',
  crypto: 'Criptovalute',
  fx: 'Valute',
}
const modes = {
  momentum: {
    icon: ChartNoAxesCombined,
    title: 'Momentum',
    cycle: 'Settimane',
    desc: 'Seleziona i rendimenti più alti fra la 63ª e la 5ª seduta precedente. Pesi uguali, nessuna leva.',
  },
  allocation: {
    icon: Layers3,
    title: 'Allocazione',
    cycle: 'Anni',
    desc: 'Rivedi ogni mese il 70% fra ETF azionari e cripto, il 20% obbligazionario e il 10% monetario. Bande di 5 punti per titolo, selezione per momentum.',
  },
  quality: {
    icon: Landmark,
    title: 'Qualità',
    cycle: 'Trimestri',
    desc: 'Inizio trimestre, società con dati di redditività disponibili. Scelta per percentile di qualità. Le fotografie odierne non sono estese al passato.',
  },
  events: {
    icon: Activity,
    title: 'Eventi',
    cycle: '1–5 giorni',
    desc: 'Osserva a ogni aggiornamento i titoli più citati nelle notizie degli ultimi cinque giorni. È un esperimento di attenzione mediatica, senza analisi della direzione del prezzo.',
  },
}
const tabs: any = [
  ['Rendimento', 'ret'],
  ['Rischio', 'risk'],
  ['Attività', 'activity'],
]
const colors = { A: '#46617e', B: '#087359', C: '#7c58ac', D: '#4185cd', E: '#b66b24' }
const init = {
  strategy: 'momentum',
  kind: 'stock',
  capital: 10000,
  count: 5,
  days: 365,
  fixed: 1,
  bps: 5,
  aiCost: 0,
  tax: 0,
  frequency: 'monthly',
  cryptoCap: 5,
  seed: 42,
  asOf: '',
}
const num = (n: number, d = 2) =>
  Number.isFinite(n) ? n.toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—'
const eur = (n: number, d = 2) => (Number.isFinite(n) ? num(n, d) + ' €' : '—')
const pct = (n: number, plus = false) =>
  Number.isFinite(n) ? (plus && n > 0 ? '+' : '') + num(n) + '%' : '—'
const quorum = (gaps: any[]) =>
  gaps
    .map(
      (g) =>
        kinds[g.kind] +
        ' · ' +
        g.quoted +
        ' quotazioni, ne servono ' +
        g.required +
        ' su un massimo recente di ' +
        g.peak,
    )
    .join(' · ')
const obs = (n: number) => (n === 1 ? '1 osservazione' : n + ' osservazioni')
const dt = (d: string, year = true) =>
  d
    ? new Date(d.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('it-IT', {
        day: 'numeric',
        month: 'short',
        year: year ? 'numeric' : undefined,
      })
    : '—'
const save = (name, data) => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  a.download = name + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
function Tip({ active, payload }: any) {
  if (!active || !payload?.length) return null
  return (
    <div className="lab-tip">
      <b>{dt(payload[0].payload.day)}</b>
      {payload.map((p: any) => (
        <div key={p.dataKey} style={{ color: p.color }}>
          {p.name} <strong>{eur(p.value)}</strong>
        </div>
      ))}
    </div>
  )
}
function Plot({ data: r }: any) {
  const [hidden, toggle] = useState<string[]>([])
  return (
    <div className="lab-block">
      <div className="lab-row">
        <div>
          <h3>Valore dei conti</h3>
          <small>
            {dt(r.chart[0].day)} – {dt(r.chart.at(-1).day)} · {obs(r.chart.length)} · EUR
            {r.live ? ' · UTC' : ''}
          </small>
        </div>
        <div className="lab-badge">
          {r.live ? 'Prospettico' : 'Storico'} ·{' '}
          {r.config.strategy === 'allocation' ? 'Paniere passivo' : r.bench}
        </div>
      </div>
      <div className="lab-leg">
        {r.metrics.map((m: any) => (
          <button
            type="button"
            aria-pressed={!hidden.includes(m.key)}
            key={m.key}
            onClick={() =>
              toggle((prev) => (prev.includes(m.key) ? prev.filter((k) => k !== m.key) : [...prev, m.key]))
            }
          >
            <i style={{ background: colors[m.key] }} />
            {m.name}
          </button>
        ))}
      </div>
      {r.chart.length > 1 && hidden.length < r.metrics.length ? (
        <div className="lab-plot">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={r.chart} margin={{ left: 0, right: 16, top: 8, bottom: 0 }}>
              <CartesianGrid vertical={false} strokeDasharray="3 4" stroke="#dbe4e4" />
              <XAxis
                dataKey="day"
                tickFormatter={(v) => dt(v, false)}
                tick={{ fill: '#617888', fontSize: 11 }}
                tickMargin={8}
                tickLine={false}
                axisLine={false}
                minTickGap={28}
              />
              <YAxis
                tick={{ fill: '#617888', fontSize: 11 }}
                tickFormatter={(v) => num(v, 0)}
                width={67}
                domain={['auto', 'auto']}
                tickLine={false}
                axisLine={false}
                tickCount={5}
              />
              <Tooltip content={<Tip />} />
              {r.metrics.map((m) => (
                <Line
                  type="linear"
                  key={m.key}
                  dataKey={m.key}
                  name={m.name}
                  stroke={colors[m.key]}
                  strokeWidth={m.key === 'B' ? 2.3 : 1.75}
                  dot={false}
                  hide={hidden.includes(m.key)}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="lab-hint">
          {r.chart.length === 1
            ? 'Prima osservazione registrata. La curva inizierà dalla prossima rilevazione di mercato.'
            : 'Seleziona un conto per ripristinare il grafico.'}
        </div>
      )}
      {r.chart.length > 1 && (
        <div className="lab-summary">
          <div>
            <small>Quantitativo meno passivo</small>
            <strong>{num(r.metrics[1].ret - r.metrics[0].ret)} punti</strong>
          </div>
          <div>
            <small>Casuale · media e mediana</small>
            <strong>
              {eur(r.randomMean, 0)} · {eur(r.random[1], 0)}
            </strong>
          </div>
          <div>
            <small>5°–95° percentile · {r.replicas} prove</small>
            <strong>
              {eur(r.random[0], 0)} – {eur(r.random[2], 0)}
            </strong>
          </div>
        </div>
      )}
      {r.randomUnique <= 1 && r.chart.length > 1 && (
        <p className="lab-caption">
          Le repliche casuali producono lo stesso saldo al centesimo. Il percentile offre poca informazione in
          questa prova.
        </p>
      )}
    </div>
  )
}
function Impact({ report: r }: any) {
  const x = r.incremental
  if (!x) return null
  return (
    <div className="lab-block">
      <h3>Quanto ha inciso l’AI?</h3>
      <p>
        Il conto ibrido C usa le regole del conto quantitativo B.{' '}
        {!x.decisions ? (
          'La prima decisione attende una seduta sufficientemente coperta.'
        ) : x.decisions === 1 ? (
          'La prima revisione ' +
          (x.withAI ? 'includeva segnali AI' : 'era priva di segnali AI') +
          ' e ' +
          (x.changed ? 'ha cambiato i pesi obiettivo.' : 'ha mantenuto gli stessi pesi obiettivo.')
        ) : (
          <>
            Su {x.decisions} date di revisione, {x.withAI} avevano segnali e {x.changed} hanno prodotto pesi
            obiettivo diversi.
          </>
        )}
      </p>
      <div className="lab-summary">
        <div>
          <small>C meno B prima del canone</small>
          <strong>{eur(x.beforeAI)}</strong>
        </div>
        <div>
          <small>Canone AI maturato</small>
          <strong>{eur(x.fees)}</strong>
        </div>
        <div>
          <small>Differenza netta</small>
          <strong>{eur(x.net)}</strong>
        </div>
      </div>
      <p className="lab-caption">
        {x.changed === 0 ? (
          'L’AI non ha ancora cambiato i pesi obiettivo. L’eventuale differenza dipende dal canone.'
        ) : x.interval ? (
          <>
            Scarto di rendimento per intervallo osservato in punti base, media {num(x.avg)} e mediana{' '}
            {num(x.median)}. Intervallo esplorativo al 95% della media da {num(x.interval[0])} a{' '}
            {num(x.interval[1])} con 250 ricampionamenti a blocchi di cinque intervalli. Una stessa decisione
            può influenzare più osservazioni. I confronti multipli possono amplificare il risultato.
          </>
        ) : (
          'Per stimare un intervallo esplorativo servono almeno 60 intervalli osservati con saldi positivi. Una decisione può restare in attesa di prezzi comuni.'
        )}
      </p>
    </div>
  )
}
function Compare({ report: r }: any) {
  const [mode, select] = useState('ret')
  const headers = {
    ret: ['Saldo', 'Risultato', 'CAGR', 'Calo max', 'Vol. annua', 'Sharpe', 'Sortino', 'Percentile'],
    risk: [
      'Dal picco',
      'Al minimo',
      'Beta',
      'Alfa ann.',
      'Errore Sharpe',
      'Tracking error',
      'Intervallo 95%',
    ],
    activity: ['Operazioni', 'Turnover', 'Costi', 'Imposta', 'Vendite utili', 'Utile medio', 'Perdita media'],
  }
  return (
    <div className="lab-block">
      <div className="lab-row">
        <h3>Confronto fra i conti</h3>
        <div className="lab-tabs">
          {tabs.map(([label, val]) => (
            <button type="button" key={val} aria-pressed={mode === val} onClick={() => select(val)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <small className="lab-pan">Scorri la tabella verso destra per vedere tutte le colonne.</small>
      <div className="lab-scroll" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th>Conto</th>
              {headers[mode].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.metrics.map((m) => {
              const cells = {
                ret: [
                  eur(m.end),
                  pct(m.ret, true),
                  pct(m.cagr, true),
                  pct(m.dd),
                  pct(m.vol),
                  num(m.sharpe),
                  num(m.sortino),
                  num(m.percentile, 0) + '°',
                ],
                risk: [
                  m.dd ? dt(m.fromPeak) : '—',
                  m.dd ? dt(m.toLow) : '—',
                  num(m.beta),
                  pct(m.alpha),
                  num(m.se),
                  pct(m.tracking),
                  m.trackingCI ? m.trackingCI.map((x) => pct(x)).join(' / ') : '—',
                ],
                activity: [
                  m.trades,
                  pct(m.turnover),
                  eur(m.fees + m.aiCost),
                  eur(m.tax),
                  pct(m.win),
                  eur(m.avgWin),
                  eur(m.avgLoss),
                ],
              }[mode]
              return (
                <tr key={m.key}>
                  <th>
                    <i style={{ background: colors[m.key] }} />
                    {m.key} · {m.name}
                  </th>
                  {cells.map((v, i) => (
                    <td key={i}>{v}</td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <small>
        {mode === 'ret'
          ? 'Risultati cumulati dopo i costi. Il rendimento composto annuo (CAGR) richiede almeno 365 giorni. Percentile del saldo rispetto ai 100 controlli casuali. Tasso privo di rischio pari a zero.'
          : mode === 'risk'
            ? 'Beta e alfa annualizzato rispetto al passivo. Errore standard dello Sharpe approssimato. Tracking error annualizzato con intervallo al 95% da 250 ricampionamenti a blocchi di cinque osservazioni.'
            : 'Turnover calcolato sul totale di acquisti e vendite rispetto al capitale medio prima del canone AI. Risultati delle vendite dopo costi sul costo medio di carico.'}
      </small>
      {r.metrics.some((m) => !m.positive) && (
        <div className="lab-warning">
          I canoni esterni hanno raggiunto o superato il saldo in almeno un conto. Le sue statistiche di
          rischio sui rendimenti sono sospese.
        </div>
      )}
      <p className="lab-caption">
        {r.live
          ? 'Il conto ibrido segue il quantitativo quando manca il segnale. Solo AI lascia in liquidità le posizioni senza indicazione positiva.'
          : 'I conti C e D sono riservati alla prova prospettica. Applicare oggi un modello linguistico alle notizie passate rischia di anticipare i risultati.'}{' '}
        {r.metrics[0].n < 60 &&
          'Le stime di rischio richiedono 20 osservazioni di rendimento. Per il ricampionamento ne servono 60.'}
      </p>
    </div>
  )
}
function Journal({ report: r }: any) {
  const [acct, setAcct] = useState('B'),
    [more, setMore] = useState(false)
  const m = r.metrics.find((x) => x.key === acct) || r.metrics[1]
  const orders = [...r.orders[m.key]].reverse()
  return (
    <div className="lab-block">
      <div className="lab-row">
        <h3>Registro operativo</h3>
        <select
          value={m.key}
          aria-label="Conto da ispezionare"
          onChange={(e) => {
            setAcct(e.target.value)
            setMore(false)
          }}
        >
          {r.metrics.map((a) => (
            <option key={a.key} value={a.key}>
              {a.key} · {a.name}
            </option>
          ))}
        </select>
      </div>
      <div className="lab-held">
        <span>
          Liquidità <b>{eur(m.cash)}</b>
        </span>
        {Object.entries(m.positions).map(([k, v]) => (
          <span key={k}>
            {k} <b>{eur(Number(v))}</b>
          </span>
        ))}
        {m.aiCost > 0 && (
          <span>
            Costo AI esterno <b>−{eur(m.aiCost)}</b>
          </span>
        )}
      </div>
      {m.pending && (
        <p className="lab-caption">
          Decisione del {dt(m.pending[0])}, in attesa di prezzi successivi.{' '}
          {Object.entries(m.pending[1])
            .map(([k, v]) => k + ' ' + pct(100 * Number(v)))
            .join(' · ') || 'Nessuna posizione richiesta.'}
        </p>
      )}
      {orders.length > 0 ? (
        <>
          <small className="lab-pan">Scorri la tabella verso destra per vedere tutte le colonne.</small>
          <div className="lab-scroll" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th>Strumento</th>
                  <th>Segnale</th>
                  <th>Esecuzione</th>
                  <th>Valore</th>
                  <th>Costi</th>
                  <th>Imposta</th>
                  <th>Risultato vendita</th>
                </tr>
              </thead>
              <tbody>
                {orders.slice(0, more ? orders.length : 5).map((o, i) => (
                  <tr key={i}>
                    <th>
                      {o.symbol} <small>{o.value < 0 ? 'Vendita' : 'Acquisto'}</small>
                    </th>
                    <td>{dt(o.signal)}</td>
                    <td>{dt(o.execution)}</td>
                    <td>{eur(Math.abs(o.value))}</td>
                    <td>{eur(o.fees)}</td>
                    <td>{eur(o.tax)}</td>
                    <td>{eur(o.pnl)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {orders.length > 5 && (
            <button type="button" className="lab-link" onClick={() => setMore(!more)}>
              {more ? 'Riduci registro' : 'Mostra tutte le operazioni (' + orders.length + ')'}
            </button>
          )}
        </>
      ) : (
        <small>Non ci sono ancora operazioni simulate per questo conto.</small>
      )}
      {(m.frozen > 0 || m.rejected > 0) && (
        <p className="lab-caption">
          Date di esecuzione rinviate per assenza di prezzi comuni: {m.frozen}. Ordini simulati scartati per
          costi: {m.rejected}.
        </p>
      )}
    </div>
  )
}
export default function Lab({ assets, api }: any) {
  const [cfg, setCfg] = useState({ ...init }),
    [tab, setTab] = useState('history'),
    [historical, setHistoric] = useState<any>(),
    [audit, setAudit] = useState<any>()
  const [screen, setScreen] = useState<any>(),
    [applied, setApplied] = useState('')
  const [error, setError] = useState(''),
    [note, setNote] = useState(''),
    [busy, setBusy] = useState(false),
    [advanced, setAdvanced] = useState(false),
    [archive, setArchive] = useState(false)
  const loaded = useRef(false)
  const isLive = tab === 'live',
    needsLive = cfg.strategy === 'events' || cfg.strategy === 'quality'
  const report = isLive ? audit?.report : historical,
    active = audit?.runs.find((r: any) => r.id === audit?.report?.run)
  const set = (k, v) => {
    setCfg({ ...cfg, [k]: v })
    setError('')
    setNote('')
  }
  const strategy = modes[cfg.strategy]
  const batch = screen?.batch || []
  useEffect(() => {
    setScreen(undefined)
    if (!isLive) return
    let cancelled = false
    const load = () =>
      api('/api/lab/screen', { strategy: cfg.strategy, kind: cfg.kind, cryptoCap: cfg.cryptoCap })
        .then((x) => {
          if (!cancelled) setScreen(x)
        })
        .catch((e) => {
          if (!cancelled) setScreen({ error: e.message })
        })
    load()
    const timer = setInterval(load, 20000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [api, isLive, assets, cfg.strategy, cfg.kind, cfg.cryptoCap])
  const busySet = async (method, fields = {}) => {
    setBusy(true)
    setError('')
    setNote('')
    setArchive(false)
    try {
      const res = await api('/api/lab/' + method, fields)
      if (method === 'backtest') {
        setHistoric(res)
        setApplied(JSON.stringify(fields))
      } else if (['export', 'variants', 'replay'].includes(method)) save('atlante-' + method, res)
      else setAudit(res)
    } catch (e) {
      setError(e?.message || 'Operazione non riuscita')
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (!loaded.current) {
      loaded.current = true
      busySet('backtest', init)
    }
  }, [])
  function switchTab(next) {
    setTab(next)
    setNote('')
    setError('')
    setArchive(false)
    if (next === 'live') busySet('status')
    else if (needsLive) setCfg({ ...cfg, strategy: 'momentum' })
  }
  function setMode(k) {
    setCfg({ ...cfg, strategy: k })
    setNote('')
    setError('')
    if ((k === 'quality' || k === 'events') && !isLive) switchTab('live')
  }
  async function ai() {
    if(paired){
      setBusy(true)
      try{setNote((await api('/api/batch-ai',{ids:batch})).message)}
      catch(e){setError(e.message)}finally{setBusy(false)}
      return
    }
    location.hash='settings'
  }
  function number(k, label, min, max, step = 'any') {
    return (
      <label>
        {label}
        <input
          required
          type="number"
          step={step}
          min={min}
          max={max}
          value={cfg[k]}
          onChange={(e) => set(k, e.target.value === '' ? '' : Number(e.target.value))}
        />
      </label>
    )
  }
  const runValidation = (x: any) => {
    const next = {
      ...init,
      kind: x.gruppo === 'mix' ? 'etf' : x.gruppo,
      strategy: x.gruppo === 'mix' ? 'allocation' : 'momentum',
      frequency: x.cadenza,
      count: x.posizioni,
      fixed: x.costo_EUR,
      bps: x.attrito_bp,
      asOf: x.fine,
    }
    setCfg(next)
    setTab('history')
    setAdvanced(true)
    busySet('backtest', next)
    window.scrollTo(0, 0)
  }
  return (
    <div className="atl-lab">
      <div className="lab-row">
        <div className="lab-tabs">
          <button
            type="button"
            disabled={busy}
            aria-pressed={tab === 'history'}
            onClick={() => switchTab('history')}
          >
            <History size={15} />
            Storico
          </button>
          <button type="button" disabled={busy} aria-pressed={isLive} onClick={() => switchTab('live')}>
            <FlaskConical size={15} />
            Prospettico
          </button>
          <button
            type="button"
            disabled={busy}
            aria-pressed={tab === 'validation'}
            onClick={() => switchTab('validation')}
          >
            <Check size={15} />
            Collaudo
          </button>
          <button
            type="button"
            disabled={busy}
            aria-pressed={tab === 'robustness'}
            onClick={() => switchTab('robustness')}
          >
            <SlidersHorizontal size={15} />
            Robustezza
          </button>
        </div>
        <small>Simulazioni in euro · Nessun ordine reale</small>
      </div>
      {tab === 'robustness' ? (
        <Robustness api={api} />
      ) : tab === 'validation' ? (
        <Validation replay={runValidation} />
      ) : (
        <>
          <form
            className="lab-block"
            onSubmit={(e) => {
              e.preventDefault()
              busySet(isLive ? 'register' : 'backtest', cfg)
            }}
          >
            <div className="lab-modes">
              {Object.entries(modes).map(([k, v]) => (
                <button
                  type="button"
                  disabled={busy}
                  key={k}
                  aria-pressed={cfg.strategy === k}
                  onClick={() => setMode(k)}
                >
                  <v.icon size={19} />
                  <span>
                    <b>{v.title}</b>
                    <small>{v.cycle}</small>
                  </span>
                </button>
              ))}
            </div>
            <p>
              {strategy.desc} {needsLive && 'Disponibile solo dalla registrazione.'}
            </p>
            <div className="lab-fields">
              {cfg.strategy !== 'allocation' && cfg.strategy !== 'quality' && (
                <label>
                  Universo
                  <select value={cfg.kind} onChange={(e) => set('kind', e.target.value)}>
                    {Object.entries(kinds).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!isLive && (
                <label>
                  Intervallo
                  <select value={cfg.days} onChange={(e) => set('days', Number(e.target.value))}>
                    {[
                      [90, '3 mesi'],
                      [180, '6 mesi'],
                      [365, '1 anno'],
                      [730, '2 anni'],
                    ].map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {cfg.strategy === 'momentum' && (
                <label>
                  Revisione
                  <select value={cfg.frequency} onChange={(e) => set('frequency', e.target.value)}>
                    <option value="weekly">Settimanale</option>
                    <option value="monthly">Mensile</option>
                  </select>
                </label>
              )}
              {number('capital', 'Capitale (€)', 100, 100000000)}
              {cfg.strategy === 'allocation'
                ? number('cryptoCap', 'Peso cripto (%)', 0, 20)
                : number('count', 'N. strumenti', 1, 25, '1')}
            </div>
            {advanced && (
              <>
                <div className="lab-fields">
                  {number('fixed', 'Costo per ordine (€)', 0, 100)}
                  {number('bps', 'Attriti (punti base)', 0, 500)}
                  {number('tax', 'Imposta ipotetica (%)', 0, 100)}
                  {number('seed', 'Seme casuale', 0, 99999999, '1')}
                  {isLive ? (
                    number('aiCost', 'Servizio AI (€ al mese)', 0, 1000)
                  ) : (
                    <label>
                      Fino al giorno
                      <input type="date" value={cfg.asOf} onChange={(e) => set('asOf', e.target.value)} />
                    </label>
                  )}
                </div>
                <small>
                  Il costo variabile si applica ad acquisti e vendite. L’imposta è una stima semplificata sui
                  singoli utili realizzati, senza compensazioni.
                  {isLive && ' Il canone AI è un costo esterno dei conti C e D.'}
                </small>
              </>
            )}
            {isLive && (
              <div className="lab-ai">
                <div>
                  {!screen ? (
                    <b>Verifico la copertura…</b>
                  ) : screen.error ? (
                    <b>{screen.error}</b>
                  ) : (
                    <>
                      <b>
                        Segnali AI disponibili · {screen.ai} su {screen.count} idonei
                      </b>
                      <small>
                        Prezzi del {dt(screen.bar)}
                        {screen.lastAI ? ' · Ultimo segnale del ' + dt(screen.lastAI) : ''}
                      </small>
                      <small>
                        {screen.gaps?.length > 0 && <>Revisione rinviata. {quorum(screen.gaps)}. </>}
                        {batch.length
                          ? 'Candidati da analizzare sul Mac · ' +
                            batch.join(', ') +
                            '. Verifica di aver ricevuto le analisi prima di registrare. I segnali successivi entreranno alla prossima decisione utile.'
                          : 'Nessun candidato disponibile. Puoi registrare il protocollo per osservare i prossimi dati.'}
                      </small>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  disabled={busy || !batch.length}
                  onClick={ai}
                  className="lab-btn"
                  title={batch.join(', ')}
                >
                  <Sparkles size={15} />
                  {paired?'Analizza sul Mac':'Importa dal Mac'}
                </button>
              </div>
            )}
            <div className="lab-row lab-actions">
              <button
                type="button"
                className="lab-link"
                aria-expanded={advanced}
                onClick={() => setAdvanced(!advanced)}
              >
                <SlidersHorizontal size={15} />
                Costi e parametri
                <ChevronDown size={14} />
              </button>
              <button className="lab-btn lab-primary" disabled={busy} type="submit">
                {isLive ? <FileText size={16} /> : <Play size={15} />}{' '}
                {busy ? 'Elaborazione…' : isLive ? 'Registra protocollo' : 'Esegui simulazione'}
              </button>
            </div>
            {isLive && (
              <small>
                Ogni configurazione è immutabile. Un solo campione per giorno UTC, alla prima acquisizione di
                una nuova seduta. Una configurazione già attiva nella stessa versione viene riaperta.
              </small>
            )}
          </form>
          {note && (
            <div className="lab-hint" role="status">
              {note}
            </div>
          )}
          {error && (
            <div className="lab-warning" role="alert">
              {error}. Eventuali risultati visibili appartengono alla prova precedente.
            </div>
          )}
          {!isLive && historical && !busy && applied !== JSON.stringify(cfg) && (
            <div className="lab-hint" role="status">
              Hai modificato i parametri. Esegui la simulazione per aggiornare i risultati qui sotto.
            </div>
          )}
          {isLive && audit?.runs.length > 0 && (
            <div className="lab-block">
              <div className="lab-row">
                <label>
                  Protocolli registrati
                  <select
                    value={report?.run || ''}
                    disabled={busy}
                    onChange={(e) => busySet('status', { run: Number(e.target.value) })}
                  >
                    {audit.runs.map((r) => (
                      <option value={r.id} key={r.id}>
                        #{r.id} · {modes[r.config.strategy].title} · {dt(r.start)} UTC ·{' '}
                        {r.stop ? 'Archiviato' : obs(r.n)}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="lab-tools">
                  <button
                    type="button"
                    className="lab-btn"
                    disabled={busy}
                    onClick={() => busySet('status', { run: report?.run })}
                  >
                    <RefreshCw size={14} />
                    Rileggi
                  </button>
                  {!active?.stop && (
                    <button
                      type="button"
                      className="lab-btn"
                      disabled={busy}
                      onClick={() => (archive ? busySet('stop', { run: report?.run }) : setArchive(true))}
                    >
                      <Archive size={14} />
                      {archive ? 'Conferma arresto' : 'Archivia'}
                    </button>
                  )}
                  {archive && (
                    <button type="button" onClick={() => setArchive(false)} className="lab-link">
                      Annulla
                    </button>
                  )}
                </div>
              </div>
              {archive && <small>Il registro rimarrà consultabile e non riceverà nuovi dati.</small>}
            </div>
          )}
          {!report && !error && (
            <div className="lab-block">
              <h3>{busy ? 'Sto preparando i conti…' : 'Avvia il primo confronto prospettico'}</h3>
              <p>
                Le decisioni verranno registrate con la loro impronta digitale. Il confronto inizia dal
                capitale scelto per tutti e cinque i conti.
              </p>
            </div>
          )}
          {report && (
            <>
              <div className="lab-result">
                <b>
                  {report.live ? 'Protocollo #' + report.run : 'Ultima simulazione'} ·{' '}
                  {modes[report.config.strategy].title} ·{' '}
                  {report.config.strategy === 'allocation' ? 'Multi-asset' : kinds[report.config.kind]}
                </b>
                <small>
                  {eur(report.config.capital, 0)} per conto ·{' '}
                  {report.config.strategy === 'allocation'
                    ? 'cripto ' + num(report.config.cryptoCap, 1) + '%'
                    : report.config.count + ' strumenti max'}{' '}
                  ·{' '}
                  {
                    {
                      monthly: 'mensile',
                      weekly: 'settimanale',
                      daily: 'giornaliero',
                      quarterly: 'trimestrale',
                    }[report.config.frequency]
                  }{' '}
                  · {eur(report.config.fixed)} per ordine + {num(report.config.bps, 1)} pb · imposta{' '}
                  {pct(report.config.tax)}
                  {report.live ? ' · AI ' + eur(report.config.aiCost) + '/mese' : ''} · seme{' '}
                  {report.config.seed}
                </small>
              </div>
              <div className="lab-warning">
                {isLive ? (
                  <>
                    <b>
                      {report.usedSignals} segnali AI su {report.used} candidati nelle date decisionali.
                    </b>{' '}
                    {!report.incremental?.decisions
                      ? 'Prima decisione in attesa di copertura sufficiente.'
                      : report.used === 0
                        ? 'Nessun candidato idoneo. I conti attivi restano liquidi in assenza di dati.'
                        : 'Verifica copertura e rischio prima di confrontare le curve.'}{' '}
                    Ultima seduta {dt(report.last.bar)}.
                  </>
                ) : (
                  <>
                    <b>Universo selezionato oggi.</b> I dati rettificati e l’assenza di strumenti usciti dal
                    campione possono distorcere il risultato. Le simulazioni non provano un vantaggio futuro.
                  </>
                )}
              </div>
              {!isLive && report.days + 7 < report.config.days && (
                <div className="lab-hint">
                  Il periodo disponibile è di {report.days} giorni sui {report.config.days} richiesti. La
                  simulazione parte dopo le prime 64 sedute necessarie per il calcolo del momentum in tutte le
                  classi.
                </div>
              )}
              {report.deferred?.length > 0 && (
                <details className="lab-warning">
                  <summary style={{ cursor: 'pointer' }}>
                    <b>
                      {report.deferred.length === 1
                        ? 'Una seduta con revisione rinviata'
                        : report.deferred.length + ' sedute con revisione rinviata'}
                    </b>{' '}
                    · Quotazioni incomplete
                  </summary>
                  <p>
                    La prima seduta con copertura sufficiente permette di ricalcolare i pesi. Le posizioni già
                    aperte e gli ordini in attesa seguono le regole ordinarie.
                  </p>
                  <ul>
                    {report.deferred.map((d) => (
                      <li key={d.day}>
                        {dt(d.bar)} · {quorum(d.gaps)}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <Plot key={report.hash} data={report} />
              <Impact report={report} />
              <Compare report={report} />
              <Journal report={report} />
              <div className="lab-block">
                <h3>Regole e tracciabilità</h3>
                <p>
                  {modes[report.config.strategy].desc} A acquista e mantiene{' '}
                  {Object.entries(report.benchmark)
                    .map(([k, v]) => k + ' (' + pct(100 * Number(v)) + ')')
                    .join(', ')}
                  . B segue la regola scelta. E è una singola estrazione con gli stessi pesi per classe fra{' '}
                  {report.replicas} repliche. Il percentile descrive i sorteggi, senza costituire una prova di
                  significatività.
                </p>
                {isLive && (
                  <p>
                    C sposta la posizione nella graduatoria di un massimo del 15% della lista, con almeno un
                    posto per segnale pieno. D seleziona i soli segnali positivi fra gli strumenti idonei.
                    Segnali AI validi sette giorni. I cinque conti partono insieme e possono assumere rischi
                    diversi.
                  </p>
                )}
                {report.coverageRule ? (
                  <p>
                    La revisione richiede, per ogni classe con peso positivo, almeno l’
                    {report.coverageRule.pct}% del massimo numero di strumenti quotati nelle{' '}
                    {report.coverageRule.window} sedute precedenti del riferimento. Se una classe è sotto
                    soglia, la revisione attende. Questo limita le rotazioni causate da calendari festivi
                    diversi.
                  </p>
                ) : (
                  <p>
                    Questo protocollo precedente alla versione 1.1 conserva il calendario originale senza
                    soglia minima di copertura.
                  </p>
                )}
                <p>
                  Segnale alla prima osservazione idonea del periodo, esecuzione alla prima chiusura comune
                  successiva. Quote frazionarie, liquidità infruttifera. In {report.stale} date è stato
                  mantenuto l’ultimo valore noto per almeno una posizione fra tutte le repliche.
                  Annualizzazione su {report.frequency} osservazioni.{' '}
                  {report.seen > 0 && (
                    <>
                      Nelle date di revisione, {report.used} quotazioni su {report.seen} hanno dati
                      sufficienti per la regola scelta.
                    </>
                  )}
                </p>
                <small>
                  {report.version} · Impronta SHA-256 <code>{report.hash}</code>
                </small>
                <div className="lab-tools lab-actions">
                  <button
                    type="button"
                    className="lab-btn"
                    onClick={() => save('atlante-' + report.hash.slice(0, 10), report)}
                  >
                    <Download size={15} />
                    Risultati e operazioni
                  </button>
                  <button
                    type="button"
                    className="lab-btn"
                    disabled={busy}
                    onClick={() =>
                      isLive
                        ? busySet('export', { run: report.run })
                        : busySet('replay', {
                            ...report.config,
                            asOf: report.chart.at(-1).day,
                            hash: report.hash,
                          })
                    }
                  >
                    <Download size={15} />
                    Dati e impronte
                  </button>
                  {!isLive && (
                    <button
                      type="button"
                      className="lab-btn"
                      disabled={busy}
                      onClick={() => busySet('variants')}
                    >
                      <Download size={15} />
                      Varianti provate ({report.trials})
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
