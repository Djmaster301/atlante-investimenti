import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowDownRight,
  ArrowUpRight,
  Landmark,
  Coins,
  ChartNoAxesCombined,
  Layers,
  Building2,
  Banknote,
  Wallet,
  Globe2,
  ChevronRight,
  ExternalLink,
  X,
  ChartCandlestick,
} from 'lucide-react'
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts'
export const cats: any = {
  stock: 'Azioni',
  etf: 'ETF',
  crypto: 'Cripto',
  fx: 'Valute',
  bond: 'Obbligazioni',
  commodity: 'Materie prime',
  realestate: 'Immobiliare',
  cash: 'Monetario',
  liquid: 'Liquidità',
}
export const colors: any = {
  stock: '#2463aa',
  etf: '#097765',
  crypto: '#ea9834',
  fx: '#7057b4',
  bond: '#60bbad',
  commodity: '#b58d37',
  realestate: '#d2686a',
  cash: '#7896ab',
  liquid: '#acc5ce',
}
export const label: any = {
  quality: 'Qualità',
  value: 'Valutazione',
  growth: 'Crescita',
  mom: 'Momentum 12–1',
  short: 'Momentum 3–1',
  safe: 'Stabilità',
  liquidity: 'Liquidità',
  debt: 'Solidità',
  revision: 'Revisioni',
  ai: 'Segnale AI',
  distance: 'Distanza dal massimo',
}
export const short: any = {
  'VWCE.DE': 'Azioni globali',
  'EUNL.DE': 'MSCI World',
  'AGGH.MI': 'Obbligazioni globali',
  'PHAU.MI': 'Oro fisico',
  'XEON.DE': 'Monetario euro',
  'SXR8.DE': 'S&P 500',
  USD: 'Dollaro USA',
  'IWDP.MI': 'Immobiliare globale',
}
export const name = (a: any) => short[a?.id] || a?.name || a?.id
export const n = (v: any, d = 2) =>
  v == null || !isFinite(v)
    ? '—'
    : Number(v).toLocaleString('it-IT', {
        minimumFractionDigits: d,
        maximumFractionDigits: d,
        useGrouping: true,
      })
export const euro = (v: any, d = 2) => (v == null ? '—' : n(v, d) + ' €')
export const price = (v: any) => euro(v, v > 0 && v < 0.001 ? 8 : v < 1 ? 5 : 2)
export const pct = (v: any, d = 2) => (v == null ? '—' : (v > 0 ? '+' : '') + n(v, d) + '%')
export const date = (v: any, year = false) =>
  !v
    ? '—'
    : new Date(v.length == 10 ? v + 'T12:00:00' : v).toLocaleDateString('it-IT', {
        day: 'numeric',
        month: 'short',
        year: year ? 'numeric' : undefined,
      })
export const stamp = (v: any) =>
  !v
    ? '—'
    : date(v, true) + ' · ' + new Date(v).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
