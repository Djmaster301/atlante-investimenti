import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { api, csv, date, euro, Instrument, n, pct, Source, Tabs } from './base'
import './portfolio-risk.css'

type Position = { id: string; value: number }
type Portfolio = { positions: Position[]; cash: number; value: number }
type Series = { id: string; prices: Map<string, number>; carry: Set<string>; crypto: boolean }
type Samples = { key: string; series?: Series[]; failure?: string }
type Interval = { start: string; end: string; ret: number; parts: number[] }
const minRisk = 30,
  minTail = 100
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0)
const pp = (v: number | null) => (v == null ? '—' : n(v, 2) + ' pp')
const percent = (v: number | null) => (v == null ? '—' : n(v, 2) + '%')
const timeRange = { m3: '3M', m12: '1A', all: 'Tutto' }

function prices(asset: any): Series {
  if (!asset || !Array.isArray(asset.history)) throw Error('Storico non disponibile')
  const spot = asset.kind === 'fx' || asset.kind === 'crypto'
  if (!spot && asset.adjusted === false && !asset.manual) throw Error('Rettifiche mancanti')
  const prices = new Map<string, number>()
  for (const bar of asset.history) {
    const [day, , value] = bar
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(value) && value > 0) prices.set(day, value)
  }
  if (!prices.size) throw Error('Nessuna chiusura valida')
  return {
    id: asset.id,
    prices,
    carry: new Set<string>(asset.fxCarryDates || []),
    crypto: asset.kind === 'crypto',
  }
}

function usePortfolioHistory(positions: Position[], map: any) {
  const [retry, attempt] = useState(0)
  const [state, set] = useState<Samples>({ key: '' })
  const ids = positions.map((item) => item.id)
  const key = JSON.stringify([
    retry,
    ids.map((id) => [id, map[id]?.knownAt, map[id]?.date, map[id]?.manual, map[id]?.payloadSHA256]),
  ])
  useEffect(() => {
    if (!ids.length) return
    let alive = true
    async function load() {
      const series: Series[] = []
      for (let i = 0; i < ids.length; i += 4) {
        const group = await Promise.all(
          ids.slice(i, i + 4).map(async (id) => {
            try {
              const { asset } = await api('/api/asset/' + encodeURIComponent(id))
              if (asset?.id !== id) throw Error('Identificativo inatteso')
              return prices(asset)
            } catch (err: any) {
              throw Error(id + ' · ' + err.message)
            }
          }),
        )
        if (!alive) return
        series.push(...group)
      }
      if (alive) set({ key, series })
    }
    load().catch((e) => {
      if (alive) set({ key, failure: String(e.message) })
    })
    return () => {
      alive = false
    }
  }, [key])
  return {
    series: state.key === key ? state.series : null,
    failure: state.key === key ? state.failure : null,
    retry: () => attempt((k) => k + 1),
  }
}

function cutoff(day: string, period: string) {
  if (!day || period === 'all') return ''
  const d = new Date(day + 'T00:00:00Z')
  const y = d.getUTCFullYear(),
    m = d.getUTCMonth() - Number(period.slice(1))
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m, Math.min(last, d.getUTCDate()))).toISOString().slice(0, 10)
}

