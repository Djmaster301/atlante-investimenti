import {paired} from './sync'
import {api} from './base'
import { exportOffline } from './offline'
import { useState } from 'react'
import { ArrowRight, CalendarDays, Cpu, Download, Newspaper, ShieldAlert } from 'lucide-react'
import { cats, Change, date, download, Instrument, localDay, n, name, pct, Source, stamp } from './base'
import './briefing.css'

const numeric = Number.isFinite
const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86400000
const points = (v: number) => (v > 0 ? '+' : '') + n(v, 1) + (Math.abs(v) === 1 ? ' punto' : ' punti')
const sourceLine = (a: any) => [a.source, a.url, 'Rilevato ' + stamp(a.knownAt)].filter(Boolean).join(' · ')
const marketIds = ['VWCE.DE', 'AGGH.MI', 'XEON.DE', 'PHAU.MI', 'BTC', 'ETH', 'USD', 'IWDP.MI']

function breadth(rows: any[], field: string) {
  const values = rows.map((a) => a[field]).sort((a, b) => a - b)
  const length = values.length,
    mid = Math.floor(length / 2)
  const up = values.filter((v) => v > 0).length,
    down = values.filter((v) => v < 0).length
  const median = length ? (values[mid] + values[Math.floor((length - 1) / 2)]) / 2 : null
  return { length, median, up, down, flat: length - up - down }
}

