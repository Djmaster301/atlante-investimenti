import { useEffect, useRef, useState } from 'react'
import { ArrowRightLeft, ChevronDown, Download, Plus, Search, X } from 'lucide-react'
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
} from 'recharts'
import { api, cats, Change, csv, date, Instrument, Mark, Modal, n, name, pct, price, Tabs } from './base'
import './compare.css'

type Bar = [string, number, number, number | null]
type Series = Map<string, Bar>
type Cache = Record<string, { stamp: string; series?: Series; error?: string }>
const palette = ['#08796a', '#cf751c', '#2e67b7', '#8957b6', '#c64460', '#6a7f21']
const periods = { m1: '1M', m3: '3M', m6: '6M', m12: '1A', all: 'Tutto' }
const axis = { fontSize: 11, fill: '#657883' }
const valid = (value: number) => Number.isFinite(value) && value > 0
const quote = (v: number) =>
  n(
    v,
    v >= 100
      ? 2
      : v >= 1
        ? 4
        : v >= 0.001
          ? 6
          : Math.min(14, Math.max(8, 4 - Math.floor(Math.log10(v || 1)))),
  )

function useHistory(ids: string[], map: any) {
  const [loaded, set] = useState<Cache>({}),
    [retry, again] = useState(0)
  const requests = useRef(new Map<string, Promise<Series>>())
  const stamps = Object.fromEntries(
    ids.map((id) => [
      id,
      JSON.stringify([
        id,
        map[id]?.knownAt,
        map[id]?.price,
        map[id]?.date,
        map[id]?.manual,
        map[id]?.payloadSHA256,
      ]),
    ]),
  )
  const key = JSON.stringify(stamps)
  useEffect(() => {
    let alive = true
    for (const id of ids) {
      const stamp = stamps[id]
      if (loaded[id]?.stamp === stamp && loaded[id]?.series) continue
      let request = requests.current.get(stamp)
      if (!request) {
        request = api('/api/asset/' + encodeURIComponent(id))
          .then(({ asset }) => {
            if (asset?.id !== id || !Array.isArray(asset?.history)) throw Error('Serie non disponibile')
            let series: Series = new Map()
            for (const bar of asset.history) {
              if (/^\d{4}-\d{2}-\d{2}$/.test(bar[0]) && valid(bar[1]) && valid(bar[2]))
                series.set(bar[0], bar)
            }
            if (!series.size) throw Error('Nessuna chiusura valida')
            return series
          })
          .finally(() => requests.current.delete(stamp))
        requests.current.set(stamp, request)
      }
      request.then(
        (series) => {
          if (alive) set((prev) => ({ ...prev, [id]: { stamp, series } }))
        },
        (err) => {
          if (alive) set((prev) => ({ ...prev, [id]: { stamp, error: String(err.message) } }))
        },
      )
    }
    return () => {
      alive = false
    }
  }, [key, retry])
  const current = Object.fromEntries(
    ids.map((id) => [id, loaded[id]?.stamp === stamps[id] ? loaded[id] : undefined]),
  ) as Cache
  return {
    current,
    retry: () => {
      set((prev) => Object.fromEntries(Object.entries(prev).filter(([, v]) => !v.error)))
      again((v) => v + 1)
    },
  }
}

function commonDays(series: Series[], period: string) {
  if (series.length < 2 || series.some((x) => !x)) return []
  const days = [...series[0].keys()].filter((d) => series.every((s) => s.has(d))).sort()
  if (!days.length || period === 'all') return days
  const end = new Date(days.at(-1)! + 'T00:00:00Z')
  const month = end.getUTCMonth() - Number(period.slice(1))
  const lastDay = new Date(Date.UTC(end.getUTCFullYear(), month + 1, 0)).getUTCDate()
  const cutoff = new Date(Date.UTC(end.getUTCFullYear(), month, Math.min(end.getUTCDate(), lastDay)))
    .toISOString()
    .slice(0, 10)
  return days.filter((day) => day >= cutoff)
}

function summary(values: number[], annual: number) {
  const returns = values.slice(1).map((v, i) => v / values[i] - 1)
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length
  const deviations = returns.map((v) => v - mean)
  const norm = Math.sqrt(deviations.reduce((a, b) => a + b * b, 0))
  const vol = returns.length >= 20 ? 100 * norm * Math.sqrt(annual / (returns.length - 1)) : null
  let high = values[0]
  const dd = values.map((v) => {
    high = Math.max(high, v)
    return (v / high - 1) * 100
  })
  const indexed = values.map((v) => (100 * v) / values[0])
  return { indexed, dd, vol, loss: Math.min(...dd), gain: indexed.at(-1)! - 100, norm, deviations }
}