function diagnostic(p: Portfolio, series: Series[], period: string) {
  if (!series.length || !(p.value > 0) || series.length !== p.positions.length) return null
  const weights = p.positions.map((x) => x.value / p.value)
  const invested = sum(weights)
  const effective = invested > 0 ? invested ** 2 / sum(weights.map((w) => w * w)) : null
  const allCrypto = series.every((s) => s.crypto)
  const annual = allCrypto ? 365 : 252
  const common = [...series[0].prices.keys()].filter((d) => series.every((s) => s.prices.has(d))).sort()
  const usable = common.filter((d) => series.every((s) => !s.carry.has(d)))
  const start = cutoff(usable.at(-1), period)
  const days = usable.filter((d) => d >= start)
  const removed = common.filter((d) => d >= start && d <= days.at(-1)).length - days.length
  const intervals: Interval[] = []
  for (let i = 1; i < days.length; i++) {
    const prev = days[i - 1],
      day = days[i]
    if ((Date.parse(day) - Date.parse(prev)) / 86400000 > (allCrypto ? 1 : 7)) continue
    const parts = series.map((s, j) => weights[j] * (s.prices.get(day)! / s.prices.get(prev)! - 1))
    intervals.push({ start: prev, end: day, parts, ret: sum(parts) })
  }
  const count = intervals.length
  const mean = count ? sum(intervals.map((x) => x.ret)) / count : 0
  const ss = sum(intervals.map((x) => (x.ret - mean) ** 2))
  const vol = count >= minRisk ? 100 * Math.sqrt((annual * ss) / (count - 1)) : null
  // Covarianza di ciascun rendimento ponderato con il rendimento del portafoglio.
  const contributions = p.positions
    .map((position, i) => {
      const partMean = count ? sum(intervals.map((x) => x.parts[i])) / count : 0
      const product = sum(intervals.map((x) => (x.parts[i] - partMean) * (x.ret - mean)))
      const fraction = vol != null && vol > 1e-10 ? product / ss : null
      return {
        id: position.id,
        weight: 100 * weights[i],
        share: fraction == null ? null : 100 * fraction,
        points: fraction == null ? null : fraction * vol,
      }
    })
    .sort((a, b) => (b.points ?? b.weight) - (a.points ?? a.weight))
  const ordered = [...intervals].sort((a, b) => a.ret - b.ret)
  const worst = ordered[0]
  // La frazione di osservazione alla soglia conserva esattamente il 5% del campione.
  let tail: number | null = null
  if (count >= minTail) {
    const size = count / 20,
      whole = Math.floor(size),
      remaining = size - whole
    tail = (sum(ordered.slice(0, whole).map((x) => x.ret)) + remaining * ordered[whole].ret) / size
  }
  return {
    count,
    annual,
    days,
    removed,
    gaps: Math.max(0, days.length - 1 - count),
    contributions,
    vol,
    tail,
    worst,
    effective,
    invested,
    extremes: ordered.slice(0, 5),
  }
}

