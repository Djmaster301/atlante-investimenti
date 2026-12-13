import { useEffect, useState } from 'react'
import {
  ArrowRight,
  Plus,
  Download,
  Star,
  Search,
  ArrowUpRight,
  Globe2,
  ArrowUpDown,
  ArrowDown,
  ArrowUp,
} from 'lucide-react'
import {
  cats,
  name,
  n,
  euro,
  price,
  date,
  api,
  csv,
  Change,
  Mark,
  Instrument,
  Source,
  Spark,
  Graph,
  Tabs,
  Distribution,
  Headlines,
} from './base'
export function Today({ data, map, go, open }: any) {
  const { portfolio: p, prefs, news, macro, assets } = data
  const [period, periodSet] = useState('90'),
    [filter, setFilter] = useState('all')
  const watch = Object.keys(prefs.watch)
  const series = p.curve.filter(
    (r: any) => period === '0' || new Date(r[0]).valueOf() >= Date.now() - Number(period) * 86400000,
  )
  const base = series.length === p.curve.length ? 0 : series[0]?.[2]
  const change =
    !p.gap && p.twr != null && base != null && series.at(-1)?.[2] != null && base !== -100
      ? 100 * ((100 + series.at(-1)[2]) / (100 + base) - 1)
      : null
  const select = ['VWCE.DE', 'BTC', 'USD', 'PHAU.MI']
  return (
    <>
      <div className="tiles">
        {select
          .map((k) => map[k])
          .filter(Boolean)
          .map((a) => (
            <button className="tile card" key={a.id} onClick={() => open(a.id)}>
              <div className="cluster">
                <Mark a={a} />
                <div>
                  <b>{name(a)}</b>
                  <small>
                    {a.id} · {date(a.date)}
                  </small>
                </div>
              </div>
              <div className="row">
                <div className="tileprice">
                  {price(a.price)}
                  <small>
                    <Change v={a.r1} />
                  </small>
                </div>
                <Spark values={a.spark.slice(-22)} />
              </div>
            </button>
          ))}
      </div>
      <div className="duo">
        <article className="card primary">
          <div className="row">
            <span className="subhead">Portafoglio virtuale</span>
            <button className="plain" onClick={() => go('portfolio')}>
              {prefs.view === 'demo' ? 'Esempio' : 'Personale'} <ArrowUpRight size={16} />
            </button>
          </div>
          <div className="big">{euro(p.value)}</div>
          <div className="row fwrap">
            <div className="cluster small">
              <Change badge v={change} />
              Nel periodo
            </div>
            <Tabs
              values={Object.fromEntries(
                [
                  ['7', '7G'],
                  ['30', '1M'],
                  ['90', '3M'],
                  ['0', 'Tutto'],
                ].map(([k, v]) => ['v' + k, v]),
              )}
              value={'v' + period}
              on={(v: string) => periodSet(v.slice(1))}
            />
          </div>
          <div className="graphwrap">
            <Graph height={225} values={series} />
          </div>
          <div className="row footinfo">
            <span>Valore in EUR · flussi inclusi</span>
            <span>Rendimento a tempo ponderato</span>
          </div>
        </article>
        <article className="card">
          <div className="row">
            <h2>Allocazione</h2>
            <button className="iconbtn" aria-label="Portafoglio" onClick={() => go('portfolio')}>
              <ArrowUpRight size={19} />
            </button>
          </div>
          <Distribution p={p} map={map} />
        </article>
      </div>
      <div className="duo">
        <article className="card">
          <div className="row fwrap">
            <h2>Dal mercato</h2>
            <button className="plain" onClick={() => go('news')}>
              Tutte le notizie <ArrowRight size={15} />
            </button>
          </div>
          <div className="chips">
            {Object.entries({
              all: 'In primo piano',
              macro: 'Economia',
              company: 'Aziende',
              crypto: 'Cripto',
              insider: 'Insider',
            }).map(([k, l]) => (
              <button key={k} className={filter === k ? 'active' : ''} onClick={() => setFilter(k)}>
                {l}
              </button>
            ))}
          </div>
          <Headlines
            key={filter}
            news={(filter === 'all' ? news : news.filter((v: any) => v.kind === filter)).slice(0, 5)}
            open={open}
          />
        </article>
        <div className="stack">
          <article className="card">
            <div className="row">
              <h2>Indicatori macro</h2>
              <Globe2 size={18} />
            </div>
            {macro.map((m: any) => (
              <div className="macro row" key={m.id}>
                <div>
                  <Source url={m.url}>{m.name}</Source>
                  <small>
                    {m.period || date(m.date, true)}
                    {m.provisional ? ' · provvisorio' : ''}
                  </small>
                </div>
                <b>{m.value}</b>
              </div>
            ))}
          </article>
          <article className="card">
            <div className="row">
              <h2>Osservati</h2>
              <button className="iconbtn" aria-label="Vai agli osservati" onClick={() => go('watch')}>
                <ArrowUpRight size={17} />
              </button>
            </div>
            {!watch.length && (
              <p className="soft">Salva gli strumenti con la stella per seguire prezzi e notizie.</p>
            )}
            {watch.slice(0, 4).map(
              (k) =>
                map[k] && (
                  <div className="macro row" key={k}>
                    <Instrument a={map[k]} open={open} />
                    <Change v={map[k].r1} />
                  </div>
                ),
            )}
            <button className="plain more" onClick={() => go('scanner')}>
              Esplora {assets.length} strumenti <ArrowRight size={15} />
            </button>
          </article>
        </div>
      </div>
    </>
  )
}
export function Scanner({
  data,
  open,
  follow,
  go,
  notify,
  update,
  post,
  watchOnly = false,
  initial = 'stock',
}: any) {
  const [group, setGroup] = useState(watchOnly ? 'all' : initial),
    [q, setQ] = useState(''),
    [sort, order] = useState(watchOnly ? 'r21' : 'score'),
    [asc, dir] = useState(false),
    [region, setRegion] = useState(''),
    [cap, setCap] = useState(''),
    [catalog, setCat] = useState<any[]>([]),
    [loading, load] = useState(false)
  const defaults = { score: '', coverage: '', trend: '', event: '', fresh: false }
  const [filters, adjust] = useState<any>(defaults),
    [editor, toggle] = useState(false),
    [title, nameFilter] = useState('')
  const saved = data.screens || []
  const watch = data.prefs.watch
  const soon = new Set(
    (data.earnings || [])
      .filter(
        (x: any) =>
          x.status !== 'reported' &&
          x.date >= data.serverDate &&
          Date.parse(x.date) - Date.parse(data.serverDate) <= 14 * 86400000,
      )
      .map((x: any) => x.id),
  )
  const applied = Object.values(filters).filter(Boolean).length
  function restore(x: any) {
    setGroup(x.group)
    setRegion(x.region)
    setQ(x.q)
    setCap(x.cap)
    dir(x.asc)
    order(x.sort)
    adjust({ ...defaults, ...x.filters })
    toggle(true)
  }
  async function remember() {
    if (!title.trim()) return
    if (await post('screen-save', { title: title.trim(), q, group, asc, region, cap, sort, filters })) {
      notify('Ricerca salvata')
      nameFilter('')
    }
  }
  const pool = data.assets.filter((a: any) => !watchOnly || a.id in watch)
  const base = pool.filter((a: any) => group === 'all' || a.kind === group)
  const shown = base
    .filter(
      (x: any) =>
        (!filters.fresh || (!x.error && !x.stale)) &&
        (!filters.score || (x.score != null && x.score >= Number(filters.score))) &&
        (!filters.coverage || x.coverage >= Number(filters.coverage)) &&
        (!filters.event || soon.has(x.id)) &&
        (!filters.trend ||
          (filters.trend === 'week'
            ? x.r5 > 0
            : filters.trend === 'month'
              ? x.r21 > 0
              : filters.trend === 'both'
                ? x.r5 > 0 && x.r21 > 0
                : filters.trend === 'fall'
                  ? x.r21 != null && x.r21 < 0
                  : x.score != null && x.previous != null && x.score > x.previous)) &&
        (!region || x.region === region) &&
        (!cap || (x.vol != null && x.vol <= Number(cap))) &&
        [x.id, x.name, x.sector, x.region].join(' ').toLowerCase().includes(q.trim().toLowerCase()),
    )
    .sort((a: any, b: any) =>
      a[sort] == null
        ? b[sort] == null
          ? 0
          : 1
        : b[sort] == null
          ? -1
          : (asc ? 1 : -1) * (sort === 'id' ? a.id.localeCompare(b.id) : a[sort] - b[sort]),
    )
  const buttons: any = { all: 'Tutti', ...cats }
  delete buttons.liquid
  useEffect(() => {
    setCat([])
  }, [q, group])
  async function extra() {
    if (!q.trim()) return notify('Inserisci un nome o un simbolo')
    try {
      load(true)
      let list = await api('/api/catalog/' + encodeURIComponent(q.trim()))
      setCat(list)
      if (!list.length) notify('Nessuna corrispondenza nel catalogo aggiuntivo')
    } catch (e: any) {
      notify(e.message)
    } finally {
      load(false)
    }
  }
  return (
    <>
      <article className="card scan">
        <div className="row fwrap">
          <h2>
            {watchOnly ? 'La tua lista' : 'Universo di ricerca'} <span className="count">{shown.length}</span>
          </h2>
          <button
            className="secondary"
            onClick={() =>
              csv('atlante-scanner.csv', [
                [
                  'id',
                  'name',
                  'kind',
                  'date',
                  'priceEUR',
                  '1d_pct',
                  '5d_pct',
                  '21d_pct',
                  '63d_pct',
                  'volatility_pct',
                  'score',
                  'coverage_pct',
                  'url',
                ],
                ...shown.map((a: any) => [
                  a.id,
                  a.name,
                  a.kind,
                  a.date,
                  a.price,
                  a.r1,
                  a.r5,
                  a.r21,
                  a.r63,
                  a.vol,
                  a.score,
                  a.coverage,
                  a.url,
                ]),
              ])
            }
          >
            <Download size={15} /> Esporta CSV
          </button>
        </div>
        <div className="chips">
          {Object.entries(buttons).map(([k, l]: any) => (
            <button
              key={k}
              className={k === group ? 'active' : ''}
              onClick={() => {
                setGroup(k)
                adjust({
                  ...filters,
                  score: k === 'all' ? '' : filters.score,
                  event: k === 'stock' ? filters.event : '',
                })
                setRegion('')
                setQ('')
                order(k === 'all' ? 'r21' : 'score')
                dir(false)
              }}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="filters">
          <label className="searchinline">
            <Search size={16} />
            <input
              aria-label="Cerca nello scanner"
              placeholder="Nome, simbolo o settore"
              value={q}
              onChange={(ev) => setQ(ev.target.value)}
            />
          </label>
          <select aria-label="Area geografica" value={region} onChange={(ev) => setRegion(ev.target.value)}>
            <option value="">Tutte le aree</option>
            {[...new Set(base.map((a: any) => a.region))].map((r: any) => (
              <option key={r}>{r}</option>
            ))}
          </select>
          <select aria-label="Filtro volatilità" value={cap} onChange={(ev) => setCap(ev.target.value)}>
            <option value="">Volatilità annua</option>
            {[10, 20, 30, 50, 80].map((v) => (
              <option key={v} value={v}>
                Fino al {v}%
              </option>
            ))}
          </select>
          <button className="secondary" aria-expanded={editor} onClick={() => toggle(!editor)}>
            Altri filtri {applied ? '· ' + applied : ''}
          </button>
          {(applied || region || q || cap) && (
            <button
              className="plain"
              onClick={() => {
                adjust(defaults)
                setCap('')
                setRegion('')
                setQ('')
              }}
            >
              Azzera filtri
            </button>
          )}
        </div>
        {editor && (
          <div className="screen-settings">
            <div className="fields">
              {group !== 'all' && (
                <label>
                  Punteggio minimo
                  <select
                    value={filters.score}
                    onChange={(e) => adjust({ ...filters, score: e.target.value })}
                  >
                    <option value="">Qualsiasi</option>
                    {[25, 50, 60, 70, 80, 90].map((t) => (
                      <option key={t} value={t}>
                        {t} su 100
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Copertura minima
                <select
                  value={filters.coverage}
                  onChange={(e) => adjust({ ...filters, coverage: e.target.value })}
                >
                  <option value="">Qualsiasi</option>
                  {[50, 60, 70, 80, 90, 100].map((t) => (
                    <option key={t} value={t}>
                      {t}%
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Andamento
                <select value={filters.trend} onChange={(e) => adjust({ ...filters, trend: e.target.value })}>
                  <option value="">Qualsiasi</option>
                  <option value="week">Positivo su 5 sedute</option>
                  <option value="month">Positivo su 21 sedute</option>
                  <option value="both">Positivo su 5 e 21 sedute</option>
                  <option value="fall">Negativo su 21 sedute</option>
                  <option disabled={!data.prevDate} value="score">
                    Punteggio sopra la rilevazione settimanale
                  </option>
                </select>
              </label>
            </div>
            <div className="cluster fwrap">
              <label className="check">
                <input
                  type="checkbox"
                  checked={filters.fresh}
                  onChange={(e) => adjust({ ...filters, fresh: e.target.checked })}
                />
                Solo dati recenti senza errori
              </label>
              {group === 'stock' && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={filters.event === 'soon'}
                    onChange={(e) => adjust({ ...filters, event: e.target.checked ? 'soon' : '' })}
                  />
                  Trimestrale entro 14 giorni
                </label>
              )}
            </div>
            {!watchOnly && (
              <div className="cluster fwrap">
                <input
                  value={title}
                  aria-label="Nome ricerca"
                  maxLength={70}
                  onChange={(e) => nameFilter(e.target.value)}
                  placeholder="Nome della ricerca"
                />
                <button className="btn" onClick={remember} disabled={!title.trim()}>
                  Salva ricerca
                </button>
              </div>
            )}
          </div>
        )}
        {!watchOnly && !!saved.length && (
          <div className="cluster fwrap spacer">
            <span className="small">Ricerche salvate</span>
            {saved.map((x: any) => (
              <div className="tag" key={x.title}>
                <button onClick={() => restore(x)}>{x.title}</button>
                <button
                  aria-label={'Rimuovi ricerca ' + x.title}
                  onClick={() => post('screen-drop', { title: x.title })}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
        {!watchOnly && q && (
          <button className="plain" onClick={extra}>
            <Plus size={16} />
            {loading ? 'Ricerca…' : 'Cerca anche nel catalogo esteso'}
          </button>
        )}
        {catalog.slice(0, 10).map((a) => (
          <div key={a.id} className="macro row">
            <span>
              {a.id} · {a.name}
            </span>
            <button className="secondary" onClick={() => update('/api/add', { id: a.id })}>
              Importa storico
            </button>
          </div>
        ))}
        <p className="hint">
          Punteggio relativo alla sola classe. La seconda cifra indica la copertura dei fattori. Un trattino
          indica un dato assente o insufficiente. Variazioni in sedute, prezzi in euro.
        </p>
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th></th>
                {Object.entries({
                  id: 'Strumento',
                  price: 'Prezzo',
                  r1: '1G',
                  r5: '5G',
                  r21: '21G',
                  vol: 'Vol. annua',
                  score: 'Score',
                }).map(([k, l]) => (
                  <th key={k}>
                    <button
                      className="th"
                      disabled={group === 'all' && k === 'score'}
                      onClick={() => {
                        dir(k === sort ? !asc : k === 'id')
                        order(k)
                      }}
                    >
                      {l}{' '}
                      {sort === k ? (
                        asc ? (
                          <ArrowUp size={12} />
                        ) : (
                          <ArrowDown size={12} />
                        )
                      ) : (
                        <ArrowUpDown size={11} />
                      )}
                    </button>
                  </th>
                ))}
                <th>{watchOnly ? 'Motivo' : '55 sedute'}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((a: any) => (
                <tr key={a.id}>
                  <td>
                    <button className="iconbtn" aria-label={'Osserva ' + a.id} onClick={() => follow(a)}>
                      <Star
                        size={16}
                        color={watch[a.id] ? '#b57b15' : '#85989f'}
                        fill={watch[a.id] ? '#ffcd71' : 'none'}
                      />
                    </button>
                  </td>
                  <td>
                    <Instrument a={a} open={open} />
                  </td>
                  <td>
                    <b>{price(a.price)}</b>
                    <small>{date(a.date)}</small>
                  </td>
                  {[a.r1, a.r5, a.r21].map((v, i) => (
                    <td key={i}>
                      <Change v={v} />
                    </td>
                  ))}
                  <td>{a.vol == null ? '—' : n(a.vol, 1) + '%'}</td>
                  <td>
                    <span className="score">{n(a.score, 0)}</span>
                    <small>
                      {a.coverage}%
                      {a.previous != null && a.score != null ? ' · Δ ' + n(a.score - a.previous, 1) : ''}
                    </small>
                  </td>
                  <td>
                    {watchOnly ? <span className="reason">{watch[a.id]}</span> : <Spark values={a.spark} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!shown.length && (
          <div className="empty">
            {watchOnly
              ? 'Aggiungi strumenti dallo scanner per monitorarli qui.'
              : 'Nessun risultato. Cambia classe o filtro.'}
            <br />
            {watchOnly && (
              <button className="plain more" onClick={() => go('scanner')}>
                Apri scanner →
              </button>
            )}
          </div>
        )}
      </article>
      <div className="hint">
        Revisione settimanale ·{' '}
        {data.prevDate
          ? 'Variazione score dalla fotografia del ' + date(data.prevDate, true)
          : 'La variazione di punteggio apparirà dopo 7 giorni di rilevazioni.'}{' '}
        Le sedute cripto includono sabato e domenica. Gli ETF obbligazionari, monetari e gli ETC sono quotati
        come strumenti, non come indici spot.
      </div>
    </>
  )
}
export function News({ data, open }: any) {
  const [q, setQ] = useState(''),
    [f, setF] = useState('all')
  const items = data.news.filter(
    (x: any) =>
      (f === 'all' || (f === 'watch' ? x.ids.some((i: string) => data.prefs.watch[i]) : x.kind === f)) &&
      [...x.ids, x.title, x.source].join(' ').toLowerCase().includes(q.toLowerCase()),
  )
  return (
    <article className="card">
      <div className="row fwrap">
        <h2>
          Notizie e comunicati <span className="count">{items.length}</span>
        </h2>
        <label className="searchinline">
          <Search size={16} />
          <input value={q} placeholder="Cerca tra le fonti" onChange={(ev) => setQ(ev.target.value)} />
        </label>
      </div>
      <div className="chips">
        {Object.entries({
          all: 'Tutte',
          watch: 'Osservati',
          macro: 'Macroeconomia',
          insider: 'Insider',
          company: 'Società',
          crypto: 'Cripto',
        }).map(([k, l]) => (
          <button key={k} className={f === k ? 'active' : ''} onClick={() => setF(k)}>
            {l}
          </button>
        ))}
      </div>
      <p className="hint">
        Titoli originali collegati alle fonti. Le associazioni agli strumenti derivano dai feed. Verifica la
        rilevanza prima di trarre conclusioni.
      </p>
      <Headlines key={f + q} news={items} open={open} limit={15} />
    </article>
  )
}
