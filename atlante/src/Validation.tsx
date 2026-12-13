import { useEffect, useState } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import { cats, date, n, pct, Change, csv } from './base'
export default function Validation({ replay }: any) {
  const [rows, load] = useState<any[]>([]),
    [stress, cost] = useState(false),
    [error, set] = useState('')
  useEffect(() => {
    fetch('/collaudo.json')
      .then((r) => r.json())
      .then(load)
      .catch(() => set('Tabella di collaudo non disponibile'))
  }, [])
  if (!rows.length) return <div className="lab-block">{error || 'Apertura risultati…'}</div>
  const selected = rows.filter((x) => x.costo_EUR === (stress ? 2 : 1))
  const wins = selected.filter((x) => x.scarto_pp > 0)
  const beat = selected.filter((x) => x.regola_pct > x.mediana_casuale_pct)
  const all = wins.filter((x) => x.dd_regola_pct >= x.dd_passivo_pct && x.regola_pct > x.mediana_casuale_pct)
  const cols = Object.keys(rows[0])
  return (
    <>
      <article className="lab-block">
        <div className="lab-row">
          <h3>Prova iniziale · 34 simulazioni</h3>
          <div className="lab-tabs">
            <button aria-pressed={!stress} onClick={() => cost(false)}>
              Costi di base
            </button>
            <button aria-pressed={stress} onClick={() => cost(true)}>
              Costi più alti
            </button>
          </div>
        </div>
        <p>
          Un anno fino al {date(rows[0].fine, true)}, capitale iniziale di 10.000 € e 100 controlli casuali
          per caso. Ogni eseguito costa {stress ? '2 € più 20' : '1 € più 5'} punti base sul controvalore.
          Fiscalità esclusa.
        </p>
        <div className="statgrid">
          {[
            ['Sopra il riferimento', wins.length],
            ['Sopra la mediana casuale', beat.length],
            ['Entrambi con calo massimo non peggiore', all.length],
          ].map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <b>
                {v} su {selected.length}
              </b>
            </div>
          ))}
        </div>
        <p>
          Le regole quantitative condividono periodi e strumenti. Un risultato superiore al riferimento può
          comunque corrispondere a una perdita. Questa prova non misura il contributo dell’AI. La prova
          prospettica confronta i conti ibrido e quantitativo sulle decisioni future.
        </p>
        <div className="lab-scroll">
          <table>
            <thead>
              <tr>
                {[
                  'Classe',
                  'Cadenza',
                  'Passivo',
                  'Regola',
                  'Scarto (punti)',
                  'Mediana casuale',
                  'Calo regola',
                  'Calo passivo',
                  'Operazioni',
                  '',
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {selected.map((x) => (
                <tr key={x.gruppo + x.cadenza}>
                  <th>
                    {cats[x.gruppo] || 'Allocazione'}
                    <small>{x.riferimento}</small>
                  </th>
                  <td>{x.cadenza === 'monthly' ? 'Mensile' : 'Settimanale'}</td>
                  <td>
                    <Change v={x.passivo_pct} />
                  </td>
                  <td>
                    <Change v={x.regola_pct} />
                  </td>
                  <td>{n(x.scarto_pp)}</td>
                  <td>{pct(x.mediana_casuale_pct)}</td>
                  <td>{pct(x.dd_regola_pct)}</td>
                  <td>{pct(x.dd_passivo_pct)}</td>
                  <td>{x.operazioni}</td>
                  <td>
                    <button className="lab-link" onClick={() => replay(x)}>
                      Ricalcola <ArrowRight size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          La tabella conserva il collaudo iniziale. «Ricalcola» applica la stessa impostazione alla versione
          locale dei dati e alla data di chiusura originaria. Aggiornamenti delle serie, nuovi titoli o
          importazioni personali possono modificare i risultati.
        </p>
        <button
          className="lab-link"
          onClick={() => csv('atlante-collaudo.csv', [cols, ...rows.map((x) => cols.map((k) => x[k]))])}
        >
          <Download size={15} /> Esporta le 34 varianti
        </button>
      </article>
    </>
  )
}