function Report({ p, series, period, map, open }: any) {
  const q = diagnostic(p, series, period)
  if (!q || !q.count)
    return (
      <p className="notice">
        Mancano intervalli con chiusure comuni a tutte le posizioni. Prova a estendere il periodo o a
        controllare le serie.
      </p>
    )
  const { days, worst, contributions, tail, vol, count } = q
  const largest = Math.max(...contributions.map((r) => Math.abs(r.points ?? 0)), 1e-10)
  const leader = contributions.reduce((a, b) => (a.weight > b.weight ? a : b))
  const cashWeight = (100 * p.cash) / p.value
  const extra = p.positions.filter((x: Position) => map[x.id].date > days.at(-1)).map((x: Position) => x.id)
  const manual = p.positions.filter((x: Position) => map[x.id].manual).map((x: Position) => x.id)
  const worstIndex = worst.parts.indexOf(Math.min(...worst.parts))
  const weakest = p.positions[worstIndex].id
  function exportRows() {
    const columns = [
      'strumento',
      'peso_pct',
      'contributo_vol_pp',
      'quota_rischio_pct',
      'dal',
      'al',
      'intervalli',
      'vol_annua_pct',
      'var_min_pct',
      'media_coda_pct',
    ]
    const context = [days[0], days.at(-1), count, vol, worst.ret * 100, tail == null ? null : 100 * tail]
    const rows = contributions.map((x) => [x.id, x.weight, x.points, x.share, ...context])
    if (p.cash > 0) rows.push(['Liquidità EUR', cashWeight, 0, vol ? 0 : null, ...context])
    csv('atlante-rischio-' + days.at(-1) + '.csv', [columns, ...rows])
  }
  return (
    <>
      <div className="row fwrap risk-caption">
        <span>
          {date(days[0], true)} – {date(days.at(-1), true)} · {count} intervalli comuni
        </span>
        <button className="plain" onClick={exportRows}>
          <Download size={14} /> Esporta CSV
        </button>
      </div>
      {manual.length > 0 && (
        <p className="notice">
          Sono presenti quotazioni importate per {manual.join(', ')}. Verifica le rettifiche prima di
          interpretare i dati.
        </p>
      )}
      {extra.length > 0 && (
        <p className="hint">Ultima data comune precedente alle ultime chiusure di {extra.join(', ')}.</p>
      )}
      <div className="statgrid risk-tiles">
        <div>
          <small>Volatilità annua</small>
          <b>{percent(vol)}</b>
          <small>
            {vol == null ? 'Minimo ' + minRisk + ' intervalli' : q.annual + ' intervalli per anno'}
          </small>
        </div>
        <div>
          <small>Intervallo peggiore</small>
          <b>{pct(100 * worst.ret)}</b>
          <small>{euro(p.value * worst.ret)} sul capitale attuale</small>
        </div>
        <div>
          <small>Media del 5% peggiore</small>
          <b>{tail == null ? '—' : pct(100 * tail)}</b>
          <small>
            {tail == null
              ? 'Minimo ' + minTail + ' intervalli'
              : euro(p.value * tail) + ' sul capitale attuale'}
          </small>
        </div>
        <div>
          <small>Titoli equivalenti</small>
          <b>
            {n(q.effective, 1)} su {p.positions.length}
          </b>
          <small>
            {leader.id} pesa il {n(leader.weight / q.invested, 1)}% dell’investito
          </small>
        </div>
      </div>
      <h3>Da dove viene la volatilità</h3>
      {vol === 0 && <p className="hint">La serie è costante. La quota relativa di rischio è indefinita.</p>}
      <div className="tablewrap">
        <table className="risk-table">
          <thead>
            <tr>
              <th>Strumento</th>
              <th>Peso sul totale</th>
              <th>Contributo annuo</th>
              <th>Quota di rischio</th>
            </tr>
          </thead>
          <tbody>
            {contributions.map((item) => (
              <tr key={item.id}>
                <td>
                  <Instrument a={map[item.id]} open={open} />
                </td>
                <td data-field="Peso">{percent(item.weight)}</td>
                <td data-field="Contributo">
                  <div className="risk-contrib">
                    <span className="risk-scale" aria-hidden="true">
                      <i
                        style={{
                          width: (100 * Math.abs(item.points ?? 0)) / largest + '%',
                          background: (item.points ?? 0) < 0 ? '#976fc6' : '#0e8c77',
                        }}
                      />
                    </span>
                    {pp(item.points)}
                  </div>
                </td>
                <td data-field="Rischio">
                  <b>{percent(item.share)}</b>
                </td>
              </tr>
            ))}
            {p.cash > 0 && (
              <tr>
                <td>Liquidità in euro</td>
                <td data-field="Peso">{percent(cashWeight)}</td>
                <td data-field="Contributo">{pp(0)}</td>
                <td data-field="Rischio">{vol ? percent(0) : '—'}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="hint">
        I contributi in punti percentuali (pp) si sommano alla volatilità annua, salvo arrotondamenti. Un
        valore negativo indica un effetto di compensazione nel campione. La quota di altri strumenti può
        quindi superare il 100%.
      </p>
      <div className="risk-worst">
        <h3>
          Dal {date(worst.start, true)} al {date(worst.end, true)}
        </h3>
        <p>
          {worst.ret < 0 ? (
            <>
              Nel peggior intervallo {weakest} avrebbe inciso per{' '}
              <b>{euro(p.value * worst.parts[worstIndex])}</b> sulla variazione complessiva di{' '}
              <b>{euro(p.value * worst.ret)}</b>.
            </>
          ) : (
            'Il campione non contiene variazioni negative a questi pesi.'
          )}
        </p>
        <details>
          <summary>Gli intervalli peggiori</summary>
          {q.extremes.map((row) => (
            <div key={row.end} className="row macro fwrap">
              <span>
                {date(row.start, true)} – {date(row.end, true)}
              </span>
              <b>
                {pct(100 * row.ret)} · {euro(p.value * row.ret)}
              </b>
            </div>
          ))}
        </details>
      </div>
      <details className="risk-method">
        <summary>Metodo, concentrazione e limiti</summary>
        <p>
          Usiamo rendimenti semplici fra chiusure rettificate in euro sulle sole date comuni. Nessun prezzo
          viene riportato da un giorno precedente. Nel periodo abbiamo scartato {q.removed} date con tasso di
          cambio di un giorno precedente e {q.gaps} intervalli superiori a{' '}
          {q.annual === 365 ? 'un giorno' : 'sette giorni solari'}. Uno stesso intervallo può comprendere
          weekend o festività. Le chiusure avvengono a orari diversi.
        </p>
        <p>
          Ogni intervallo riparte dai pesi attuali. La liquidità in euro ha rendimento e rischio nulli per
          ipotesi. Gli ETF monetari hanno invece prezzi variabili. Costi e imposte sono esclusi. Le
          esposizioni attuali possono essere diverse da quelle effettivamente detenute in passato.
        </p>
        <p>
          Da {minRisk} intervalli stimiamo la deviazione standard campionaria moltiplicata per la radice di{' '}
          {q.annual}. Il contributo di un titolo è la volatilità annua moltiplicata per il suo peso e per il
          rapporto tra la covarianza con il portafoglio e la varianza del portafoglio.{' '}
          <Source url="https://portfoliooptimizationbook.com/book/11.3-risk-contributions.html">
            Scomposizione del rischio
          </Source>
        </p>
        <p>
          I titoli equivalenti sono il reciproco della somma dei quadrati dei pesi sul solo capitale
          investito. Indicano la concentrazione per strumento, senza considerare le correlazioni o le
          partecipazioni comuni fra fondi.
        </p>
        <p>
          Da {minTail} intervalli calcoliamo la media del 5% dei rendimenti più bassi, attribuendo un peso
          frazionario all’ultimo valore per mantenere esattamente il 5%. Gli importi applicano le variazioni
          al capitale di oggi. Poche osservazioni estreme rendono la stima instabile. Perdite future maggiori
          restano possibili.
        </p>
      </details>
    </>
  )
}

export default function PortfolioRisk({ data, map, open }: any) {
  const p: Portfolio = data.portfolio
  const [period, select] = useState('m12')
  const { series, failure, retry } = usePortfolioHistory(p.positions, map)
  return (
    <article className="card portfolio-risk">
      <div className="row fwrap">
        <h2>Rischio ai pesi attuali</h2>
        {p.positions.length > 0 && <Tabs values={timeRange} value={period} on={select} />}
      </div>
      {!p.positions.length ? (
        <p>
          {p.cash > 0
            ? 'Il portafoglio contiene solo liquidità in euro. La volatilità è zero per ipotesi. Mancano titoli per stimare concentrazione e perdite storiche.'
            : 'Aggiungi almeno una posizione al registro per esaminare il rischio.'}
        </p>
      ) : (
        <>
          <p>
            Quanto avrebbe oscillato il capitale di oggi mantenendo gli stessi pesi in ogni intervallo? Il
            rendimento effettivo del registro è nella scheda Posizioni.
          </p>
          {failure ? (
            <p className="notice" role="alert">
              {failure}. Calcolo sospeso per evitare di escludere una posizione.{' '}
              <button className="plain" onClick={retry}>
                Riprova
              </button>
            </p>
          ) : !series ? (
            <p className="hint" role="status">
              Allineamento delle serie storiche…
            </p>
          ) : (
            <Report p={p} series={series} period={period} map={map} open={open} />
          )}
        </>
      )}
    </article>
  )
}
