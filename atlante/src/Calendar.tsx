import { useState } from 'react'
import { Download } from 'lucide-react'
import { Instrument, Change, Source, Tabs, date, stamp, csv, n, localDay } from './base'
export function Earnings({ data, map, open, ticker }: any) {
  const [group, select] = useState(ticker ? 'all' : 'next'),
    [q, set] = useState(''),
    [only, watch] = useState(false),
    [max, show] = useState(ticker ? 12 : 40)
  const all = (data.earnings || []).filter((x: any) => map[x.id] && (!ticker || ticker === x.id))
  const next = all.filter((x: any) => x.status !== 'reported' && x.date >= localDay()),
    past = all.filter((x: any) => x.status === 'reported' && x.date <= localDay())
  const list = (
    group === 'past' ? past : group === 'next' ? next.reverse() : [...next.reverse(), ...past]
  ).filter(
    (x: any) =>
      (!only || data.prefs.watch[x.id]) &&
      [x.id, map[x.id].name].join(' ').toLowerCase().includes(q.toLowerCase()),
  )
  const keys = [
    'date',
    'status',
    'id',
    'estimate',
    'actual',
    'currency',
    'surprise',
    'period',
    'source',
    'knownAt',
    'url',
  ]
  return (
    <div className={ticker ? '' : 'card'}>
      <div className="row fwrap">
        <h2>Utili per azione</h2>
        {!ticker && (
          <button
            className="secondary"
            onClick={() => csv('trimestrali.csv', [keys, ...list.map((x: any) => keys.map((k) => x[k]))])}
          >
            <Download size={15} /> Esporta CSV
          </button>
        )}
      </div>
      {!ticker && (
        <>
          <div className="statgrid">
            {[
              ['Società coperte', new Set(all.map((x: any) => x.id)).size],
              ['Date confermate', next.filter((x: any) => x.status === 'confirmed').length],
              ['Date stimate', next.filter((x: any) => x.status === 'estimated').length],
              ['Risultati con stima', past.filter((x: any) => x.estimate != null).length],
            ].map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <b>{v}</b>
              </div>
            ))}
          </div>
          <div className="row fwrap">
            <Tabs values={{ next: 'Prossime date', past: 'Risultati' }} value={group} on={select} />
            <input
              aria-label="Cerca trimestrale"
              value={q}
              placeholder="Simbolo o società"
              onChange={(e) => set(e.target.value)}
            />
            <label className="check">
              <input type="checkbox" checked={only} onChange={(e) => watch(e.target.checked)} />
              Solo osservati
            </label>
          </div>
        </>
      )}
      <p className="hint">
        Calendario parziale. Le date possono cambiare. Lo scarto è calcolato sul valore assoluto della stima,
        se diverso da zero. Le stime storiche possono essere state riviste dopo il comunicato e sono escluse
        dal punteggio e dal laboratorio.
      </p>
      {!!list.length && (
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                {!ticker && <th>Società</th>}
                <th>Pubblicazione</th>
                <th>Stima</th>
                <th>Risultato</th>
                <th>Scarto</th>
                <th>Fonte</th>
              </tr>
            </thead>
            <tbody>
              {list.slice(0, max).map((x: any, i: number) => (
                <tr key={i}>
                  {!ticker && (
                    <td>
                      <Instrument a={map[x.id]} open={open} />
                    </td>
                  )}
                  <td>
                    <b>{date(x.date, true)}</b>
                    <small>
                      {x.status === 'reported'
                        ? x.period || 'Pubblicato'
                        : x.status === 'confirmed'
                          ? 'Confermata'
                          : 'Stimata'}
                    </small>
                  </td>
                  <td>{x.estimate == null ? '—' : n(x.estimate) + ' ' + x.currency}</td>
                  <td>{x.actual == null ? '—' : n(x.actual) + ' ' + x.currency}</td>
                  <td>
                    <Change v={x.surprise} />
                  </td>
                  <td>
                    <Source url={x.url}>{x.source}</Source>
                    <small>{stamp(x.knownAt)}</small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!list.length && <div className="empty">Nessun dato disponibile con questi filtri.</div>}
      {list.length > max && (
        <button className="plain more" onClick={() => show(max + 40)}>
          Mostra altri risultati
        </button>
      )}
    </div>
  )
}