export const localDay = () => new Date().toLocaleDateString('sv-SE')
export const token = () => document.querySelector<HTMLMetaElement>('meta[name=atlante]')?.content || ''
export async function api(path: string, body?: any) {
  const r = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'X-Atlante': token(), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const val = await r.json()
  if (!r.ok) throw Error(val.error || 'Errore del server')
  return val
}
export function download(file: string, body: any) {
  let a = document.createElement('a')
  a.href = URL.createObjectURL(
    body instanceof Blob ? body : new Blob([body], { type: 'text/plain;charset=utf-8' }),
  )
  a.download = file
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
export function csv(file: string, rows: any[][]) {
  download(
    file,
    '\ufeff' +
      rows
        .map((r) =>
          r
            .map((v) => {
              let s = String(v ?? '')
              if (typeof v == 'string' && /^[=+@-]/.test(s)) s = "'" + s
              return '"' + s.replaceAll('"', '""') + '"'
            })
            .join(';'),
        )
        .join('\r\n'),
  )
}
export function readCSV(t: string) {
  const lines = t.trim().split(/\r?\n/)
  const sep = lines[0].includes(';') ? ';' : ','
  const fields = (line: string) => {
    let out: string[] = [],
      v = '',
      quoted = false
    for (let i = 0; i < line.length; i++) {
      let ch = line[i]
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          v += ch
          i++
        } else quoted = !quoted
      } else if (ch === sep && !quoted) {
        out.push(v.trim())
        v = ''
      } else v += ch
    }
    if (quoted) throw Error('Virgolette non bilanciate nella riga CSV')
    return [...out, v.trim()]
  }
  const hdr = fields(lines.shift()!).map((key) => key.toLowerCase())
  if (!hdr.length || new Set(hdr).size !== hdr.length || hdr.some((key) => !key))
    throw Error('Intestazioni CSV mancanti o duplicate')
  return lines
    .filter((l) => l.trim())
    .map((line, i) => {
      const row = fields(line)
      if (row.length !== hdr.length) throw Error('Numero di campi errato alla riga ' + (i + 2))
      return Object.fromEntries(row.map((v, j) => [hdr[j], v.replace(/^(\d+),(\d+)$/, '$1.$2')]))
    })
}
export function Change({ v, badge = false }: any) {
  return (
    <span className={(v == null || v === 0 ? 'muted' : v > 0 ? 'pos' : 'neg') + (badge ? ' change' : '')}>
      {badge && v != null && (v >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />)}
      {pct(v)}
    </span>
  )
}
export function Mark({ a }: any) {
  let C: any =
    (
      {
        stock: ChartCandlestick,
        etf: Layers,
        crypto: Coins,
        fx: Banknote,
        bond: Landmark,
        commodity: ChartNoAxesCombined,
        realestate: Building2,
        cash: Wallet,
      } as any
    )[a?.kind] || Globe2
  const signs: any = {
    BTC: '₿',
    ETH: 'Ξ',
    USD: '$',
    EUR: '€',
    GBP: '£',
    JPY: '¥',
    SOL: 'S',
    'PHAU.MI': 'Au',
    'VWCE.DE': 'W',
    'SXR8.DE': 'S',
    XRP: 'X',
  }
  return (
    <span className="mark" style={{ color: colors[a?.kind], background: colors[a?.kind] + '17' }}>
      {signs[a?.id] || (a?.kind === 'stock' ? a.id.slice(0, 2) : <C size={18} />)}
    </span>
  )
}
export function Instrument({ a, open }: any) {
  return (
    <button className="instrument" onClick={() => open(a.id)}>
      <Mark a={a} />
      <div>
        <b>
          {a.id}
          {a.stale ? ' · datato' : ''}
        </b>
        <small>{name(a)}</small>
      </div>
    </button>
  )
}
export function Source({ url, children }: any) {
  return /^https:\/\//.test(url) ? (
    <a href={url} target="_blank" rel="noreferrer">
      {children || 'Fonte'} <ExternalLink size={12} />
    </a>
  ) : (
    <span>{children || 'Fonte assente'}</span>
  )
}
export function Spark({ values, positive }: any) {
  if (!values?.length) return null
  let min = Math.min(...values),
    range = Math.max(...values) - min || 1
  return (
    <svg className="spark" viewBox="0 0 96 34" preserveAspectRatio="none" aria-hidden="true">
      <polyline
        points={values
          .map((v: number, i: number) =>
            [(i * 96) / (values.length - 1 || 1), 32 - (30 * (v - min)) / range].join(','),
          )
          .join(' ')}
        stroke={(positive ?? values.at(-1) >= values[0]) ? '#0c9175' : '#c95a4e'}
        strokeWidth={1.7}
        fill="none"
        strokeLinejoin="round"
      />
    </svg>
  )
}
export function Graph({ values, height = 218, money = true, color = '#087968', format }: any) {
  let id = React.useId().replace(/:/g, '')
  if (!values?.length) return <div className="empty">Nessuna osservazione disponibile.</div>
  let points = values.map((r: any) => ({ day: r[0], value: r[1] }))
  return (
    <div style={{ height, minWidth: 0, width: '100%' }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 12, bottom: 0, right: 16, left: 0 }}>
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity=".23" />
              <stop offset="100%" stopColor={color} stopOpacity=".01" />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="#e1e9e9" strokeDasharray="3 4" />
          <XAxis
            dataKey="day"
            tickFormatter={format || ((v: any) => date(v))}
            minTickGap={35}
            tick={{ fontSize: 11, fill: '#72828c' }}
            axisLine={false}
            tickLine={false}
            tickMargin={10}
          />
          <YAxis
            width={67}
            domain={['auto', 'auto']}
            tick={{ fontSize: 11, fill: '#72828c' }}
            tickFormatter={(v) => (money ? euro(v, v < 0.01 ? 6 : v < 5 ? 3 : v < 80 ? 2 : 0) : pct(v, 1))}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            labelFormatter={(v) => (format ? format(v) : date(v, true))}
            formatter={(v: any) => [money ? price(v) : pct(v), 'Valore']}
            contentStyle={{ border: '1px solid #dfe8e8', borderRadius: 10, fontSize: 12 }}
          />
          <Area
            type="linear"
            dataKey="value"
            stroke={color}
            strokeWidth={2.2}
            dot={points.length === 1}
            fill={'url(#' + id + ')'}
            isAnimationActive={false}
            baseValue="dataMin"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
export function Tabs({ values, on, value }: any) {
  return (
    <div className="tabs">
      {Object.entries(values).map(([k, v]: any) => (
        <button key={k} className={value === k ? 'on' : ''} onClick={() => on(k)}>
          {v}
        </button>
      ))}
    </div>
  )
}
export function Modal({ close, children, wide = false }: any) {
  const el = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = el.current!
    d.showModal()
    return () => {
      d.close()
    }
  }, [])
  return (
    <dialog
      ref={el}
      className={wide ? 'wide' : ''}
      onCancel={close}
      onClick={(ev) => {
        if (ev.target === el.current) close()
      }}
    >
      <div className="modalbody">
        <button className="iconbtn close" onClick={close} aria-label="Chiudi">
          <X size={20} />
        </button>
        {children}
      </div>
    </dialog>
  )
}
export function Distribution({ p, map }: any) {
  const sums: any = {}
  p.positions.forEach((v: any) => {
    let k = map[v.id]?.kind
    sums[k] = (sums[k] || 0) + v.value
  })
  if (p.cash) sums.liquid = p.cash
  let start = 0
  let items = Object.entries(sums).sort((a: any, b: any) => b[1] - a[1])
  let sectors = items
    .map(([k, v]: any) => {
      let z = start
      start += (100 * v) / p.value
      return colors[k] + ' ' + z + '% ' + start + '%'
    })
    .join(',')
  return (
    <div className="allocation">
      <div className="ring" style={{ background: sectors ? 'conic-gradient(' + sectors + ')' : '#e7ebec' }}>
        <div>
          <b>{p.positions.length}</b>
          <small>strumenti</small>
        </div>
      </div>
      <div className="ringlist">
        {items.map(([k, v]: any) => (
          <div className="row" key={k}>
            <span>
              <i style={{ background: colors[k] }} />
              {cats[k]}
            </span>
            <b>{n((100 * v) / p.value, 1)}%</b>
          </div>
        ))}
      </div>
    </div>
  )
}
export function Headlines({ news, open, limit = 8 }: any) {
  const [max, setMax] = useState(limit)
  return (
    <>
      {news.length === 0 && <div className="empty">Nessuna notizia disponibile con questi filtri.</div>}
      {news.slice(0, max).map((item: any) => (
        <div className="headline" key={item.id}>
          <div className="meta">
            <span>{date(item.date)}</span>
            <span>{item.source}</span>
            {item.ids.slice(0, 4).map((id: string) => (
              <button key={id} className="tag" onClick={() => open(id)}>
                {id}
              </button>
            ))}
          </div>
          <Source url={item.url}>{item.title}</Source>
        </div>
      ))}
      {max < news.length && (
        <button className="plain more" onClick={() => setMax(max + 10)}>
          Mostra altri risultati <ChevronRight size={15} />
        </button>
      )}
    </>
  )
}
