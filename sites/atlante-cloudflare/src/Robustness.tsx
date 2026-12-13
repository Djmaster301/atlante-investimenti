import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Download, Play, SlidersHorizontal } from 'lucide-react'
import { cats, csv, date, download, euro, localDay, n, pct } from './base'
import './robustness.css'

const defaults = {
  strategy: 'momentum',
  kind: 'stock',
  frequency: 'monthly',
  months: 3,
  windows: 4,
  asOf: '',
  capital: 10000,
  count: 5,
  cryptoCap: 5,
  seed: 42,
  tax: 0,
  fixed: 1,
  bps: 5,
  stressFixed: 2,
  stressBps: 20,
}
const labels = { complete: 'Completa', short: 'Parziale', missing: 'Dati insufficienti' }
const scenario = (key: string) => (key === 'base' ? 'Base' : 'Stress')
const points = (v: number) => (v == null ? '—' : (v > 0 ? '+' : '') + n(v))
const span = (a: string, b: string) => date(a, true) + ' – ' + date(b, true)

function exportRows(report: any) {
  const c = report.config
  const rows = report.windows.flatMap((w: any) =>
    (w.runs.length ? w.runs : [null]).map((x: any) => [
      report.hash,
      c.strategy,
      c.kind,
      c.frequency,
      c.months,
      c.capital,
      c.count,
      c.cryptoCap,
      c.seed,
      c.tax,
      JSON.stringify(report.benchmark),
      w.start,
      w.end,
      w.actualStart,
      w.actualEnd,
      w.sessions,
      w.coverage,
      w.status,
      w.reason,
      x?.scenario,
      x?.fixed,
      x?.bps,
      x?.rule,
      x?.passive,
      x?.excess,
      x?.medianRandom,
      x?.dd,
      x?.passiveDD,
      x?.costs,
      x?.passiveCosts,
      x?.tax,
      x?.passiveTax,
      x?.trades,
      x?.passiveTrades,
      x?.deferred,
      x?.rejected,
      x?.frozen,
      x?.hash,
    ]),
  )
  csv('atlante-robustezza.csv', [
    [
      'impronta',
      'regola',
      'classe',
      'cadenza',
      'mesi',
      'capitale_eur',
      'titoli',
      'cripto_pct',
      'seme',
      'aliquota_pct',
      'riferimento',
      'inizio',
      'fine',
      'primo_dato',
      'ultimo_dato',
      'sedute',
      'copertura_pct',
      'stato',
      'motivo',
      'scenario',
      'fisso_eur',
      'attrito_pb',
      'regola_pct',
      'passivo_pct',
      'scarto_pp',
      'mediana_casuale_pct',
      'calo_regola_pct',
      'calo_passivo_pct',
      'costi_regola_eur',
      'costi_passivo_eur',
      'imposta_regola_eur',
      'imposta_passivo_eur',
      'operazioni_regola',
      'operazioni_passivo',
      'sedute_rinvio',
      'ordini_scartati',
      'ordini_rinviati',
      'impronta_simulazione',
    ],
    ...rows,
  ])
}

function WindowResult({ w, scale }: any) {
  return (
    <section className="rb-window">
      <div className="lab-row">
        <b>{span(w.start, w.end)}</b>
        <span className={'rb-status ' + w.status}>{labels[w.status]}</span>
      </div>
      {w.actualStart && (
        <small>
          {span(w.actualStart, w.actualEnd)} · {w.sessions} sedute · {n(w.coverage, 1)}% del calendario
        </small>
      )}
      {w.reason && <small className="rb-reason">{w.reason}</small>}
      {w.runs.length > 0 && (
        <>
          <div className="rb-line rb-heading">
            <span>Costi</span>
            <span>Regola</span>
            <span>Passivo</span>
            <span>Scarto</span>
            <span>Scarto in punti percentuali</span>
          </div>
          {w.runs.map((r: any) => {
            const width = (Math.abs(r.excess) / scale) * 50
            const color = r.excess < 0 ? '#a84a29' : '#096b59'
            return (
              <div className="rb-line" key={r.scenario} aria-label={scenario(r.scenario)}>
                <b>{scenario(r.scenario)}</b>
                <span>{pct(r.rule)}</span>
                <span>{pct(r.passive)}</span>
                <b style={{ color }}>{points(r.excess)}</b>
                <div className="rb-track" aria-hidden="true">
                  <div
                    style={{
                      width: width + '%',
                      left: (r.excess < 0 ? 50 - width : 50) + '%',
                      backgroundColor: color,
                    }}
                  />
                </div>
              </div>
            )
          })}
          <details>
            <summary>Rischio, costi e controlli</summary>
            {w.runs.map((r: any) => (
              <p key={r.scenario}>
                <b>{scenario(r.scenario)}</b> · Calo massimo {pct(r.dd)} contro {pct(r.passiveDD)} del
                passivo. Costi {euro(r.costs)} contro {euro(r.passiveCosts)} e imposte {euro(r.tax)} contro{' '}
                {euro(r.passiveTax)}. Operazioni {r.trades} contro {r.passiveTrades}. Mediana casuale{' '}
                {pct(r.medianRandom)}. Revisioni rinviate per copertura insufficiente in {r.deferred} sedute.
                {r.rejected + r.frozen > 0 && (
                  <>
                    {' '}
                    La regola ha scartato {r.rejected} ordini e rinviato {r.frozen} esecuzioni.
                  </>
                )}
              </p>
            ))}
          </details>
        </>
      )}
    </section>
  )
}

