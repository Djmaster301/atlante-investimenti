import Benchmark from './Benchmark'
import PortfolioRisk from './PortfolioRisk'
import { useState } from 'react'
import { Download, Upload, Plus, Calculator, Undo2 } from 'lucide-react'
import {
  Instrument,
  Change,
  price,
  date,
  Tabs,
  n,
  euro,
  Graph,
  Distribution,
  readCSV,
  localDay,
  csv,
  pct,
} from './base'
const types: any = {
  deposit: 'Versamento',
  withdraw: 'Prelievo',
  buy: 'Acquisto',
  sell: 'Vendita',
  income: 'Dividendo o interesse',
  fee: 'Spesa o imposta',
}
const fields = ['date', 'type', 'id', 'qty', 'price', 'fee', 'amount']
function Movements({ data, map, post, notify }: any) {
  const p = data.portfolio,
    example = data.prefs.view === 'demo'
  const [r, edit] = useState<any>({
      date: localDay(),
      type: 'deposit',
      id: 'VWCE.DE',
      qty: '',
      price: '',
      amount: '',
      fee: '0',
    }),
    [rows, load] = useState<any[]>([]),
    [busy, wait] = useState(false),
    [ref, confirm] = useState(0)
  const isTrade = ['buy', 'sell'].includes(r.type)
  function update(k: string, v: string) {
    edit({ ...r, [k]: v, ...(k === 'id' ? { price: '' } : {}) })
  }
  async function send(entries: any[]) {
    if (!entries.length || busy) return
    wait(true)
    if (await post('movements', { entries })) {
      notify('Registrati ' + entries.length + ' movimenti personali')
      load([])
      edit({ ...r, qty: '', amount: '', fee: '0' })
    }
    wait(false)
  }
  async function file(e: any) {
    const f = e.target.files[0]
    if (!f) return
    e.target.value = ''
    try {
      const parsed = readCSV(await f.text())
      if (!parsed.length || !parsed.every((x) => x.type && x.date)) throw Error('Richiesti campi date e type')
      load(parsed)
    } catch (e: any) {
      notify(e.message)
    }
  }
  function inp(key: string, label: string, min = 0) {
    return (
      <label>
        {label}
        <input
          type="number"
          step="any"
          min={min}
          required
          value={r[key]}
          onChange={(e) => update(key, e.target.value)}
        />
      </label>
    )
  }
  return (
    <>
      <article className="card">
        <h2>Nuovo movimento personale</h2>
        <p className="hint">
          Inserisci prima il versamento. Prezzi e commissioni in euro. Le righe con la stessa data seguono
          l’ordine di inserimento.{example ? ' Il salvataggio apre il tuo registro separato.' : ''}
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            send([isTrade ? { ...r, amount: '' } : { date: r.date, type: r.type, amount: r.amount }])
          }}
        >
          <div className="fields">
            <label>
              Movimento
              <select value={r.type} onChange={(e) => update('type', e.target.value)}>
                {Object.entries(types).map(([k, v]: any) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Data
              <input
                required
                type="date"
                min="1990-01-01"
                max={localDay()}
                value={r.date}
                onChange={(e) => update('date', e.target.value)}
              />
            </label>
            {isTrade ? (
              <>
                <label>
                  Strumento
                  <select value={r.id} onChange={(e) => update('id', e.target.value)}>
                    {[...data.assets]
                      .sort((a, b) => a.id.localeCompare(b.id))
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.id} · {a.name}
                        </option>
                      ))}
                  </select>
                </label>
                {inp('qty', 'Quantità', 1e-10)}
                {inp('price', 'Prezzo unitario (€)', 1e-10)}
                {inp('fee', 'Costi (€)')}
              </>
            ) : (
              inp('amount', 'Importo (€)', 0.01)
            )}
          </div>
          {isTrade && (
            <div className="row fwrap">
              <button
                type="button"
                className="plain"
                onClick={() => update('price', String(map[r.id].price))}
              >
                Usa chiusura del {date(map[r.id].date)} · {price(map[r.id].price)}
              </button>
              <b>Variazione saldo {euro((r.type === 'buy' ? -1 : 1) * r.qty * r.price - r.fee)}</b>
            </div>
          )}
          <div className="row spacer fwrap">
            <button className="btn" disabled={busy}>
              <Plus size={16} />
              Registra
            </button>
            <div className="cluster fwrap">
              <button
                type="button"
                className="plain"
                onClick={() =>
                  csv('esempio-movimenti.csv', [
                    fields,
                    [localDay(), 'deposit', '', '', '', '', 1000],
                    [localDay(), 'buy', 'VWCE.DE', 1, map['VWCE.DE'].price, 1, ''],
                  ])
                }
              >
                <Download size={15} />
                Modello CSV
              </button>
              <label className="secondary file">
                <Upload size={15} />
                Importa CSV
                <input type="file" accept=".csv,text/csv" onChange={file} />
              </label>
            </div>
          </div>
        </form>
        {rows.length > 0 && (
          <div className="note">
            <b>Anteprima · {rows.length} movimenti</b>
            <p>
              {rows
                .slice(0, 4)
                .map((x) => [x.date, x.type, x.id, x.qty, x.price, x.amount].filter(Boolean).join(' · '))
                .join(' / ')}
            </p>
            <p>L’importazione aggiunge tutte le righe al registro personale. Verifica eventuali doppioni.</p>
            <div className="cluster">
              <button className="btn" disabled={busy} onClick={() => send(rows)}>
                Conferma importazione
              </button>
              <button className="plain" onClick={() => load([])}>
                Annulla
              </button>
            </div>
          </div>
        )}
      </article>
      <article className="card">
        <div className="row fwrap">
          <h2>Registro {example ? 'di esempio' : 'personale'}</h2>
          <button
            className="secondary"
            onClick={() =>
              csv('atlante-movimenti.csv', [fields, ...p.entries.map((x: any) => fields.map((k) => x[k]))])
            }
          >
            <Download size={14} />
            Esporta CSV
          </button>
        </div>
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                {['Data', 'Operazione', 'Simbolo', 'Quantità', 'Prezzo', 'Costi', 'Importo lordo', ''].map(
                  (k) => (
                    <th key={k}>{k}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {[...p.entries].reverse().map((x: any, i: number) => (
                <tr key={i}>
                  <td>{date(x.date, true)}</td>
                  <td>{types[x.type]}</td>
                  <td>{x.id || '—'}</td>
                  <td>{n(x.qty, 7)}</td>
                  <td>{price(x.price)}</td>
                  <td>{euro(x.fee)}</td>
                  <td>{euro(x.amount ?? x.price * x.qty)}</td>
                  <td>
                    {!example &&
                      (ref === x.ref ? (
                        <div className="cluster">
                          <button
                            className="plain neg"
                            onClick={async () => {
                              if (await post('void', { ref })) confirm(0)
                            }}
                          >
                            Conferma storno
                          </button>
                          <button className="plain" onClick={() => confirm(0)}>
                            Annulla
                          </button>
                        </div>
                      ) : (
                        <button className="plain" onClick={() => confirm(x.ref)}>
                          <Undo2 size={14} />
                          Storna
                        </button>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!p.entries.length && <p className="empty">Nessun movimento personale.</p>}
        <p className="hint">
          Ogni storno aggiunge una riga di annullamento al registro storico. Le operazioni collegate devono
          lasciare saldo e quantità validi.
        </p>
      </article>
    </>
  )
}
function Exposures({ data, map }: any) {
  const p = data.portfolio
  const [group, change] = useState('currency')
  const amounts: any = {}
  p.positions.forEach((v: any) => {
    const a = map[v.id],
      key = a[group] || 'Altro'
    amounts[key] = (amounts[key] || 0) + v.weight
  })
  if (p.cash) {
    let k = group === 'currency' ? 'EUR' : 'Liquidità'
    amounts[k] = (amounts[k] || 0) + (100 * p.cash) / p.value
  }
  return (
    <div className="duo">
      <article className="card">
        <h2>Esposizione per strumento</h2>
        <div className="spacer">
          <Tabs
            values={{ currency: 'Valuta', region: 'Area', sector: 'Settore' }}
            value={group}
            on={change}
          />
        </div>
        {Object.entries(amounts)
          .sort((a: any, b: any) => b[1] - a[1])
          .map(([k, v]: any) => (
            <div key={k} className="barrow">
              <div className="row">
                <span>{k}</span>
                <b>{n(v, 1)}%</b>
              </div>
              <div className="track">
                <i style={{ width: v + '%' }} />
              </div>
            </div>
          ))}
        <p className="hint">
          Classificazione diretta per valuta di quotazione, area o settore dello strumento. Un fondo in euro
          può comunque esporre a divise estere.
        </p>
        <h3 className="spacer">Sovrapposizioni note</h3>
        {p.overlaps.map((o: any) => (
          <div className="macro" key={o.a + o.b}>
            <div className="row">
              <b>
                {o.a} + {o.b}
              </b>
              <b>≥ {n(o.pct)}%</b>
            </div>
            <small>{o.common.join(' · ')}</small>
          </div>
        ))}
        <p className="hint">
          {!p.overlaps.length ? 'Nessuna intersezione rilevata nei dati disponibili. ' : ''}Somma del peso
          minore di ogni titolo comune fra due strumenti. Le liste parziali danno un limite inferiore.
        </p>
      </article>
      <article className="card">
        <h2>Società sottostanti</h2>
        <p className="hint">
          Azioni dirette più componenti noti dei fondi. Copertura del portafoglio pari al{' '}
          {n(
            p.look.reduce((s: number, v: any) => s + v.weight, 0),
            1,
          )}
          %.
        </p>
        {p.look.slice(0, 18).map((x: any) => (
          <div className="row macro" key={x.id}>
            <span>{x.name}</span>
            <b>{n(x.weight)}%</b>
          </div>
        ))}
        {p.positions
          .filter((v: any) => v.lookDate)
          .map((v: any) => (
            <small key={v.id}>
              {v.id} · {date(v.lookDate, true)}
            </small>
          ))}
      </article>
    </div>
  )
}
const profiles: any = {
  Prudente: [20, 55, 0, 5, 20],
  Bilanciato: [50, 30, 3, 7, 10],
  Dinamico: [72, 10, 5, 8, 5],
}
function Risk({ data, map, save }: any) {
  const p = data.portfolio,
    profile = data.prefs.profile
  const [moves, set] = useState<any>({ stock: -20, bond: -5, crypto: -45, commodity: 8, USD: -8 })
  const groups = [
    ['stock', 'etf', 'realestate'],
    ['bond'],
    ['crypto'],
    ['commodity'],
    ['fx', 'cash', 'liquid'],
  ]
  const scenarios = p.positions.map((x: any) => {
    let a = map[x.id],
      k = groups[0].includes(a.kind) ? 'stock' : a.kind
    const shock = (1 + (moves[k] || 0) / 100) * (a.currency === 'USD' ? 1 + moves.USD / 100 : 1) - 1
    return { id: x.id, delta: shock * x.value }
  })
  const diff = scenarios.reduce((t: number, v: any) => t + v.delta, 0)
  return (
    <>
      <div className="duo">
        <article className="card">
          <h2>Stress simultaneo</h2>
          <p className="hint">
            Muovi i cursori per simulare shock congiunti. L’effetto del dollaro si applica in modo composto
            alle sole quotazioni in USD. Immobiliare ed ETF azionari seguono le azioni.
          </p>
          {Object.entries({
            stock: 'Azioni e immobili',
            bond: 'Obbligazioni',
            crypto: 'Cripto',
            commodity: 'Materie prime',
            USD: 'Dollaro in euro',
          }).map(([k, t]) => (
            <label key={k} className="barrow">
              <span className="row">
                {t}
                <b>{pct(moves[k], 0)}</b>
              </span>
              <input
                type="range"
                min={-100}
                max={100}
                value={moves[k]}
                onChange={(e) => set({ ...moves, [k]: +e.target.value })}
              />
            </label>
          ))}
        </article>
        <article className="card">
          <span className="subhead">Dopo lo shock</span>
          <div className="big">{euro(p.value + diff)}</div>
          <div className="cluster">
            <Change v={p.value ? (100 * diff) / p.value : null} badge />
            {euro(diff)}
          </div>
          {scenarios.map((v: any) => (
            <div className="row macro" key={v.id}>
              <b>{v.id}</b>
              <span>{euro(v.delta)}</span>
            </div>
          ))}
          <p className="hint">Scenario ipotetico istantaneo, senza stima delle probabilità.</p>
        </article>
      </div>
      <article className="card">
        <div className="row fwrap">
          <h2>Scostamenti dal profilo</h2>
          <Tabs
            values={Object.fromEntries(Object.keys(profiles).map((k) => [k, k]))}
            value={profile}
            on={(x: string) => save({ profile: x })}
          />
        </div>
        <p className="hint">
          Profili illustrativi modificabili scegliendo una diversa ipotesi. La differenza in euro misura la
          distanza dal peso obiettivo a capitale invariato, prima di costi e imposte.
        </p>
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Classe</th>
                <th>Peso attuale</th>
                <th>Obiettivo</th>
                <th>Distanza in punti</th>
                <th>Differenza</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g, i) => {
                const w = profiles[profile][i],
                  v = p.positions.reduce(
                    (s: number, x: any) => s + (g.includes(map[x.id].kind) ? x.weight : 0),
                    i === 4 && p.value ? (p.cash / p.value) * 100 : 0,
                  )
                return (
                  <tr key={i}>
                    <td>
                      {
                        [
                          'Azioni e immobiliare',
                          'Obbligazioni',
                          'Cripto',
                          'Materie prime',
                          'Valute, monetario e liquidità',
                        ][i]
                      }
                    </td>
                    <td>{n(v)}%</td>
                    <td>{w}%</td>
                    <td>{n(w - v)}</td>
                    <td>{euro((p.value * (w - v)) / 100)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </article>
    </>
  )
}
function Plan({ data, save, notify }: any) {
  const items: any = {
    pac: ['Versamento mensile (€)', 0, 1e9],
    years: ['Orizzonte (anni)', 1, 60],
    goal: ['Obiettivo reale (€)', 0, 1e9],
    gross: ['Rendimento lordo annuo (%)', -50, 100],
    annualFee: ['Costi annui (%)', 0, 30],
    tax: ['Imposta finale ipotetica (%)', 0, 100],
    inflation: ['Inflazione annua (%)', -10, 80],
  }
  const initial = data.portfolio.value
  const [v, set] = useState<any>(() => Object.fromEntries(Object.keys(items).map((k) => [k, data.prefs[k]])))
  const hicp = data.macro.find((m: any) => m.id === 'hicp')
  function simulate(delta = 0, pac = +v.pac) {
    const annual = 1 + (v.gross - v.annualFee + delta) / 100
    let amount = initial,
      months = Math.max(1, Math.min(60, Math.floor(+v.years))) * 12,
      values: any[] = [[0, initial]],
      net = initial
    for (let i = 1; i <= months; i++) {
      amount = amount * Math.pow(annual, 1 / 12) + pac
      if (i % 12 === 0) {
        net = amount - (Math.max(0, amount - initial - pac * i) * v.tax) / 100
        values.push([i / 12, net / Math.pow(1 + v.inflation / 100, i / 12)])
      }
    }
    return { real: values.at(-1)[1], values, net }
  }
  const sim = simulate(),
    gap = sim.real - v.goal
  let lo = 0,
    hi = 1e9
  for (let i = 0; i < 50; i++) {
    let mid = (lo + hi) / 2
    if (simulate(0, mid).real >= +v.goal) hi = mid
    else lo = mid
  }
  return (
    <div className="duo">
      <article className="card">
        <h2>Piano di accumulo</h2>
        <p className="hint">Valore iniziale {euro(initial)} · importi finali in euro di oggi</p>
        <div className="big">{euro(sim.real, 0)}</div>
        <div className="cluster fwrap small">
          <b className={gap >= 0 ? 'pos' : 'neg'}>{euro(gap, 0)}</b>rispetto all’obiettivo
        </div>
        <Graph values={sim.values} format={(y: any) => 'Anno ' + y} height={210} />
        <div className="macro row">
          <span>Capitale nominale netto</span>
          <b>{euro(sim.net)}</b>
        </div>
        <div className="macro row">
          <span>Versamento per raggiungere l’obiettivo</span>
          <b>{simulate(0, hi).real < +v.goal ? 'oltre il limite' : euro(Math.ceil(hi * 100) / 100)}</b>
        </div>
        <h3 className="spacer">Sensibilità del capitale reale</h3>
        {[-2, 0, 2].map((x) => (
          <div key={x} className="macro row">
            <span>Lordo annuo {pct(+v.gross + x, 1)}</span>
            <b>{euro(simulate(x).real, 0)}</b>
          </div>
        ))}
        <p className="hint">
          Rendimento costante al netto dei costi annui, versamenti nominali a fine mese, tasse sulla sola
          plusvalenza positiva finale. Capitale attuale assunto come base fiscale. Esempio matematico senza
          volatilità o fiscalità personale.
        </p>
      </article>
      <form
        className="card"
        onSubmit={async (e) => {
          e.preventDefault()
          if (await save(v)) notify('Ipotesi del piano salvate')
        }}
      >
        <h2>Ipotesi del piano</h2>
        <div className="fields one">
          {Object.entries(items).map(([k, [t, min, max]]: any) => (
            <label key={k}>
              {t}
              <input
                required
                type="number"
                step={k === 'years' ? 1 : 'any'}
                min={min}
                max={max}
                value={v[k]}
                onChange={(e) => set({ ...v, [k]: e.target.value })}
              />
            </label>
          ))}
        </div>
        {hicp && (
          <button type="button" className="plain" onClick={() => set({ ...v, inflation: hicp.number })}>
            Usa IPCA {hicp.period} · {hicp.value}
            {hicp.provisional ? ' provvisorio' : ''}
          </button>
        )}
        <div className="spacer">
          <button className="btn">
            <Calculator size={16} />
            Salva ipotesi
          </button>
        </div>
      </form>
    </div>
  )
}
export default function Portfolio(ctx: any) {
  const { data, save, map, open } = ctx,
    p = data.portfolio,
    demo = data.prefs.view === 'demo'
  const [tab, go] = useState('positions'),
    [curve, kind] = useState('value')
  return (
    <>
      <article className="card">
        <div className="row fwrap">
          <h2>Portafoglio virtuale</h2>
          <Tabs
            values={{ demo: 'Esempio', personal: 'Personale' }}
            value={data.prefs.view}
            on={(view: string) => save({ view })}
          />
        </div>
        <p className="hint">
          {demo
            ? 'Esempio dinamico di 10.000 € investiti circa 120 giorni fa. Il paniere è illustrativo e usa prezzi storici.'
            : 'Registro locale. Aggiungi versamenti e operazioni manualmente oppure importa un CSV.'}
        </p>
        <div className="big">{euro(p.value)}</div>
        <div className="statgrid">
          {[
            ['Risultato', euro(p.pnl)],
            ['Liquidità', euro(p.cash)],
            ['Costi', euro(p.fees)],
            ['TWR', pct(p.twr)],
            ['XIRR annuo', pct(p.irr)],
            ['Calo massimo', pct(p.dd)],
          ].map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <b>{v}</b>
            </div>
          ))}
        </div>
        <div className="chips">
          {Object.entries({
            positions: 'Posizioni',
            movements: 'Movimenti',
            benchmark: 'Riferimento',
            risk: 'Stress e profilo',
            exposures: 'Esposizioni',
            plan: 'Piano e obiettivi',
          }).map(([k, v]) => (
            <button key={k} className={tab === k ? 'active' : ''} onClick={() => go(k)}>
              {v}
            </button>
          ))}
        </div>
      </article>
      {p.gap && (
        <div className="notice">
          Mancano prezzi per alcune date del registro. Rendimento ponderato nel tempo e calo massimo sospesi.
          Integra i prezzi nelle impostazioni.
        </div>
      )}
      {p.positions.some((x: any) => map[x.id].stale || map[x.id].error) && (
        <p className="notice">
          Almeno una posizione ha un prezzo datato o un errore nella fonte. Controlla i dossier.
        </p>
      )}
      {tab === 'benchmark' ? (
        <Benchmark data={data} map={map} open={open} />
      ) : tab === 'movements' ? (
        <Movements {...ctx} />
      ) : tab === 'risk' ? (
        <>
          <Risk {...ctx} />
          <PortfolioRisk data={data} map={map} open={open} />
        </>
      ) : tab === 'plan' ? (
        <Plan {...ctx} />
      ) : tab === 'exposures' ? (
        <Exposures {...ctx} />
      ) : (
        <>
          {!p.entries.length && (
            <div className="card">
              <h2>Inizia dal tuo saldo virtuale</h2>
              <p>Un versamento iniziale rende disponibili i fondi per le simulazioni.</p>
              <button className="btn" onClick={() => go('movements')}>
                Registra il primo movimento
              </button>
            </div>
          )}
          <div className="duo">
            <article className="card">
              <div className="row fwrap">
                <h2>Andamento</h2>
                <Tabs values={{ value: 'Valore', twr: 'TWR' }} value={curve} on={kind} />
              </div>
              <Graph
                values={
                  curve === 'value'
                    ? p.curve
                    : p.curve.filter((r: any) => r[2] != null).map((r: any) => [r[0], r[2]])
                }
                money={curve === 'value'}
              />
              <p className="hint">
                Flussi esterni a inizio giornata. XIRR disponibile dopo 30 giorni per soli versamenti. In{' '}
                {p.carry} date è stato usato almeno un prezzo precedente per chiusure asincrone.
              </p>
            </article>
            <article className="card">
              <h2>Allocazione</h2>
              <Distribution p={p} map={map} />
            </article>
          </div>
          <article className="card">
            <div className="row fwrap">
              <h2>Dettaglio posizioni</h2>
              <button className="secondary" onClick={() => go('movements')}>
                <Plus size={16} />
                Movimento
              </button>
            </div>
            <div className="tablewrap">
              <table>
                <thead>
                  <tr>
                    {[
                      'Strumento',
                      'Quantità',
                      'Costo medio',
                      'Chiusura',
                      'Valore',
                      'Peso',
                      'Risultato aperto',
                    ].map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {p.positions.map((x: any) => (
                    <tr key={x.id}>
                      <td>
                        <Instrument open={open} a={map[x.id]} />
                      </td>
                      <td>{n(x.qty, 7)}</td>
                      <td>{price(x.basis / x.qty)}</td>
                      <td>
                        {price(map[x.id].price)}
                        <small>{date(map[x.id].date)}</small>
                      </td>
                      <td>
                        <b>{euro(x.value)}</b>
                      </td>
                      <td>{n(x.weight, 1)}%</td>
                      <td className={x.pnl < 0 ? 'neg' : 'pos'}>{euro(x.pnl)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint">
              Prezzi di chiusura senza reinvestimento automatico delle distribuzioni. Registra proventi,
              imposte e costi nei movimenti personali. Le posizioni aperte sono valutate a costo medio.
            </p>
          </article>
        </>
      )}
    </>
  )
}
