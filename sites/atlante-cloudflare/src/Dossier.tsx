import {paired} from './sync'
import { Earnings } from './Calendar'
import { useEffect, useState } from 'react'
import { Star, BrainCircuit, Download, ArrowRightLeft, ShieldCheck, RefreshCw } from 'lucide-react'
import {
  api,
  Modal,
  cats,
  Graph,
  Change,
  price,
  date,
  stamp,
  Tabs,
  Mark,
  n,
  Source,
  Headlines,
  csv,
  download,
  pct,
  label,
} from './base'
export default function Dossier({
  id,
  open,
  go,
  close,
  map,
  data,
  follow,
  job,
  compare,
  ids,
  post,
}: any) {
  const [pending,wait]=useState(false),[notice,note]=useState('')
  const [result, set] = useState<any>(),
    [error, fail] = useState(''),
    [page, show] = useState('analysis'),
    [past, select] = useState('auto'),
    [period, range] = useState('q'),
    [span, horizon] = useState('m')
  useEffect(() => {
    let on = true
    api('/api/asset/' + encodeURIComponent(id))
      .then((d) => {
        if (on) set(d)
      })
      .catch((e) => {
        if (on) fail(e.message)
      })
    return () => {
      on = false
    }
  }, [id, job.busy, data.snapshots, data.saved])
  if (!result)
    return (
      <Modal close={close}>
        <h2>{error || 'Apertura dossier…'}</h2>
      </Modal>
    )
  const { asset: a, analysis, past: logs } = result
  const chosen = past === 'auto' ? logs.find((l:any)=>!l.sample) : logs.find((r: any) => r.hash === past)
  const r = chosen?.report || analysis
  const f = a.facts,
    h = a.holdings,
    w = data.prefs.watch[id]
  const days = ({ w: 7, m: 31, q: 92, y: 365, max: 50000 } as any)[period]
  const hist = a.history.filter((v: any) => Date.parse(a.date) - Date.parse(v[0]) <= days * 86400000)
  const exposure =
    a.vol == null
      ? null
      : (a.vol / 100) * Math.sqrt((span === 'w' ? 7 : span === 'm' ? 30 : span === 'q' ? 91 : 365) / 365)
  const metrics: any = {
    pe: 'P/E',
    forwardPe: 'P/E atteso',
    roe: 'ROE',
    margin: 'Margine netto',
    growth: 'Ricavi a/a',
    epsGrowth: 'Utile per azione a/a',
    debtEquity: 'Debito / capitale',
    divYield: 'Dividendo',
    revision: 'Revisioni',
  }
  const tabs: any = {
    analysis: 'Analisi',
    scores: 'Fattori',
    scenarios: 'Scenari',
    events: 'Notizie (' + a.events.length + ')',
    sources: 'Fonti',
  }
  if (data.earnings?.some((x: any) => x.id === id)) tabs.earn = 'Trimestrali'
  if (h) tabs.hold = 'Componenti'
  function check(key: string, valid: boolean) {
    return post('check', { key, valid })
  }
  return (
    <Modal close={close} wide>
      <div className="row fwrap pr">
        <div className="cluster">
          <Mark a={a} />
          <div>
            <h2>
              {id} · {a.name}
            </h2>
            <small>
              {cats[a.kind]} · {a.region} · {a.sector}
            </small>
          </div>
        </div>
        <div className="cluster">
          <button
            className="iconbtn"
            title="Confronta"
            aria-label="Confronta"
            onClick={() => {
              compare([...new Set([id, ...ids])].slice(0, 6))
              go('compare')
            }}
          >
            <ArrowRightLeft size={17} />
          </button>
          <button
            className="iconbtn"
            aria-label="Osserva"
            title={w || 'Aggiungi alla lista'}
            onClick={() => follow(a)}
          >
            <Star size={18} fill={w ? '#f7b347' : 'none'} />
          </button>
        </div>
      </div>
      {w && <p className="note">{w}</p>}
      {(a.stale || a.error) && (
        <p className="notice">Prezzo da verificare · {a.error || 'Serie datata. Analisi AI sospesa.'}</p>
      )}
      <div className="row fwrap spacer">
        <div>
          <div className="big">{price(a.price)}</div>
          <div className="cluster small">
            <Change badge v={a.r1} />
            Seduta del {date(a.date, true)}
          </div>
        </div>
        <Tabs values={{ w: '7G', m: '1M', q: '3M', y: '1A', max: 'Tutto' }} value={period} on={range} />
      </div>
      <Graph values={hist} height={180} />
      <div className="statgrid">
        {[
          ['5 sedute', <Change v={a.r5} />],
          ['21 sedute', <Change v={a.r21} />],
          ['Vol. annua', a.vol == null ? '—' : n(a.vol, 1) + '%'],
          ['Calo massimo', pct(a.dd, 1)],
          ['Punteggio', n(a.score, 1)],
        ].map(([k, v]: any) => (
          <div key={k}>
            <small>{k}</small>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <p className="hint">
        Chiusure in EUR. Variazioni su prezzi {a.adjusted ? 'rettificati' : 'disponibili'}. Volatilità sulle
        ultime 60 osservazioni, perdita dal picco su un anno.
      </p>
      <div className="chips">
        {Object.entries(tabs).map(([k, v]: any) => (
          <button className={page === k ? 'active' : ''} key={k} onClick={() => show(k)}>
            {v}
          </button>
        ))}
      </div>
      {page === 'analysis' && (
        <>
          <div className="row fwrap">
            <h3>Comitato di analisi</h3>
            {paired?<button className="secondary" disabled={pending||a.stale||!!a.error||!!a.manual} onClick={async()=>{
              wait(true)
              try{note((await api('/api/batch-ai',{ids:[id]})).message)}catch(e:any){note(e.message)}finally{wait(false)}
            }}><BrainCircuit size={17}/>{pending?'In attesa…':'Esegui AI sul Mac'}</button>:<button className="secondary" onClick={()=>go('settings')}>
              <BrainCircuit size={17} /> Importa dal Mac
            </button>}
          </div>
          {notice&&<p className="note" role="status">{notice}</p>}
          {a.manual && (
            <p className="notice">
              Analisi AI sospesa per serie integrate manualmente. Puoi rimuovere le importazioni dalle
              impostazioni.
            </p>
          )}
          {job.busy && (
            <p className="notice">
              <RefreshCw size={14} className="spin" />
              {job.label}
            </p>
          )}
          {job.error && <p className="notice">{job.error}</p>}
          {!!logs.length && (
            <select
              className="full"
              aria-label="Storico analisi"
              value={past}
              onChange={(ev) => select(ev.target.value)}
            >
              <option value="auto">{logs.some((l:any)=>!l.sample)?'Ultima analisi salvata':'Regole sui dati correnti'}</option>
              {logs.some((l:any)=>!l.sample)&&<option value="rules">Regole sui dati correnti</option>}
              {logs.map((l: any) => (
                <option value={l.hash} key={l.hash}>
                  {l.sample?'Esempio AI · ':''}{stamp(l.at)} · {l.report.model}
                </option>
              ))}
            </select>
          )}
          <p className="hint">
            {chosen?.sample && <b>Esempio storico · </b>}{r.model} · {stamp(r.generatedAt)} · Confidenza {r.confidence}
            {r.disagreement ? ' · Pareri discordanti' : ''}.{' '}
            {r.mode === 'rules'
              ? 'Regole calcolate sul telefono. Le nuove analisi AI si generano sul Mac.'
              : r.mode === 'mixed'
                ? 'Analisi mista. Solo i ruoli con etichetta AI hanno una risposta valida del modello. Gli altri usano regole locali.'
                : 'Sette ruoli sullo stesso modello, con controlli sulle fonti. I pareri sono correlati.'}
          </p>
          {chosen && JSON.stringify(chosen.report.evidence) !== JSON.stringify(analysis.evidence) && (
            <p className="notice">
              Questa analisi è archiviata. I dati correnti differiscono da quelli acquisiti alla data
              indicata. Puoi scegliere le regole sui dati correnti o ripetere l’analisi sul Mac.
            </p>
          )}
          {r.error && <p className="notice">{r.error}</p>}
          {[r.roles.at(-1), ...r.roles.slice(0, -1)].map((t: any, i: number) => (
            <section className={'role ' + (!i ? 'summary' : '')} key={t.role}>
              <div className="row fwrap">
                <b>{t.role}</b>
                <span
                  className={
                    'tag ' + (t.view === 'avverso' ? 'neg' : t.view === 'favorevole' ? 'pos' : 'muted')
                  }
                >
                  {t.view} · {t.mode === 'rules' ? 'regole' : 'AI'}
                </span>
              </div>
              <p>{t.text}</p>
              <div className="cluster fwrap small">
                {t.refs.map((url: string, j: number) => (
                  <Source key={url + j} url={url}>
                    [{j + 1}] {url.split('/')[2]}
                  </Source>
                ))}
              </div>
              {t.error && <small>{t.error}</small>}
            </section>
          ))}
          <div className="row fwrap spacer">
            <button className="plain" onClick={() => show('sources')}>
              <ShieldCheck size={16} />
              Verifica le fonti
            </button>
            <button
              className="secondary"
              onClick={() => download('analisi-' + id + '.json', JSON.stringify(r, null, 2))}
            >
              <Download size={15} /> Esporta analisi
            </button>
          </div>
        </>
      )}
      {page === 'scores' && (
        <>
          <h3>Copertura dei fattori · {a.coverage}%</h3>
          <p className="hint">
            Pesi riproporzionati sui fattori misurabili nella classe {cats[a.kind]}. Minimo 3 osservazioni per
            percentile, copertura minima {a.kind === 'stock' ? 45 : 60}%. Il segnale AI usa una scala da −1 a
            +1 ed è valido per 7 giorni. Dati mancanti esclusi.
          </p>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Fattore</th>
                  <th>Peso</th>
                  <th>Dato</th>
                  <th>Campione</th>
                  <th>Punti /100</th>
                </tr>
              </thead>
              <tbody>
                {a.factors.map((z: any) => (
                  <tr key={z.key}>
                    <td>{label[z.key]}</td>
                    <td>{z.weight}%</td>
                    <td>{n(z.raw, z.key === 'value' ? 4 : 2)}</td>
                    <td>{z.count}</td>
                    <td>
                      <b>{n(z.value, 1)}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">
            Qualità e crescita sono medie delle metriche disponibili. Valutazione = 1 / P/E positivo. Solidità
            e stabilità invertono il segno di indebitamento e volatilità. La liquidità indica il controvalore
            mediano in EUR, quando disponibile.
          </p>
          {f?.source ? (
            <>
              <h3>
                Fondamentali · <Source url={f.url}>{f.source}</Source>
              </h3>
              <small>{stamp(f.knownAt)}</small>
              <div className="statgrid">
                {Object.entries(metrics).map(([k, v]: any) => (
                  <div key={k}>
                    <small>{v}</small>
                    <b>
                      {f[k] == null
                        ? '—'
                        : n(f[k]) + (['pe', 'forwardPe', 'debtEquity'].includes(k) ? '×' : '%')}
                    </b>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="hint">Nessun bilancio disponibile per questo strumento.</p>
          )}
        </>
      )}
      {page === 'earn' && <Earnings data={data} map={map} ticker={id} open={open} />}
      {page === 'events' && <Headlines open={open} news={a.events} />}
      {page === 'hold' && h && (
        <>
          <h3>Principali partecipazioni · {date(h.date, true)}</h3>
          <p className="hint">
            Elenco parziale · <Source url={h.url}>justETF</Source>
          </p>
          {h.items.map((x: any) => (
            <div className="row macro" key={x.id}>
              <span>
                {x.name}
                <small>{x.isin}</small>
              </span>
              <b>{n(x.weight)}%</b>
            </div>
          ))}
        </>
      )}
      {page === 'scenarios' && (
        <>
          <div className="row fwrap">
            <h3>Sensibilità alla volatilità</h3>
            <Tabs values={{ w: '7G', m: '1M', q: '3M', y: '1A' }} value={span} on={horizon} />
          </div>
          <p>
            Test meccanico a prezzo invariato o con uno scostamento di una deviazione standard. La volatilità
            passata viene scalata per la radice della durata in anni. Eventi estremi e costi possono dare
            esiti molto diversi.
          </p>
          {exposure != null ? (
            <div className="statgrid three">
              {[-1, 0, 1].map((k, i) => (
                <div key={i}>
                  <small>{['Ribasso', 'Invariato', 'Rialzo'][i]}</small>
                  <b>{price(a.price * Math.max(0, 1 + k * exposure))}</b>
                  <small>{pct(100 * Math.max(-1, k * exposure))}</small>
                </div>
              ))}
            </div>
          ) : (
            <p>Storico insufficiente.</p>
          )}
          <p className="hint">Questi scenari non stimano probabilità o prezzi obiettivo.</p>
          <h3>Condizione da riesaminare</h3>
          <p>{w || 'Aggiungi una tesi per tenere traccia di cosa cambierebbe la valutazione.'}</p>
          <button className="secondary" onClick={() => follow(a)}>
            Modifica osservazione
          </button>
        </>
      )}
      {page === 'sources' && (
        <>
          <h3>
            <Source url={a.url}>{a.source}</Source>
          </h3>
          <p>
            Acquisito il {stamp(a.knownAt)} · {a.history.length} osservazioni dal{' '}
            {date(a.history[0]?.[0], true)} · {a.timezone}.{' '}
            {a.nativePrice != null
              ? 'Ultimo prezzo originale ' + n(a.nativePrice, 5) + ' ' + a.currency + '. '
              : ''}
            {a.fxDate ? 'Conversione di riferimento al ' + date(a.fxDate, true) + '. ' : ''}
            {a.manual
              ? 'Serie modificata mediante CSV. Feed acquisito il ' +
                stamp(a.feedAt) +
                '. Righe modificate ' +
                Object.keys(a.importedAt || {}).length +
                '.'
              : ''}
          </p>
          {!!a.gaps?.length && (
            <p className="notice">
              Intervalli senza prezzi consecutivi · {a.gaps.length}. Le variazioni possono coprire più sedute.
            </p>
          )}
          {a.fxCarryDates?.length > 0 && (
            <p className="hint">{a.fxCarryDates.length} date hanno usato un cambio precedente.</p>
          )}
          <button
            className="secondary"
            onClick={() => csv(id + '-eur.csv', [['date', 'close', 'adjusted', 'volume'], ...a.history])}
          >
            <Download size={15} />
            Storico EUR
          </button>
          <h3 className="spacer">Verifica delle citazioni</h3>
          <p className="hint">
            Apri la fonte e valuta se supporta i dati riportati nel dossier. Ogni verifica alimenta il
            registro qualità.
          </p>
          {Object.entries(r.evidence || {}).map(([k, x]: any) => {
            const key = [id, r.inputHash, k].join('|'),
              v = data.audits[key]?.valid
            return (
              <div className="row fwrap macro" key={k}>
                <div>
                  <Source url={x.url}>
                    {k} · {x.source}
                  </Source>
                  <small>
                    {date(x.date, true)} · raccolto il {stamp(x.knownAt)}
                  </small>
                </div>
                <div className="cluster">
                  {[true, false].map((t) => (
                    <button
                      key={String(t)}
                      className={v === t ? 'btn' : 'secondary'}
                      onClick={() => check(key, t)}
                    >
                      {t ? 'Conferma' : 'Errore'}
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
          <p className="hint hash">Impronta dei dati · {r.inputHash}</p>
        </>
      )}
    </Modal>
  )
}