function Results({ report }: any) {
  const c = report.config
  const count = report.summary[0].count
  const scale = Math.max(
    0.001,
    ...report.windows.flatMap((w: any) => w.runs.map((r: any) => Math.abs(r.excess))),
  )
  return (
    <>
      {count < c.windows && (
        <div className="lab-warning">
          <b>
            {count} su {c.windows} finestre complete.
          </b>{' '}
          La sintesi usa solo queste finestre. I periodi parziali e mancanti restano visibili nel dettaglio e
          nelle esportazioni.
          {count < 2 && ' Servono almeno due finestre complete per confrontare periodi diversi.'}
        </div>
      )}
      <article className="lab-block">
        <div className="lab-row">
          <h3>
            {c.strategy === 'allocation'
              ? 'Allocazione mensile'
              : 'Momentum ' + (c.frequency === 'weekly' ? 'settimanale' : 'mensile') + ' · ' + cats[c.kind]}
          </h3>
          <span className="lab-badge">
            {c.windows} finestre da {c.months} mesi
          </span>
        </div>
        <small>
          {euro(c.capital, 0)} iniziali ·{' '}
          {c.strategy === 'allocation'
            ? 'cripto ' + n(c.cryptoCap, 1) + '%'
            : c.count + (c.count === 1 ? ' strumento' : ' strumenti max')}{' '}
          · Imposta {n(c.tax, 1)}% · Seme {c.seed}
        </small>
        <div className="rb-pair">
          {report.summary.map((s: any) => {
            const base = s.scenario === 'base'
            return (
              <div key={s.scenario}>
                <b>
                  {scenario(s.scenario)} · {euro(base ? c.fixed : c.stressFixed)} +{' '}
                  {n(base ? c.bps : c.stressBps, 1)} pb
                </b>
                <strong>{count ? s.wins + ' su ' + count : '—'}</strong>
                <small>Finestre sopra il passivo</small>
                {count > 0 && (
                  <p>
                    Scarto medio <b>{points(s.mean)}</b> e mediano <b>{points(s.median)}</b> punti. Rendimento
                    positivo in {s.positive} su {count}. Sopra la mediana casuale in {s.beatRandom} su {count}
                    .
                  </p>
                )}
              </div>
            )
          })}
        </div>
        <p>
          Ogni finestra riparte dalla stessa cifra. I risultati sono cumulati per singolo periodo, al netto
          dei costi. Lo scarto misura la differenza in punti percentuali tra regola e passivo. Può essere
          positivo anche quando entrambi perdono.
        </p>
        <small>
          Passivo ·{' '}
          {Object.entries(report.benchmark)
            .map(([k, w]) => k + ' ' + n(Number(w) * 100, 1) + '%')
            .join(' · ')}
        </small>
        <small>
          Calendario {report.calendar} ·{' '}
          {report.availableFrom
            ? span(report.availableFrom, report.availableTo)
            : 'Nessuna seduta disponibile'}{' '}
          · Fine richiesta {date(report.asOf, true)}
        </small>
      </article>
      <article className="lab-block">
        <div className="lab-row">
          <h3>Tutti i periodi</h3>
          <div className="lab-tools">
            <button type="button" className="lab-btn" onClick={() => exportRows(report)}>
              <Download size={14} /> CSV
            </button>
            <button
              type="button"
              className="lab-btn"
              onClick={() => download('atlante-robustezza.json', JSON.stringify(report, null, 2))}
            >
              <Download size={14} /> JSON
            </button>
          </div>
        </div>
        {report.windows.map((w: any) => (
          <WindowResult w={w} scale={scale} key={w.start} />
        ))}
      </article>
      <details className="lab-block">
        <summary>Metodo, copertura e limiti</summary>
        <p>
          La data finale fissa tutti gli intervalli di calendario. Le finestre hanno rendimenti disgiunti,
          mentre le 64 sedute necessarie per calcolare il momentum possono precederle. Gli stessi prezzi
          alimentano entrambi gli scenari. Ogni acquisto e vendita paga la commissione fissa e i punti base
          sul controvalore. L’eventuale imposta ipotetica colpisce i singoli utili realizzati.
        </p>
        <p>
          La copertura confronta le sedute utilizzabili con i giorni feriali, oppure tutti i giorni per le
          cripto. Sotto l’80%, con un ritardo ai margini o una pausa superiore a sette giorni, la finestra è
          parziale. Lo stesso vale se manca una data idonea per decidere prima dell’ultima chiusura. Senza due
          osservazioni utilizzabili la finestra rimane vuota.
        </p>
        <p>
          Il confronto usa il catalogo odierno e {report.replicas} portafogli casuali per caso. Il passivo è
          un riferimento indicativo e può avere un rischio diverso. Selezione dei titoli sopravvissuti,
          chiusure asincrone e revisioni dei dati possono distorcere il risultato. Ripetere la prova variando
          i parametri aumenta il rischio di scegliere una regola fortunata. La prova storica esclude l’AI.
        </p>
        <small>
          {report.version} · {report.engineVersion} · SHA-256 <code>{report.hash}</code>
        </small>
      </details>
    </>
  )
}

