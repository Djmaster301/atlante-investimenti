import { useEffect, useState } from 'react'
import { BookOpen, Download, Plus } from 'lucide-react'
import { api, download, Instrument, n, date, stamp, Change, Tabs } from './base'
const benchmarks: any = {
  stock: 'VWCE.DE',
  etf: 'VWCE.DE',
  crypto: 'BTC',
  bond: 'AGGH.MI',
  cash: 'XEON.DE',
  fx: 'EUR',
  realestate: 'IWDP.MI',
  commodity: 'PHAU.MI',
}
function bench(a: any) {
  const k = benchmarks[a.kind] || 'EUR'
  return a.id === k ? (k === 'EUR' ? 'USD' : 'EUR') : k
}
function reflection(row: any) {
  return row.result.state === 'done'
}
function Entry({ x, map, open, submit }: any) {
  const [lesson, set] = useState(x.lesson || '')
  const r = x.result
  return (
    <article className="card">
      <div className="row fwrap">
        <Instrument a={map[x.id]} open={open} />
        <div className="cluster">
          <span className="tag">{x.days} giorni</span>
          <span className={r.state === 'done' ? (r.hit ? 'pos' : 'neg') : 'small'}>
            {r.state === 'waiting'
              ? 'In attesa della prima chiusura'
              : r.state === 'open'
                ? 'In verifica'
                : r.state === 'blocked'
                  ? 'Dati insufficienti'
                  : r.hit
                    ? 'Confermata'
                    : 'Smentita'}
          </span>
        </div>
      </div>
      <h3 className="spacer">
        {x.id} renderà {x.direction === 'above' ? 'più' : 'meno'} di {x.bench} · fiducia {x.confidence}%
      </h3>
      <p>{x.reason}</p>
      <p>
        <b>Condizione che smentirebbe la tesi</b>
        <br />
        {x.invalid}
      </p>
      <small>
        Registrata il {stamp(x.at)} · Punteggio iniziale {n(x.score, 1)} · Segnale AI {n(x.ai)}
      </small>
      {r.start && (
        <p className="hint">
          Dal {date(r.start, true)} · Scadenza {date(r.due, true)}{' '}
          {r.end && '· Chiusura usata ' + date(r.end, true)}
        </p>
      )}
      {r.error && <p className="notice">{r.error}</p>}
      {reflection(x) && (
        <>
          <div className="statgrid">
            <div>
              <small>{x.id}</small>
              <b>
                <Change v={r.ret} />
              </b>
            </div>
            <div>
              <small>{x.bench}</small>
              <b>
                <Change v={r.benchmark} />
              </b>
            </div>
            <div>
              <small>Scarto in punti</small>
              <b>{n(r.diff)}</b>
            </div>
            <div>
              <small>Brier</small>
              <b>{n(r.brier, 3)}</b>
            </div>
          </div>
          <label>
            Che cosa hai imparato?
            <textarea value={lesson} maxLength={1000} rows={3} onChange={(e) => set(e.target.value)} />
          </label>
          <button
            className="secondary"
            disabled={!lesson.trim() || lesson === x.lesson}
            onClick={() => submit('lesson', { ref: x.ref, text: lesson })}
          >
            Salva conclusione
          </button>
        </>
      )}
    </article>
  )
}
export default function Diary({ data, map, open, notify }: any) {
  const [entries, load] = useState<any[]>([]),
    [busy, wait] = useState(false),
    [filter, setFilter] = useState('all'),
    [form, toggle] = useState(false)
  const watched = Object.keys(data.prefs.watch),
    first = watched[0] || 'MSFT'
  const [draft, set] = useState<any>({
    id: first,
    bench: bench(map[first]),
    days: 90,
    direction: 'above',
    confidence: 60,
    reason: data.prefs.watch[first] || '',
    invalid: '',
  })
  const assets = [...data.assets].sort((a, b) => a.id.localeCompare(b.id))
  const options = assets.map((a) => (
    <option key={a.id} value={a.id}>
      {a.id} · {a.name}
    </option>
  ))
  const done = entries.filter(reflection),
    wins = done.filter((x: any) => x.result.hit).length
  useEffect(() => {
    let mounted = true
    api('/api/diary')
      .then((r) => {
        if (mounted) load(r)
      })
      .catch((e) => notify(e.message))
    return () => {
      mounted = false
    }
  }, [data.snapshots])
  async function submit(k: string, b: any) {
    if (busy) return
    wait(true)
    try {
      const results = await api('/api/' + k, b)
      load(results)
      notify(k === 'lesson' ? 'Conclusione registrata' : 'Tesi registrata con data e impronta')
      if (k === 'hypothesis') {
        toggle(false)
        setFilter('all')
        set({ ...draft, reason: '', invalid: '' })
      }
    } catch (e: any) {
      notify(e.message)
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <article className="card">
        <div className="row fwrap">
          <h2>Diario delle ipotesi</h2>
          <div className="cluster fwrap">
            <button
              className="secondary"
              disabled={!entries.length}
              onClick={() => download('atlante-diario.json', JSON.stringify(entries, null, 2))}
            >
              <Download size={15} /> Esporta
            </button>
            <button className="btn" onClick={() => toggle(!form)}>
              {form ? (
                'Chiudi'
              ) : (
                <>
                  <Plus size={16} />
                  Nuova tesi
                </>
              )}
            </button>
          </div>
        </div>
        <p>
          Registra in anticipo quale strumento avrà il rendimento maggiore. La prima chiusura comune dopo la
          registrazione fissa la partenza. La verifica avviene sulla prima chiusura comune alla scadenza o
          entro i 10 giorni successivi.
        </p>
        <div className="statgrid">
          <div>
            <small>Registrate</small>
            <b>{entries.length}</b>
          </div>
          <div>
            <small>Concluse</small>
            <b>{done.length}</b>
          </div>
          <div>
            <small>Confermate</small>
            <b>{done.length ? n((100 * wins) / done.length, 1) + '%' : '—'}</b>
          </div>
          <div>
            <small>Brier medio</small>
            <b>
              {done.length
                ? n(done.reduce((sum: number, x: any) => sum + x.result.brier, 0) / done.length, 3)
                : '—'}
            </b>
          </div>
        </div>
        <p className="hint">
          Rendimenti lordi in euro, rettificati quando disponibili. A parità di risultato, una previsione di
          superiorità o inferiorità non si realizza. Il punteggio di Brier misura l’errore quadratico tra
          fiducia ed esito da 0 a 1. Valori più bassi indicano maggiore accuratezza. Poche ipotesi, spesso
          correlate, non dimostrano abilità.
        </p>
        {form && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              submit('hypothesis', draft)
            }}
          >
            <div className="fields">
              <label>
                Strumento
                <select
                  value={draft.id}
                  onChange={(e) => {
                    let id = e.target.value
                    set({
                      ...draft,
                      id,
                      bench: bench(map[id]),
                      reason: data.prefs.watch[id] || '',
                      invalid: '',
                    })
                  }}
                >
                  {options}
                </select>
              </label>
              <label>
                Ipotesi
                <select
                  value={draft.direction}
                  onChange={(e) => set({ ...draft, direction: e.target.value })}
                >
                  <option value="above">Renderà più di</option>
                  <option value="below">Renderà meno di</option>
                </select>
              </label>
              <label>
                Riferimento
                <select value={draft.bench} onChange={(e) => set({ ...draft, bench: e.target.value })}>
                  {options}
                </select>
              </label>
              <label>
                Orizzonte
                <select value={draft.days} onChange={(e) => set({ ...draft, days: +e.target.value })}>
                  {[7, 30, 90, 180, 365].map((k) => (
                    <option key={k} value={k}>
                      {k} giorni
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Fiducia (%)
                <input
                  type="number"
                  min={50}
                  max={100}
                  required
                  value={draft.confidence}
                  onChange={(e) => set({ ...draft, confidence: e.target.value })}
                />
              </label>
            </div>
            <label>
              Perché ti aspetti questo risultato?
              <textarea
                required
                maxLength={800}
                rows={3}
                value={draft.reason}
                onChange={(e) => set({ ...draft, reason: e.target.value })}
              />
            </label>
            <label>
              Quale evidenza ti farebbe cambiare idea?
              <textarea
                required
                maxLength={800}
                rows={3}
                value={draft.invalid}
                onChange={(e) => set({ ...draft, invalid: e.target.value })}
              />
            </label>
            <p className="hint">
              Il registro conserva tutte le tesi. Dopo il salvataggio i parametri restano fissi. La condizione
              di riesame è una nota da valutare manualmente. Le serie modificate a mano sono escluse.
            </p>
            <button className="btn spacer" disabled={busy || draft.id === draft.bench}>
              <BookOpen size={15} />
              Registra nel diario
            </button>
          </form>
        )}
        {!form && !!entries.length && (
          <div className="spacer">
            <Tabs values={{ all: 'Tutte', open: 'Aperte', done: 'Concluse' }} value={filter} on={setFilter} />
          </div>
        )}
      </article>
      {entries
        .filter((x) => filter === 'all' || (filter === 'done') === reflection(x))
        .map((x) => (
          <Entry key={x.ref} x={x} map={map} open={open} submit={submit} />
        ))}
    </>
  )
}