export default function Briefing({ data, map, open, go, notify, job }: any) {
  const [weekly, setWeekly] = useState(false)
  const [selected, select] = useState<string[]>([])
  const [expanded, expand] = useState(false)
  const today = data.serverDate || localDay()
  const field = weekly ? 'r5' : 'r1'
  const title = weekly ? 'Revisione settimanale' : 'Sintesi giornaliera'
  const period = weekly ? '5 sedute' : '1 seduta'
  const threshold = Number(data.prefs.threshold) || 3
  const mode = data.prefs.view === 'demo' ? 'Portafoglio di esempio' : 'Portafoglio personale'
  const positions = data.portfolio.positions
  const weights = Object.fromEntries(positions.map((p: any) => [p.id, p.weight]))
  const watch = data.prefs.watch || {}
  const tracked = [...new Set([...Object.keys(weights), ...Object.keys(watch)])].filter((k) => map[k])
  const scope = tracked.length ? 'Strumenti seguiti' : 'Riferimenti di mercato'
  const ids = tracked.length ? tracked : marketIds.filter((k) => map[k])
  const eligible = (a: any) => !a.stale && !a.error && numeric(a[field])
  const market = data.assets.filter(eligible)
  const dates = [...new Set<string>(market.map((a: any) => a.date).filter(Boolean))].sort()
  const range = dates.length > 1 ? date(dates[0]) + ' – ' + date(dates.at(-1), true) : date(dates[0], true)
  const total = breadth(market, field)
  const groups = Object.keys(cats)
    .map((k) => {
      const members = market.filter((a: any) => a.kind === k)
      const top = members.slice().sort((a: any, b: any) => Math.abs(b[field]) - Math.abs(a[field]))[0]
      return { k, top, members, ...breadth(members, field) }
    })
    .filter((g) => g.length)
    .sort((a, b) => Math.abs(b.median) - Math.abs(a.median))

  const earnings = (data.earnings || []).filter((e: any) => map[e.id])
  const upcoming = earnings
    .filter((e: any) => e.status !== 'reported' && days(today, e.date) >= 0 && days(today, e.date) <= 7)
    .sort(
      (a: any, b: any) =>
        Number(tracked.includes(b.id)) - Number(tracked.includes(a.id)) || a.date.localeCompare(b.date),
    )
  const recent = (d: string) => days(d, today) >= 0 && days(d, today) <= (weekly ? 6 : 1)
  const published = earnings.filter(
    (e: any) => e.status === 'reported' && recent(e.date) && tracked.includes(e.id),
  )
  const stories = (data.news || [])
    .filter((item: any) => recent(item.date))
    .map((item: any) => ({ ...item, related: item.ids.filter((k: string) => tracked.includes(k)) }))
    .sort(
      (a: any, b: any) =>
        Number(!!b.related.length) - Number(!!a.related.length) || b.publishedAt.localeCompare(a.publishedAt),
    )
  const news = [
    ...stories.filter((s: any) => s.related.length).slice(0, 3),
    ...stories.filter((s: any) => !s.related.length).slice(0, 2),
  ].slice(0, 4)

  const priorities = ids
    .map((id) => {
      const a = map[id],
        weight = weights[id]
      const observed = Object.hasOwn(watch, id)
      const labels = [numeric(weight) ? 'Peso ' + n(weight, 1) + '%' : '', observed ? 'Osservato' : '']
        .filter(Boolean)
        .join(' · ')
      const event = upcoming.find((e: any) => e.id === id)
      const result = published.find((e: any) => e.id === id)
      const fresh = eligible(a)
      const move = fresh && Math.abs(a[field]) >= threshold
      const risks: string[] = []
      if (weight >= 25) risks.push('Concentrazione ≥ 25%')
      if (fresh && a.distance <= -15) risks.push(pct(a.distance, 1) + ' dal massimo')
      if (fresh && a.vol >= 30) risks.push('Volatilità ' + n(a.vol, 1) + '%')
      const reasons = [
        !fresh ? 'Prezzo da verificare' : '',
        event
          ? 'Trimestrale ' + date(event.date) + (event.status === 'estimated' ? ' stimata' : ' confermata')
          : '',
        result
          ? 'Utili pubblicati' + (numeric(result.surprise) ? ' · scarto ' + pct(result.surprise, 1) : '')
          : '',
        move ? 'Soglia di movimento raggiunta' : '',
        ...risks,
      ].filter(Boolean)
      const delta =
        weekly && fresh && data.prevDate && numeric(a.previous) && numeric(a.score)
          ? a.score - a.previous
          : null
      const priority = !fresh ? 0 : event || result ? 1 : move ? 2 : risks.length ? 3 : 4
      const aiReady =
        fresh &&
        !a.manual &&
        [a.r21, a.r63, a.vol, a.dd].every(numeric) &&
        (a.kind !== 'stock' || (a.factsAt && days(a.factsAt.slice(0, 10), today) <= 14))
      return { id, a, labels, fresh, move, risks, reasons, event, result, delta, priority, aiReady }
    })
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        Math.abs(b.a[field] || 0) - Math.abs(a.a[field] || 0) ||
        a.id.localeCompare(b.id),
    )

  const available = priorities.filter((v) => v.aiReady).map((v) => v.id)
  const active = selected.filter((k) => available.includes(k))
  const saved = priorities
    .filter((v) => v.a.aiAt)
    .sort((a, b) => b.a.aiAt.localeCompare(a.a.aiAt))
    .slice(0, 8)
  const flags = priorities.filter((v) => v.priority !== 4)
  const incomplete = priorities.filter((v) => !v.fresh)
  const swings = priorities.filter((v) => v.move)
  const riskCount = priorities.filter((v) => v.risks.length)
  const maxMove = priorities
    .filter((v) => v.fresh)
    .sort((a, b) => Math.abs(b.a[field]) - Math.abs(a.a[field]))[0]
  const lead = incomplete.length
    ? 'Controlla i prezzi di ' +
      incomplete
        .slice(0, 3)
        .map((v) => v.id)
        .join(', ') +
      (incomplete.length > 3 ? ' e altri ' + (incomplete.length - 3) : '')
    : maxMove
      ? maxMove.id + ' registra il movimento maggiore (' + pct(maxMove.a[field]) + ')'
      : 'Dati insufficienti per il confronto'
  const context = tracked.length ? 'tra posizioni e osservati' : 'tra i riferimenti di mercato'
  const cutoff = 'Variazione assoluta di almeno ' + n(threshold, 1) + '% su ' + period + '.'
  const rules =
    'Prima i prezzi da verificare, poi le trimestrali, le variazioni oltre soglia e i rischi. A parità di priorità conta la variazione assoluta.'
  const riskRules =
    'Soglie indicative di rischio · peso ≥ 25%, volatilità annualizzata ≥ 30% o distanza dal massimo nell’ultimo anno disponibile ≤ −15%.'
  const calendar =
    'Trimestrali da oggi ai prossimi sette giorni. Le date stimate possono cambiare. Copertura parziale.'
  const snapshot = !weekly
    ? ''
    : data.prevDate
      ? 'Le variazioni del punteggio sono in punti rispetto al ' +
        date(data.prevDate, true) +
        '. Il punteggio può includere analisi AI già salvate.'
      : 'Manca ancora un’istantanea di almeno sette giorni fa per confrontare i punteggi.'

  function exportReport() {
    const lines = [
      'ATLANTE · ' + title.toUpperCase(),
      'Generato il ' + stamp(new Date().toISOString()),
      mode + ' · ' + scope + ' · rendimenti in euro su ' + period,
      'Chiusure disponibili · ' + range,
      'Sintesi a regole. Nessuna previsione di rendimento.',
      '',
      lead + ' · ' + scope + '.',
      cutoff,
      rules,
      riskRules,
      snapshot,
      '',
      scope.toUpperCase(),
    ]
    for (const v of priorities) {
      lines.push(
        '',
        v.id + ' · ' + name(v.a) + (v.labels ? ' · ' + v.labels : ''),
        date(v.a.date, true) +
          ' · ' +
          (v.fresh ? '1 seduta ' + pct(v.a.r1) + ' · 5 sedute ' + pct(v.a.r5) : 'Variazione esclusa'),
        v.reasons.join(' · ') || 'Nessuna soglia raggiunta',
        sourceLine(v.a),
      )
      if (numeric(v.delta)) lines.push('Variazione del punteggio ' + points(v.delta))
      for (const row of [v.result, v.event]) if (row) lines.push(sourceLine(row))
    }
    lines.push(
      '',
      'MERCATO · ' + total.length + ' SU ' + data.assets.length + ' STRUMENTI',
      'Variazione mediana per classe. Ogni strumento conta una volta. Chiusure e calendari possono differire.',
    )
    for (const g of groups)
      lines.push(
        cats[g.k] +
          ' · ' +
          pct(g.median) +
          ' · ' +
          g.up +
          ' in rialzo, ' +
          g.down +
          ' in ribasso, ' +
          g.flat +
          ' invariati',
        'Movimento più ampio · ' + g.top.id + ' ' + pct(g.top[field]) + ' · ' + sourceLine(g.top),
      )
    lines.push('', 'CALENDARIO', calendar)
    if (!upcoming.length) lines.push('Nessuna data disponibile.')
    for (const e of upcoming)
      lines.push(
        e.date +
          ' · ' +
          e.id +
          ' · ' +
          (e.status === 'estimated' ? 'Stimata' : 'Confermata') +
          ' · ' +
          sourceLine(e),
      )
    lines.push('', 'NOTIZIE · ' + (weekly ? 'ULTIMI SETTE GIORNI' : 'OGGI E IERI'))
    if (!news.length) lines.push('Nessun titolo recente disponibile.')
    for (const s of news) lines.push(s.date + ' · ' + s.title, sourceLine(s))
    lines.push('', 'FONTI DEL CAMPIONE DI MERCATO')
    for (const a of market) lines.push([a.id, a.date, pct(a[field]), sourceLine(a)].join(' · '))
    download('atlante-' + (weekly ? 'settimana' : 'giorno') + '-' + today + '.txt', lines.join('\n'))
    notify('Esportazione avviata con le fonti e i pesi delle posizioni')
  }

  return (
    <div className="brief stack">
      <article className="card">
        <div className="row fwrap">
          <div className="tabs" aria-label="Periodo del riepilogo">
            {['Oggi', 'Settimana'].map((title, i) => (
              <button
                key={title}
                aria-pressed={weekly === !!i}
                className={weekly === !!i ? 'on' : ''}
                onClick={() => setWeekly(!!i)}
              >
                {title}
              </button>
            ))}
          </div>
          <div className="cluster fwrap">
            <button
              className="secondary"
              title="Include i pesi delle posizioni e le fonti"
              onClick={exportReport}
            >
              <Download size={15} /> Esporta TXT
            </button>
            <button
              className="btn"
              title="Riepilogo privato con pesi e fonti per telefono o stampa"
              onClick={() => {
                exportOffline({
                  title,
                  mode,
                  weekly,
                  range,
                  period,
                  lead,
                  context,
                  priorities,
                  groups,
                  upcoming,
                  news,
                  field,
                  today,
                  macro: data.macro,
                  riskRules,
                  threshold,
                })
                notify('Rapporto HTML privato con pesi delle posizioni e fonti')
              }}
            >
              <Download size={15} />
              HTML offline
            </button>
          </div>
        </div>
        <p className="brief-overline">
          {title} · A regole · {mode}
        </p>
        <h2 className="brief-lead">{lead}</h2>
        <p className="small">
          {maxMove && !incomplete.length ? 'Confronto ' + context + ' su ' + period + ' in euro. ' : ''}
          Chiusure disponibili · {range}
        </p>
        <div className="brief-kpis">
          <div>
            <small>Oltre soglia</small>
            <b>
              {swings.length} su {priorities.length - incomplete.length}
            </b>
          </div>
          <div>
            <small>Rischi da rivedere</small>
            <b>
              {riskCount.length} {riskCount.length === 1 ? 'strumento' : 'strumenti'}
            </b>
          </div>
          <div>
            <small>In rialzo nel mercato</small>
            <b>
              {total.up} su {total.length}
            </b>
          </div>
          <div>
            <small>Trimestrali in arrivo</small>
            <b>
              {upcoming.length} {upcoming.length === 1 ? 'data' : 'date'}
            </b>
          </div>
        </div>
      </article>
      <div className="duo">
        <article className="card brief-focus">
          <div className="row fwrap">
            <h2>
              Priorità <span className="count">{flags.length}</span>
            </h2>
            <button className="plain" onClick={() => go(tracked.length ? 'watch' : 'scanner')}>
              {tracked.length ? 'Osservati' : 'Scegli strumenti'} <ArrowRight size={14} />
            </button>
          </div>
          <p className="hint">
            {tracked.length
              ? scope + ' · ' + cutoff
              : 'Nessuna posizione o strumento osservato. Usiamo riferimenti di mercato.'}
          </p>
          <div className="brief-labels">
            <span>AI</span>
            <span>Strumento e controlli</span>
            <span>{period}</span>
          </div>
          {priorities.slice(0, expanded ? priorities.length : 8).map((v) => (
            <div key={v.id} className="brief-item">
              <input
                type="checkbox"
                aria-label={'Analisi AI di ' + v.id}
                checked={active.includes(v.id)}
                disabled={!v.aiReady || (!active.includes(v.id) && active.length >= 8) || job.busy}
                onChange={(ev) =>
                  select(ev.target.checked ? [...active, v.id] : active.filter((k) => k !== v.id))
                }
              />
              <Instrument a={v.a} open={open} />
              <div className="brief-change">
                <Change v={v.fresh ? v.a[field] : null} />
                <small>{date(v.a.date)}</small>
              </div>
              <div className="brief-extra">
                {v.labels && <span>{v.labels} · </span>}
                {v.reasons.join(' · ') || 'Nessuna soglia raggiunta'}
                {numeric(v.delta) && <span> · Δ punteggio {points(v.delta)}</span>}
                {!v.aiReady && <span> · AI non disponibile</span>}
              </div>
            </div>
          ))}
          {!priorities.length && <p className="empty">Ancora nessuno strumento da esaminare.</p>}
          {priorities.length > 8 && (
            <button className="plain more" onClick={() => expand(!expanded)}>
              {expanded ? 'Mostra meno' : 'Mostra tutti (' + priorities.length + ')'}
            </button>
          )}
          <div className="brief-ai">
            <div className="row fwrap">
              <b>
                <Cpu size={15} /> Analisi sul Mac
              </b>
              <button
                className="plain"
                disabled={job.busy || !available.length}
                onClick={() => {
                  select(active.length ? [] : available.slice(0, 8))
                  if (!active.length) expand(true)
                }}
              >
                {active.length ? 'Deseleziona' : 'Seleziona fino a 8'}
              </button>
            </div>
            <p>
              {paired?'Invia gli strumenti selezionati al Mac. Le analisi completate appariranno nelle relative schede.':'Salva l’elenco, poi seleziona gli stessi strumenti nel riepilogo sul Mac. Per leggere le analisi sul telefono, collega il Mac nelle impostazioni.'}
            </p>
            <button
              disabled={job.busy || !active.length}
              className="btn"
              onClick={() => paired?api('/api/batch-ai',{ids:active}).then((r)=>notify(r.message)).catch((e)=>notify(e.message)):download('da-analizzare-'+localDay()+'.txt',active.join('\n'))}
            >
              {paired?'Analizza sul Mac':'Salva elenco'} ({active.length}/8)
            </button>
            {!!saved.length && (
              <details>
                <summary>Ultime analisi salvate</summary>
                <p>
                  Il segnale locale varia da −1 a +1. I rapporti con dati scaduti o senza un esito valido
                  restano consultabili.
                </p>
                {saved.map(({ id, a }) => (
                  <button key={id} className="row brief-saved" onClick={() => open(id)}>
                    <span>
                      <b>{id}</b> · {date(a.aiAt, true)}
                    </span>
                    <span>
                      {numeric(a.aiSignal) && !a.stale
                        ? 'Segnale ' + (a.aiSignal > 0 ? '+' : '') + n(a.aiSignal)
                        : 'Segnale assente'}{' '}
                      ↗
                    </span>
                  </button>
                ))}
              </details>
            )}
          </div>
          <details>
            <summary>Come sono ordinate le priorità</summary>
            <p>
              {rules} {cutoff} {riskRules} {snapshot}
            </p>
            <p>
              Le sedute sono le ultime osservazioni di ciascuna serie. I calendari possono differire. Il
              modello richiede prezzi pubblici, dati recenti e serie sufficienti.
            </p>
          </details>
        </article>
        <div className="stack">
          <article className="card">
            <div className="row">
              <h2>Dal mercato</h2>
              <button className="plain" onClick={() => go('scanner')}>
                Scanner <ArrowRight size={14} />
              </button>
            </div>
            <p className="hint">
              Mediana su {period}. Sotto ogni classe, lo strumento con la variazione più ampia.
            </p>
            {groups.map((g) => (
              <div className="brief-class" key={g.k}>
                <div className="row">
                  <b>
                    {cats[g.k]} <span className="muted">· {g.length}</span>
                  </b>
                  <Change v={g.median} />
                </div>
                <div
                  className="brief-strip"
                  role="img"
                  aria-label={g.up + ' in rialzo, ' + g.flat + ' invariati, ' + g.down + ' in ribasso'}
                >
                  <i style={{ flex: g.up }} />
                  <i style={{ flex: g.flat }} />
                  <i style={{ flex: g.down }} />
                </div>
                <div className="row">
                  <button onClick={() => open(g.top.id)}>
                    {g.top.id} · {pct(g.top[field])}
                  </button>
                  <small>
                    {g.up} ↑ {g.down} ↓
                  </small>
                </div>
              </div>
            ))}
            {!groups.length && <p className="empty">Nessun dato recente disponibile.</p>}
            <p className="hint">
              Ogni strumento conta una volta. Esclusi {data.assets.length - total.length} strumenti senza dati
              utilizzabili.
            </p>
          </article>
          {!!incomplete.length && (
            <article className="card">
              <h2>
                <ShieldAlert size={18} /> Dati da verificare
              </h2>
              <p className="hint">
                {incomplete.map((v) => v.id).join(', ')} · Le variazioni sono escluse dal confronto.
              </p>
              <button className="plain more" onClick={() => go('settings')}>
                Controlla le fonti <ArrowRight size={14} />
              </button>
            </article>
          )}
        </div>
      </div>
      <div className="brief-pair">
        <article className="card">
          <div className="row fwrap">
            <h2>
              <CalendarDays size={17} /> Prossimi risultati
            </h2>
            <button className="plain" onClick={() => go('calendar')}>
              Calendario <ArrowRight size={14} />
            </button>
          </div>
          <p className="hint">{calendar} Prima gli strumenti seguiti.</p>
          {upcoming.slice(0, 5).map((e: any) => (
            <div className="macro row" key={e.id + e.date}>
              <Instrument a={map[e.id]} open={open} />
              <div className="brief-date">
                <Source url={e.url}>{date(e.date)}</Source>
                <small>{e.status === 'estimated' ? 'Stimata' : 'Confermata'}</small>
              </div>
            </div>
          ))}
          {!upcoming.length && <p className="empty">Nessuna data disponibile per la settimana.</p>}
        </article>
        <article className="card">
          <div className="row fwrap">
            <h2>
              <Newspaper size={17} /> Notizie recenti
            </h2>
            <button className="plain" onClick={() => go('news')}>
              Tutte <ArrowRight size={14} />
            </button>
          </div>
          <p className="hint">
            {weekly ? 'Ultimi sette giorni' : 'Oggi e ieri'} · Prima gli strumenti seguiti.
          </p>
          {news.map((item: any) => (
            <div className="headline" key={item.id}>
              <div className="meta">
                <span>{date(item.date)}</span>
                <span>{item.source}</span>
                {item.related.slice(0, 2).map((id: string) => (
                  <button className="tag" key={id} onClick={() => open(id)}>
                    {id}
                  </button>
                ))}
              </div>
              <Source url={item.url}>{item.title}</Source>
            </div>
          ))}
          {!news.length && <p className="empty">Nessuna notizia disponibile nel periodo.</p>}
        </article>
      </div>
    </div>
  )
}
