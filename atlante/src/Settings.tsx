import AlertRules from './AlertRules'
import { useState } from 'react'
import {
  Bell,
  Download,
  RefreshCw,
  ShieldCheck,
  ThumbsUp,
  ThumbsDown,
  Upload,
  ChevronRight,
} from 'lucide-react'
import { api, token, Source, readCSV, download, stamp, localDay, Change, n, euro, date } from './base'
const kinds: any = {
  outcome: 'Diario',
  custom: 'Condizioni personali',
  move: 'Prezzo',
  volume: 'Volume',
  stale: 'Dati',
  company: 'Società',
  macro: 'Economia',
  insider: 'Insider',
  crypto: 'Cripto',
  earnings: 'Trimestrali',
  news: 'Notizia',
}
export function Alerts({ data, post, open, go, map, notify }: any) {
  const [group, select] = useState('all'),
    [type, filter] = useState(''),
    [max, show] = useState(25)
  const a = data.alerts,
    done = a.filter((x: any) => x.answer != null),
    good = done.filter((x: any) => x.answer === 1)
  const visible = a
    .filter(
      (x: any) =>
        (!type || x.type === type) &&
        (group === 'all' ||
          (group === 'watch'
            ? data.prefs.watch[x.id]
            : group === 'todo'
              ? x.answer == null
              : x.answer === 1)),
    )
    .sort((a: any, b: any) => b.date.localeCompare(a.date))
  return (
    <>
      <AlertRules data={data} map={map} open={open} post={post} notify={notify} />
      <article className="card">
        <div className="row fwrap">
          <h2>Centro avvisi</h2>
          <button className="plain" onClick={() => go('settings')}>
            Soglie e notifiche <ChevronRight size={15} />
          </button>
        </div>
        <p className="hint">
          Lista, portafoglio attivo e riferimenti di mercato. Soglia di prezzo {n(data.prefs.threshold, 1)}%
          in una seduta. Gli avvisi storici conservano le soglie originali. Hai valutato {done.length} dei{' '}
          {a.length} avvisi più recenti, di cui {good.length} utili.
        </p>
        <div className="row fwrap">
          <div className="chips">
            {Object.entries({ all: 'Tutti', todo: 'Da valutare', watch: 'Osservati', good: 'Utili' }).map(
              ([k, v]) => (
                <button key={k} className={k === group ? 'active' : ''} onClick={() => select(k)}>
                  {v}
                </button>
              ),
            )}
          </div>
          <select aria-label="Tipo avviso" value={type} onChange={(e) => filter(e.target.value)}>
            <option value="">Tutte le categorie</option>
            {Object.entries(kinds).map(([k, v]: any) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        {visible.slice(0, max).map((x: any) => (
          <section className="headline row fwrap" key={x.key}>
            <div className="alertcopy">
              <div className="meta">
                <span>{date(x.date, true)}</span>
                <span>{kinds[x.type]}</span>
                {x.id && (
                  <button className="tag" onClick={() => open(x.id)}>
                    {x.id}
                  </button>
                )}
                {x.change != null && <Change v={x.change} />}
              </div>
              <Source url={x.url}>{x.title}</Source>
            </div>
            <div className="cluster">
              {[1, 0].map((v, i) => {
                let Icon = i ? ThumbsDown : ThumbsUp
                return (
                  <button
                    key={v}
                    title={i ? 'Poco utile' : 'Utile'}
                    className={x.answer === v ? 'btn' : 'secondary'}
                    aria-pressed={x.answer === v}
                    onClick={() => post('feedback', { key: x.key, answer: v })}
                  >
                    <Icon size={15} />
                    {i ? 'Ignora' : 'Utile'}
                  </button>
                )
              })}
            </div>
          </section>
        ))}
        {!visible.length && <p className="empty">Nessun avviso con questi filtri.</p>}
        {visible.length > max && (
          <button className="plain more" onClick={() => show(max + 25)}>
            Carica altri
          </button>
        )}
      </article>
    </>
  )
}
function Pilot({ data, save, notify }: any) {
  const prefs = data.prefs
  const [v, set] = useState<any>(() => ({
    baseMinutes: prefs.baseMinutes,
    netMinutes: prefs.netMinutes,
    hourly: prefs.hourly,
    budget: prefs.budget,
  }))
  const labels: any = {
    baseMinutes: 'Minuti settimanali prima',
    netMinutes: 'Minuti con Atlante e verifica',
    hourly: 'Valore del tempo (€/ora)',
    budget: 'Costi ricorrenti (€ al mese)',
  }
  const audited = Object.values(data.audits),
    correct = audited.filter((x: any) => x.valid).length
  const saving = v.baseMinutes > 0 ? (100 * (v.baseMinutes - v.netMinutes)) / v.baseMinutes : null
  const weekly = data.alerts.filter(
      (a: any) => Date.now() - Date.parse(a.at) < 7 * 86400000 && a.answer != null,
    ),
    ok = weekly.filter((a: any) => a.answer).length
  const list = [
    ['Tempo risparmiato', saving, '≥ 30%'],
    ['Avvisi utili', weekly.length ? (100 * ok) / weekly.length : null, '≥ 50%'],
    ['Scartati', weekly.length ? weekly.length - ok : null, '≤ 2 a settimana'],
    ['Citazioni confermate', audited.length ? (100 * correct) / audited.length : null, '≥ 98%'],
  ]
  return (
    <form
      className="card"
      onSubmit={async (e) => {
        e.preventDefault()
        if (await save(v)) notify('Parametri di valutazione salvati')
      }}
    >
      <h2>Valore della ricerca</h2>
      <p className="hint">
        Obiettivi sperimentali. I giudizi si riferiscono agli avvisi ricevuti negli ultimi 7 giorni fra i 160
        più recenti. Le {audited.length} citazioni valutate sono quelle verificate manualmente nei dossier.
        Campioni piccoli o selezionati possono distorcere i risultati.
      </p>
      <div className="statgrid">
        {list.map(([k, a, t]: any, i) => (
          <div key={k}>
            <small>{k}</small>
            <b>{a == null ? '—' : n(a, i === 2 ? 0 : 1) + (i === 2 ? '' : '%')}</b>
            <small>{t}</small>
          </div>
        ))}
      </div>
      <div className="fields">
        {Object.entries(v).map(([k, a]: any) => (
          <label key={k}>
            {labels[k]}
            <input
              type="number"
              step="any"
              min={0}
              required
              value={a}
              onChange={(e) => set({ ...v, [k]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <div className="row fwrap">
        <span>
          Valore mensile del tempo al netto dei costi{' '}
          <b>
            {saving == null ? '—' : euro(((v.baseMinutes - v.netMinutes) * v.hourly * 52) / 720 - v.budget)}
          </b>
        </span>
        <button className="btn">Salva parametri</button>
      </div>
    </form>
  )
}
export function Settings(ctx: any) {
  const { data, save, post, notify, update, job, open } = ctx,
    p = data.prefs
  const [cancel, ask] = useState(0)
  const [v, set] = useState<any>(() => ({
      auto: p.auto,
      autoAI: p.autoAI,
      hour: p.hour,
      threshold: p.threshold,
      alerts: p.alerts,
    })),
    [ticker, tick] = useState('VWCE.DE'),
    [rows, load] = useState<any[]>([]),
    [enabled, enable] = useState(localStorage.getItem('notify') === 'yes'),
    [report, audit] = useState<any>()
  const assets = data.assets,
    stale = assets.filter((a: any) => a.stale || a.error)
  const groups: any = {}
  for (let a of assets) {
    let g = (groups[a.source] ??= { count: 0, last: '', url: a.url, dates: [] })
    g.count++
    if (g.last < a.knownAt) g.last = a.knownAt
    if (a.date) g.dates.push(a.date)
  }
  async function backup(db: boolean, full = false) {
    try {
      if (db) {
        const r = await fetch(full ? '/api/archive' : '/api/backup', { headers: { 'X-Atlante': token() } })
        if (!r.ok) throw Error('Backup non disponibile')
        download('atlante-privato-' + localDay() + (full ? '.zip' : '.sqlite'), await r.blob())
      } else download('registro-' + localDay() + '.json', JSON.stringify(await api('/api/audit'), null, 2))
    } catch (e: any) {
      notify(e.message)
    }
  }
  async function permissions() {
    if (!('Notification' in window)) return notify('Questo browser non supporta notifiche locali')
    if (!enabled && (await Notification.requestPermission()) !== 'granted')
      return notify('Permesso non concesso nel browser')
    localStorage.setItem('notify', !enabled ? 'yes' : 'no')
    enable(!enabled)
  }
  async function parse(ev: any) {
    let f = ev.target.files[0]
    if (!f) return
    ev.target.value = ''
    try {
      const x = readCSV(await f.text())
      if (!x.length || x.some((r) => !r.date || !r.close)) throw Error('Campi richiesti date e close')
      load(x.map((r) => [r.date, r.close, r.adjusted || null, r.volume || null]))
    } catch (e: any) {
      notify(e.message)
    }
  }
  return (
    <>
      <form
        className="card"
        onSubmit={async (e) => {
          e.preventDefault()
          if (await save(v)) notify('Impostazioni salvate')
        }}
      >
        <h2>Aggiornamenti e notifiche</h2>
        <p className="hint">
          Il server funziona su questo Mac. Se è aperto dopo l’orario scelto recupera il ciclo giornaliero. Le
          notifiche richiedono anche una scheda aperta e il permesso del browser.
        </p>
        {Object.entries({
          auto: 'Aggiorna ogni giorno prezzi, fondamentali e notizie',
          autoAI: 'Dopo l’aggiornamento esegui Ollama sui primi 8 osservati in ordine alfabetico',
          alerts: 'Mostra un riepilogo al giorno nel browser autorizzato',
        }).map(([k, t]) => (
          <label key={k} className="check">
            <input type="checkbox" checked={v[k]} onChange={(e) => set({ ...v, [k]: e.target.checked })} />
            {t}
          </label>
        ))}
        <div className="fields">
          <label>
            Ora locale (0–23)
            <input
              required
              type="number"
              min={0}
              max={23}
              value={v.hour}
              onChange={(e) => set({ ...v, hour: e.target.value })}
            />
          </label>
          <label>
            Variazione assoluta di seduta (%)
            <input
              required
              type="number"
              min=".1"
              max="100"
              step="any"
              value={v.threshold}
              onChange={(e) => set({ ...v, threshold: e.target.value })}
            />
          </label>
        </div>
        <div className="row fwrap">
          <button type="button" className="secondary" onClick={permissions}>
            <Bell size={15} />
            {enabled ? 'Disattiva su questo browser' : 'Autorizza questo browser'}
          </button>
          <button className="btn">Salva impostazioni</button>
        </div>
      </form>
      <article className="card">
        <h2>Stato delle fonti</h2>
        <p className="hint">
          {assets.length} strumenti · {stale.length} da verificare ·{' '}
          {assets.filter((a: any) => a.factsAt).length} schede fondamentali · {data.news.length} notizie ·{' '}
          {data.saved} analisi archiviate.{' '}
          {data.sync ? 'Ultimo ciclo ' + stamp(data.sync.at) : 'Dati iniziali importati.'}
        </p>
        <div className="cluster fwrap">
          {Object.entries({
            all: 'Aggiorna tutto',
            prices: 'Prezzi',
            news: 'Notizie e bilanci',
            holdings: 'Composizione ETF',
          }).map(([k, t]) => (
            <button
              key={k}
              disabled={job.busy}
              className={k === 'all' ? 'btn' : 'secondary'}
              onClick={() => update('/api/refresh', { kind: k })}
            >
              <RefreshCw size={14} />
              {t}
            </button>
          ))}
        </div>
        {stale.map((a: any) => (
          <p key={a.id} className="notice">
            <button className="plain" onClick={() => open(a.id)}>
              {a.id}
            </button>
            {a.error || 'Prezzo datato'} · {date(a.date, true)}
          </p>
        ))}
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Fonte</th>
                <th>Elementi</th>
                <th>Ultima acquisizione</th>
                <th>Esito o seduta</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(groups).map(([k, g]: any) => (
                <tr key={k}>
                  <td>
                    <Source url={g.url}>{k}</Source>
                  </td>
                  <td>{g.count}</td>
                  <td>{stamp(g.last)}</td>
                  <td>
                    {date(g.dates.sort()[0])} – {date(g.dates.at(-1), true)}
                  </td>
                </tr>
              ))}
              {data.status.map((s: any, i: number) => (
                <tr key={i}>
                  <td>
                    <Source url={s.url}>{s.name}</Source>
                  </td>
                  <td>{s.count ?? '—'}</td>
                  <td>{stamp(s.knownAt)}</td>
                  <td className="reason">{s.error || 'Disponibile'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint">
          Prezzi differiti, suscettibili di rettifica. Per ETF obbligazionari e monetari, REIT ed ETC si
          osserva il veicolo quotato. I cambi di riferimento non includono il costo di negoziazione. Verifica
          gli orari nei dossier prima di confrontare le serie.
        </p>
      </article>
      <Pilot {...ctx} />
      <article className="card">
        <h2>Archivio e integrità</h2>
        <p>
          Le operazioni personali e i rapporti rimangono nel database SQLite locale. Il backup SQLite include
          registro, preferenze e istantanee. Il backup completo aggiunge le serie di mercato e le impronte di
          controllo per il ripristino. Conserva questi file in un luogo privato, perché contengono dati
          personali in chiaro.
        </p>
        <div className="cluster fwrap">
          <button className="btn" disabled={job.busy} onClick={() => backup(true, true)}>
            <Download size={15} />
            Backup completo ZIP
          </button>
          <button className="secondary" onClick={() => backup(true)}>
            <Download size={15} />
            Backup SQLite
          </button>
          <button className="secondary" onClick={() => backup(false)}>
            <Download size={15} />
            Registro JSON
          </button>
          <button
            className="secondary"
            onClick={async () => {
              try {
                audit(await api('/api/verify'))
              } catch (e: any) {
                notify(e.message)
              }
            }}
          >
            <ShieldCheck size={15} />
            Verifica integrità
          </button>
        </div>
        {report && (
          <p className="note">
            {report.ok ? 'Controllo superato' : 'Anomalia rilevata'} · {report.journal} righe e{' '}
            {report.snapshots} istantanee. {report.detail}
          </p>
        )}
        <h3 className="spacer">Integra lo storico di uno strumento</h3>
        <p className="hint">
          CSV in euro con colonne date, close, adjusted, volume. Date ISO, per esempio 2026-03-16. Se il
          prezzo rettificato manca si usa la chiusura. I valori importati prevalgono su quelli automatici per
          le stesse date e incidono sulle simulazioni future.
        </p>
        <div className="cluster fwrap">
          <select
            aria-label="Strumento CSV"
            value={ticker}
            onChange={(e) => {
              tick(e.target.value)
              load([])
            }}
          >
            {assets.map((a: any) => (
              <option key={a.id}>{a.id}</option>
            ))}
          </select>
          <label className="secondary file">
            <Upload size={15} />
            Scegli CSV
            <input type="file" accept=".csv,text/csv" onChange={parse} />
          </label>
        </div>
        {!!rows.length && (
          <div className="note">
            <p>
              {ticker} · {rows.length} righe. Prima chiusura {rows[0][0]} · {euro(rows[0][1])}
            </p>
            <div className="cluster">
              <button
                className="btn"
                onClick={async () => {
                  if (await post('quote', { id: ticker, rows })) {
                    load([])
                    notify('Storico integrato')
                  }
                }}
              >
                Conferma integrazione
              </button>
              <button className="plain" onClick={() => load([])}>
                Annulla
              </button>
            </div>
          </div>
        )}
        {!!data.imports?.length && <h3 className="spacer">Importazioni attive</h3>}
        {data.imports?.map((q: any) => (
          <div className="row macro fwrap" key={q.ref}>
            <div>
              <b>
                {q.id} · {q.count} righe
              </b>
              <small>{stamp(q.at)}</small>
            </div>
            {cancel === q.ref ? (
              <div className="cluster">
                <button
                  className="secondary neg"
                  onClick={async () => {
                    if (await post('undo-quote', { ref: q.ref })) {
                      ask(0)
                      notify('Ripristinata la serie precedente')
                    }
                  }}
                >
                  Conferma rimozione
                </button>
                <button className="plain" onClick={() => ask(0)}>
                  Annulla
                </button>
              </div>
            ) : (
              <button className="secondary" onClick={() => ask(q.ref)}>
                Rimuovi importazione
              </button>
            )}
          </div>
        ))}
      </article>
    </>
  )
}