export default function Robustness({ api }: any) {
  const [cfg, setCfg] = useState(defaults)
  const [report, setReport] = useState<any>()
  const [applied, save] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const [more, expand] = useState(false)
  const initial = useRef(false)
  const allocation = cfg.strategy === 'allocation'
  function set(key: string, value: any) {
    setCfg((old) => ({ ...old, [key]: value }))
    fail('')
  }
  async function submit() {
    setBusy(true)
    fail('')
    try {
      const result = await api('/api/robustness', cfg)
      setReport(result)
      save(JSON.stringify(cfg))
    } catch (e: any) {
      fail(e.message || 'Confronto non riuscito')
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (!initial.current) {
      initial.current = true
      submit()
    }
  }, [])
  function field(key: string, label: string, min: number, max: number, step: string = 'any') {
    return (
      <label>
        {label}
        <input
          type="number"
          value={cfg[key]}
          required
          min={min}
          max={max}
          step={step}
          onChange={(e) => set(key, e.target.value === '' ? '' : Number(e.target.value))}
        />
      </label>
    )
  }
  return (
    <>
      <form
        className="lab-block"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <h3>La regola regge in periodi diversi?</h3>
        <p>
          Confronta la stessa strategia in finestre separate e con due livelli di costo. Lascia vuota la data
          finale per usare l’ultima chiusura del riferimento.
        </p>
        <div className="lab-fields">
          <label>
            Regola
            <select value={cfg.strategy} onChange={(e) => set('strategy', e.target.value)}>
              <option value="momentum">Momentum</option>
              <option value="allocation">Allocazione</option>
            </select>
          </label>
          {!allocation && (
            <>
              <label>
                Universo
                <select value={cfg.kind} onChange={(e) => set('kind', e.target.value)}>
                  {Object.keys(cats)
                    .filter((k) => k !== 'liquid')
                    .map((k) => (
                      <option key={k} value={k}>
                        {cats[k]}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Revisione
                <select value={cfg.frequency} onChange={(e) => set('frequency', e.target.value)}>
                  <option value="monthly">Mensile</option>
                  <option value="weekly">Settimanale</option>
                </select>
              </label>
            </>
          )}
          <label>
            Durata
            <select value={cfg.months} onChange={(e) => set('months', Number(e.target.value))}>
              {[3, 6, 12].map((m) => (
                <option key={m} value={m}>
                  {m} mesi
                </option>
              ))}
            </select>
          </label>
          <label>
            Finestre
            <select value={cfg.windows} onChange={(e) => set('windows', Number(e.target.value))}>
              {[2, 3, 4, 5, 6].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label>
            Fino al giorno
            <input
              type="date"
              min="1990-01-01"
              max={localDay()}
              value={cfg.asOf}
              onChange={(e) => set('asOf', e.target.value)}
            />
          </label>
        </div>
        {more && (
          <>
            <div className="lab-fields">
              {field('capital', 'Capitale (€)', 100, 100000000)}
              {allocation
                ? field('cryptoCap', 'Peso cripto (%)', 0, 20)
                : field('count', 'N. strumenti', 1, 25, '1')}
              {field('seed', 'Seme casuale', 0, 99999999, '1')}
              {field('tax', 'Imposta ipotetica (%)', 0, 100)}
            </div>
            <div className="lab-fields">
              {field('fixed', 'Base · fisso (€)', 0, 100)}
              {field('bps', 'Base · punti base', 0, 500)}
              {field('stressFixed', 'Stress · fisso (€)', 0, 100)}
              {field('stressBps', 'Stress · punti base', 0, 500)}
            </div>
            <small>
              Lo scenario di stress deve aumentare almeno un costo mantenendo l’altro uguale o superiore. Un
              punto base equivale a 0,01%.
            </small>
          </>
        )}
        <div className="lab-row lab-actions">
          <button type="button" className="lab-link" aria-expanded={more} onClick={() => expand(!more)}>
            <SlidersHorizontal size={15} />
            Costi e parametri
            <ChevronDown size={14} />
          </button>
          <button className="lab-btn lab-primary" disabled={busy} type="submit">
            <Play size={15} />
            {busy ? 'Calcolo in corso…' : 'Confronta finestre'}
          </button>
        </div>
      </form>
      {error && (
        <div className="lab-warning" role="alert">
          {error}
        </div>
      )}
      {report && !busy && applied !== JSON.stringify(cfg) && (
        <div className="lab-hint" role="status">
          I risultati mostrati usano i parametri precedenti. Ripeti il confronto per aggiornarli.
        </div>
      )}
      {report && <Results report={report} />}
    </>
  )
}