function corr(a: ReturnType<typeof summary>, b: ReturnType<typeof summary>) {
  if (a.deviations.length < 20 || a.norm < 1e-12 || b.norm < 1e-12) return null
  const dot = a.deviations.reduce((sum, v, i) => sum + v * b.deviations[i], 0)
  return Math.max(-1, Math.min(1, dot / (a.norm * b.norm)))
}

function Picker({ assets, excluding, onPick, close, title }: any) {
  const [q, setQ] = useState('')
  const needle = q.trim().toLocaleLowerCase()
  const items = assets
    .filter(
      (a: any) =>
        !excluding.includes(a.id) &&
        [a.id, a.name, name(a), a.sector, cats[a.kind]].join(' ').toLocaleLowerCase().includes(needle),
    )
    .sort(
      (a: any, b: any) =>
        Number(b.id.startsWith(q.trim().toUpperCase())) - Number(a.id.startsWith(q.trim().toUpperCase())) ||
        a.id.localeCompare(b.id),
    )
  const choose = (id: string) => {
    onPick(id)
    close()
  }
  return (
    <Modal close={close}>
      <h2>{title}</h2>
      <label className="searchinline full">
        <Search size={16} />
        <input
          autoFocus
          aria-label="Cerca nel confronto"
          value={q}
          placeholder="Simbolo, nome o classe"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && items.length) choose(items[0].id)
          }}
        />
      </label>
      <div className="cmp-picks">
        {items.map((a: any) => (
          <button key={a.id} onClick={() => choose(a.id)}>
            <Mark a={a} />
            <span>
              <b>{a.id}</b>
              <small>{name(a)}</small>
            </span>
            <small>{cats[a.kind]}</small>
          </button>
        ))}
      </div>
      {!items.length && <p>Nessun risultato. Puoi importare altri titoli dallo scanner.</p>}
    </Modal>
  )
}

