import { useState } from 'react'
import { BellPlus, X } from 'lucide-react'
import { n, price, date } from './base'
const metrics: any = {
  price: 'Prezzo in EUR',
  r1: 'Rendimento di seduta (%)',
  r5: 'Rendimento su 5 sedute (%)',
  score: 'Punteggio',
  vol: 'Volatilità annualizzata (%)',
  distance: 'Distanza dal massimo (%)',
  volRatio: 'Controvalore / mediana',
}
const value = (v: number, key: string) => (v == null ? '—' : key === 'price' ? price(v) : n(v, 3))
export default function AlertRules({ data, map, post, open, notify }: any) {
  const [id, choose] = useState(Object.keys(data.prefs.watch)[0] || 'BTC'),
    [metric, kind] = useState('price'),
    [side, mode] = useState('above'),
    [level, set] = useState(''),
    [add, show] = useState(false),
    [busy, wait] = useState(false)
  const a = map[id]
  const rules = data.rules || []
  async function create() {
    if (!level || busy) return
    wait(true)
    if (await post('alert-rule', { id, side, metric, level })) {
      show(false)
      set('')
      notify('Condizione attiva su ' + id)
    }
    wait(false)
  }
  return (
    <article className="card">
      <div className="row fwrap">
        <h2>
          Condizioni personali <span className="count">{rules.length}</span>
        </h2>
        <button className="secondary" onClick={() => show(!add)}>
          {add ? (
            <>
              <X size={15} />
              Chiudi
            </>
          ) : (
            <>
              <BellPlus size={15} />
              Nuova condizione
            </>
          )}
        </button>
      </div>
      {add && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            create()
          }}
        >
          <div className="fields">
            <label>
              Strumento
              <select
                value={id}
                onChange={(e) => {
                  choose(e.target.value)
                  set('')
                }}
              >
                {[...data.assets]
                  .sort((a, b) => a.id.localeCompare(b.id))
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.id} · {x.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Indicatore
              <select
                value={metric}
                onChange={(e) => {
                  kind(e.target.value)
                  set('')
                }}
              >
                {Object.entries(metrics).map(([k, t]: any) => (
                  <option value={k} key={k}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Condizione
              <select value={side} onChange={(e) => mode(e.target.value)}>
                <option value="above">Maggiore o uguale a</option>
                <option value="below">Minore o uguale a</option>
              </select>
            </label>
            <label>
              Soglia
              <input type="number" step="any" required value={level} onChange={(e) => set(e.target.value)} />
            </label>
          </div>
          <div className="row fwrap">
            <small>
              Dato corrente · {value(a[metric], metric)} al {date(a.date, true)}
              {a.stale || a.error || a[metric] == null ? ' · verifica sospesa' : ''}
            </small>
            <button className="btn" disabled={busy}>
              Attiva condizione
            </button>
          </div>
        </form>
      )}
      {(!!rules.length || add) && (
        <p className="hint">
          Controllo alla creazione e a ogni aggiornamento sui dati disponibili, mai in tempo reale. Dopo il
          primo avviso la condizione si riattiva quando rientra sotto o sopra la soglia. Se un dato manca o è
          datato, il controllo resta sospeso.
        </p>
      )}
      {rules.map((r: any) => {
        let x = map[r.id]
        return (
          <div key={r.ref} className="macro row fwrap">
            <div>
              <button className="plain" onClick={() => open(r.id)}>
                {r.id}
              </button>{' '}
              · {r.label} {r.side === 'above' ? '≥' : '≤'} {value(r.level, r.metric)}
              <small>
                {!x || x.stale || x.error || x[r.metric] == null
                  ? 'Sospesa'
                  : r.active
                    ? 'Condizione raggiunta'
                    : 'In osservazione'}{' '}
                · {r.hits} avvisi · Valore {value(x?.[r.metric], r.metric)}
              </small>
            </div>
            <button className="plain" onClick={() => post('drop-rule', { ref: r.ref })}>
              Disattiva
            </button>
          </div>
        )
      })}
    </article>
  )
}