function SeriesChart({
  days,
  lines,
  mode,
}: {
  days: string[]
  lines: { id: string; values: number[] }[]
  mode: 'ratio' | 'dd' | 'indexed'
}) {
  const points = days.map((day, i) => ({
    t: Date.parse(day),
    ...Object.fromEntries(lines.map((line, j) => ['v' + j, line.values[i]])),
  }))
  const ratio = mode === 'ratio',
    draw = mode === 'dd'
  const format = (v: number) => (ratio ? quote(v) : draw ? pct(v) : n(v))
  const axisNumber = (v: number) =>
    ratio
      ? v < 0.001
        ? v.toExponential(2)
        : n(v, v > 1000 ? 0 : v > 1 ? 2 : 5)
      : n(v, 1) + (draw ? '%' : '')
  return (
    <div
      className={ratio ? 'cmp-chart cmp-mini' : 'cmp-chart'}
      role="img"
      aria-label={
        (ratio ? 'Rapporto di prezzo' : draw ? 'Perdita dal massimo' : 'Andamento in base 100') +
        ' · ' +
        lines.map((x) => x.id).join(', ')
      }
    >
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 12, bottom: 3, left: 0, right: 16 }}>
          <CartesianGrid vertical={false} strokeDasharray="3 4" stroke="#dee7e8" />
          <XAxis
            dataKey="t"
            type="number"
            domain={['dataMin', 'dataMax']}
            tickCount={7}
            minTickGap={30}
            tickFormatter={(v) => date(new Date(v).toISOString())}
            tick={axis}
            axisLine={false}
            tickLine={false}
            tickMargin={9}
          />
          <YAxis
            width={ratio ? 82 : 59}
            domain={['auto', 'auto']}
            tickFormatter={axisNumber}
            tick={axis}
            axisLine={false}
            tickLine={false}
          />
          {!ratio && <ReferenceLine y={draw ? 0 : 100} stroke="#899da0" strokeDasharray="4 5" />}
          <Tooltip
            labelFormatter={(v) =>
              Number.isFinite(Number(v)) ? date(new Date(Number(v)).toISOString(), true) : ''
            }
            formatter={(v: any) => format(Number(v))}
            contentStyle={{ border: '1px solid #dfe8e8', borderRadius: 10, fontSize: 12 }}
            cursor={{ stroke: '#a4b9bc', strokeDasharray: '4 4' }}
          />
          {lines.map((line, j) => (
            <Line
              key={line.id}
              dataKey={'v' + j}
              type="linear"
              name={line.id}
              stroke={palette[j]}
              strokeWidth={2.2}
              dot={false}
              activeDot={{ r: 4 }}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

function HistoryState({ ids, current, retry, children }: any) {
  const broken = ids.filter((id: string) => current[id]?.error)
  if (broken.length)
    return (
      <div className="notice" role="alert">
        {broken.map((id: string) => id + ' · ' + current[id].error).join(' / ')}{' '}
        <button className="plain" onClick={retry}>
          Riprova
        </button>
      </div>
    )
  if (ids.some((id: string) => !current[id]?.series))
    return (
      <div className="empty" role="status">
        Lettura delle chiusure…
      </div>
    )
  return children
}

function Caveat({ selected, map, days }: any) {
  const warning = selected.filter((id: string) => map[id].stale || map[id].error || map[id].manual)
  const gaps = selected.filter((id: string) =>
    map[id].gaps?.some(([a, b]: string[]) => a < days.at(-1) && b > days[0]),
  )
  const earlier = selected.filter((id: string) => map[id].date > days.at(-1))
  return (
    <>
      {warning.length > 0 && (
        <div className="notice">
          Dati datati, importati o con errori di aggiornamento per {warning.join(', ')}. Controlla le fonti
          nelle schede.
        </div>
      )}
      {gaps.length > 0 && (
        <p className="hint">
          Intervalli mancanti in {gaps.join(', ')}. Alcuni rendimenti coprono più sedute.
        </p>
      )}
      {earlier.length > 0 && (
        <p className="hint">
          Per {earlier.join(', ')} sono disponibili dati più recenti della fine del confronto.
        </p>
      )}
    </>
  )
}

export default function Compare({ data, map, open, ids, compare, notify }: any) {
  const selected: string[] = [...new Set<string>(ids)].filter((id) => map[id]).slice(0, 6)
  const [period, range] = useState('m12'),
    [mode, metric] = useState<'indexed' | 'dd'>('indexed')
  const [picker, show] = useState<any>(null)
  const [pair, pick] = useState<string[]>(() =>
    selected.includes('BTC') && selected.includes('USD')
      ? ['BTC', 'USD']
      : [...new Set<string>([...selected, ...Object.keys(map)])].slice(0, 2),
  )
  const [amount, quantity] = useState('1')
  const pairRef = useRef<HTMLElement>(null)
  const all = [...new Set([...selected, ...pair])]
  const { current, retry } = useHistory(all, map)
  const series = selected.map((id) => current[id]?.series)
  const days = commonDays(series, period)
  const annual = selected.every((id) => map[id].kind === 'crypto') ? 365 : 252
  const stats =
    days.length >= 2
      ? series.map((s) =>
          summary(
            days.map((d) => s.get(d)![2]),
            annual,
          ),
        )
      : []
  const pDays = commonDays(
    pair.map((id) => current[id]?.series),
    period,
  )
  const [from, to] = pair
  const ratio = pDays.map((d) => current[from].series.get(d)![1] / current[to].series.get(d)![1])
  const rate = ratio.at(-1)
  const amountValue = /^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(amount.trim())
    ? Number(amount.replace(',', '.'))
    : NaN
  const result = amountValue * rate
  const props = { current, retry }
  const close = () => show(null)
  function pairOf(a: string, b: string) {
    pick([a, b])
    pairRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }
  function replace(i: number) {
    show({
      title: i === selected.length ? 'Aggiungi uno strumento' : 'Sostituisci ' + selected[i],
      excluding: selected,
      onPick: (id: string) => {
        const copy = [...selected]
        copy[i] = id
        compare(copy)
      },
    })
  }
  function changeSide(i: number) {
    show({
      title: i === 0 ? 'Strumento di partenza' : 'Strumento di arrivo',
      excluding: pair,
      onPick: (id: string) => pick(i === 0 ? [id, to] : [from, id]),
    })
  }
  function exportSeries() {
    if (!stats.length) return notify('Servono almeno due date comuni')
    csv('atlante-confronto-' + days.at(-1) + '.csv', [
      [
        'data',
        ...selected.flatMap((id) => [
          id + '_chiusura_eur',
          id + '_analitica_eur',
          id + '_base_100',
          id + '_drawdown_pct',
        ]),
      ],
      ...days.map((d, i) => [
        d,
        ...series.flatMap((s, j) => [s.get(d)[1], s.get(d)[2], stats[j].indexed[i], stats[j].dd[i]]),
      ]),
    ])
  }
  return (
    <div className="cmp stack">
      <article className="card">
        <div className="row fwrap">
          <h2>Confronto in euro</h2>
          <div className="cluster fwrap">
            <Tabs values={periods} value={period} on={range} />
            <button className="secondary" disabled={!stats.length} onClick={exportSeries}>
              <Download size={15} /> Esporta CSV
            </button>
          </div>
        </div>
        <div className="cmp-basket">
          {selected.map((id, i) => (
            <div key={id} className="cmp-symbol">
              <button
                title={'Sostituisci ' + name(map[id])}
                aria-label={'Sostituisci ' + id}
                onClick={() => replace(i)}
              >
                <i style={{ background: palette[i] }} />
                {id}
                <ChevronDown size={14} />
              </button>
              {selected.length > 2 && (
                <button
                  aria-label={'Rimuovi ' + id}
                  title={'Rimuovi ' + id}
                  onClick={() => compare(selected.filter((x) => x !== id))}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          ))}
          {selected.length < 6 && (
            <button className="plain" onClick={() => replace(selected.length)}>
              <Plus size={16} /> Aggiungi
            </button>
          )}
        </div>
        <HistoryState ids={selected} {...props}>
          {stats.length ? (
            <>
              <div className="row fwrap cmp-view">
                <Tabs value={mode} on={metric} values={{ indexed: 'Base 100', dd: 'Perdita dal massimo' }} />
                <span className="hint">
                  {date(days[0], true)} – {date(days.at(-1), true)} · {days.length} date comuni
                </span>
              </div>
              <SeriesChart
                days={days}
                lines={selected.map((id, i) => ({ id, values: stats[i][mode] }))}
                mode={mode}
              />
              <Caveat selected={selected} map={map} days={days} />
              <div className="tablewrap">
                <table className="cmp-stats">
                  <thead>
                    <tr>
                      <th>Strumento</th>
                      <th>Ultima chiusura comune</th>
                      <th>Rendimento</th>
                      <th>Vol. annua</th>
                      <th>Perdita massima</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.map((id, i) => (
                      <tr key={id}>
                        <td>
                          <div className="cluster">
                            <i style={{ background: palette[i] }} />
                            <Instrument a={map[id]} open={open} />
                          </div>
                        </td>
                        <td data-label="Chiusura">{price(series[i].get(days.at(-1))[1])}</td>
                        <td data-label="Rendimento">
                          <Change v={stats[i].gain} badge />
                        </td>
                        <td data-label="Vol. annua">{stats[i].vol == null ? '—' : n(stats[i].vol) + '%'}</td>
                        <td data-label="Perdita max">
                          <Change v={stats[i].loss} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="hint">
                La prima data comune vale 100. Rendimenti sulle chiusure rettificate quando disponibili.
                Perdita rispetto al massimo precedente nel periodo. Volatilità campionaria annualizzata su{' '}
                {annual} osservazioni, con almeno 20 rendimenti.
              </p>
            </>
          ) : (
            <div className="empty">
              Servono almeno due strumenti con due date comuni. Cambia periodo o selezione.
            </div>
          )}
        </HistoryState>
      </article>
      {stats.length > 0 && (
        <article className="card">
          <div className="row fwrap">
            <h2>Correlazioni dei rendimenti</h2>
            <div className="cluster fwrap">
              <span className="hint">{days.length - 1} variazioni comuni</span>
              <button
                className="secondary"
                onClick={() =>
                  csv('atlante-correlazioni-' + days.at(-1) + '.csv', [
                    ['strumento', 'dal', 'al', 'variazioni', ...selected],
                    ...selected.map((id, i) => [
                      id,
                      days[0],
                      days.at(-1),
                      days.length - 1,
                      ...stats.map((s) => corr(stats[i], s)),
                    ]),
                  ])
                }
              >
                <Download size={15} /> CSV
              </button>
            </div>
          </div>
          <p className="hint">
            Seleziona un incrocio per esaminare la coppia. Verso +1 i movimenti tendono a coincidere, verso −1
            a divergere.
          </p>
          <div className="tablewrap">
            <table className="cmp-corr">
              <thead>
                <tr>
                  <th scope="col">Pearson</th>
                  {selected.map((id) => (
                    <th key={id} scope="col">
                      {id}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {selected.map((a, i) => (
                  <tr key={a}>
                    <th scope="row">{a}</th>
                    {selected.map((b, j) => {
                      const value = corr(stats[i], stats[j])
                      const bg =
                        value == null
                          ? '#f0f3f5'
                          : (value < 0 ? 'rgba(130,87,177,' : 'rgba(8,127,104,') +
                            (0.035 + 0.29 * Math.abs(value)) +
                            ')'
                      return (
                        <td key={b}>
                          <button
                            disabled={i === j}
                            style={{ background: bg }}
                            onClick={() => pairOf(a, b)}
                            aria-label={
                              a +
                              ' e ' +
                              b +
                              ', correlazione ' +
                              (value == null ? 'non disponibile' : n(value))
                            }
                          >
                            {n(value)}
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">
            Il trattino indica meno di 20 rendimenti o una serie costante, come EUR. Stessa data e orari
            diversi possono attenuare la correlazione. I fine settimana cripto compaiono solo se presenti in
            tutte le serie.
          </p>
        </article>
      )}
      <article className="card" ref={pairRef}>
        <div className="row fwrap">
          <h2>Rapporto di cambio</h2>
          <div className="cluster fwrap">
            <Tabs values={periods} value={period} on={range} />
            <button
              className="secondary"
              disabled={!pDays.length}
              onClick={() =>
                csv('atlante-' + from + '-' + to + '.csv', [
                  ['data', from + '_chiusura_eur', to + '_chiusura_eur', from + '_in_' + to],
                  ...pDays.map((d, i) => [
                    d,
                    current[from].series.get(d)[1],
                    current[to].series.get(d)[1],
                    ratio[i],
                  ]),
                ])
              }
            >
              <Download size={15} /> CSV
            </button>
          </div>
        </div>
        <div className="cmp-pair">
          <div className="cmp-side">
            <label>
              Quantità
              <input
                type="text"
                inputMode="decimal"
                aria-label="Quantità da convertire"
                value={amount}
                maxLength={22}
                onChange={(e) => quantity(e.target.value)}
              />
            </label>
            <button
              className="secondary"
              aria-label={'Cambia strumento di partenza ' + from}
              onClick={() => changeSide(0)}
            >
              {from}
              <ChevronDown size={15} />
            </button>
          </div>
          <button
            className="iconbtn cmp-switch"
            title="Inverti"
            aria-label="Inverti la coppia"
            onClick={() => pick([to, from])}
          >
            <ArrowRightLeft size={18} />
          </button>
          <div className="cmp-side">
            <div>
              Equivalente
              <output>
                {amount.trim() && amountValue >= 0 && Number.isFinite(result) ? quote(result) : '—'}
              </output>
            </div>
            <button
              className="secondary"
              aria-label={'Cambia strumento di arrivo ' + to}
              onClick={() => changeSide(1)}
            >
              {to}
              <ChevronDown size={15} />
            </button>
          </div>
        </div>
        <HistoryState ids={pair} {...props}>
          {pDays.length ? (
            <>
              <div className="row fwrap">
                <div className="cluster fwrap">
                  <b>
                    1 {from} = {quote(rate)} {to}
                  </b>
                  {ratio.length > 1 && <Change v={100 * (rate / ratio[0] - 1)} badge />}
                </div>
                <span className="hint">
                  {date(pDays[0], true)} – {date(pDays.at(-1), true)}
                </span>
              </div>
              {ratio.length >= 2 && (
                <SeriesChart days={pDays} lines={[{ id: to + ' per ' + from, values: ratio }]} mode="ratio" />
              )}
              <Caveat selected={pair} map={map} days={pDays} />
              <p className="hint">
                Prezzo di {from} diviso per il prezzo di {to} in euro, sulle date comuni alla sola coppia.
                Rapporto indicativo delle chiusure, senza rettifiche per dividendi, spread o commissioni. Le
                due sezioni condividono il periodo.
              </p>
            </>
          ) : (
            <div className="empty">Nessuna data comune per questa coppia.</div>
          )}
        </HistoryState>
      </article>
      {picker && <Picker {...picker} close={close} assets={data.assets} />}
    </div>
  )
}
