import { useEffect, useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { api, cats, csv, date, euro, Instrument, n, name, price } from './base'
import './benchmark.css'

type Flow = { date: string; type: 'deposit' | 'withdraw'; amount: number }
type Quote = { day: string; close: number }
type Fill = {
  requests: Flow[]
  day: string | null
  action: string
  delta: number
  quantity: number
  close: number | null
  expense: number
  cash: number
  delayed: boolean
}
type Result = {
  total: number
  cash: number
  units: number
  invested: number
  expense: number
  last?: Quote
  fills: Fill[]
  pending: boolean
  skippedFX: number
}
type Options = { fee: number; bps: number; fractional: boolean }
const preferred = [
  'VWCE.DE',
  'EUNL.DE',
  'SXR8.DE',
  'AGGH.MI',
  'XEON.DE',
  'PHAU.MI',
  'BTC',
  'ETH',
  'USD',
  'EUR',
]
const signed = (amount: number) => (amount > 0 ? '+' : '') + euro(amount)
const elapsed = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86400000
const ceil = (amount: bigint, divisor: bigint) => (amount + divisor - 1n) / divisor

// Stesso arrotondamento commerciale dei movimenti in euro del registro.
function cents(value: number) {
  if (!Number.isFinite(value) || value < 0 || value > 1e10) throw Error('Importo non valido.')
  const [digits, power = '0'] = String(value).split('e')
  return BigInt(Math.round(Number(digits + 'e' + (Number(power) + 2))))
}

function euros(value: bigint) {
  if (!Number.isSafeInteger(Number(value))) throw Error('Importo eccessivo per il confronto in centesimi.')
  return Number(value) / 100
}

function amount(flow: Flow) {
  return cents(Number(flow.amount)) * (flow.type === 'deposit' ? 1n : -1n)
}

function simulate(asset: any, entries: any[], asOf: string, settings: Options): Result | null {
  const events: Flow[] = entries
    .filter((x) => x.type === 'deposit' || x.type === 'withdraw')
    .sort((a, b) => a.date.localeCompare(b.date))
  if (!events.length) return null
  if (events.some((x) => x.date > asOf || !(x.amount > 0)))
    throw Error('Controlla date e importi dei flussi.')
  const liquid = asset.id === 'EUR'
  if (!liquid && (asset.stale || asset.error)) {
    throw Error(
      'La quotazione del riferimento è datata o segnalata dalla fonte. Aggiorna i prezzi o scegli un altro strumento.',
    )
  }
  if (!Number.isInteger(settings.bps) || settings.bps < 0 || settings.bps >= 10000) {
    throw Error('Inserisci un attrito intero tra 0 e 9.999 punti base.')
  }
  const fixed = cents(settings.fee)
  const friction = BigInt(settings.bps)
  const scale = settings.fractional ? 100000000n : 1n
  const factor = 100000000n * scale
  const quantity = (units: bigint) => Number(units) / Number(scale)
  // 10 decimali di prezzo in EUR e 8 di quantità. Gli addebiti sono arrotondati
  // al centesimo superiore, gli accrediti a quello inferiore, senza scoperti.
  function ticks(close: number) {
    const value = Math.round(close * 1e10)
    if (!Number.isSafeInteger(value) || value <= 0)
      throw Error('Prezzo non rappresentabile con la precisione richiesta.')
    return BigInt(value)
  }
  const mark = (units: bigint, px: bigint) => (units * px + factor / 2n) / factor
  const excluded = new Set(asset.fxCarryDates || [])
  const quotes: Quote[] = []
  let skippedFX = 0
  if (!liquid) {
    for (const [day, close] of asset.history || []) {
      if (day > asOf || !Number.isFinite(close) || close <= 0) continue
      if (excluded.has(day)) {
        if (day >= events[0].date) skippedFX++
        continue
      }
      quotes.push({ day, close })
    }
    quotes.sort((a, b) => a.day.localeCompare(b.day))
    if (!quotes.length) throw Error('Nessuna chiusura valida entro la data del registro.')
    if (events[0].date < quotes[0].day) {
      throw Error(
        'Il primo flusso del ' +
          date(events[0].date, true) +
          ' precede lo storico disponibile dal ' +
          date(quotes[0].day, true) +
          '. Importa le chiusure precedenti o scegli un riferimento con più storico.',
      )
    }
    if (elapsed(quotes.at(-1)!.day, asOf) > (asset.kind === 'crypto' ? 2 : 5)) {
      throw Error('Manca una chiusura finale sufficientemente recente per questo riferimento.')
    }
  }

  // Ordini con la stessa prima chiusura disponibile vengono compensati.
  const groups = new Map<string, { quote?: Quote; requests: Flow[] }>()
  let index = 0
  for (const event of events) {
    while (index < quotes.length && quotes[index].day < event.date) index++
    const quote = quotes[index]
    if (quote && elapsed(event.date, quote.day) > (asset.kind === 'crypto' ? 1 : 7)) {
      throw Error(
        'Lacuna nelle quotazioni dopo il movimento del ' + date(event.date, true) + '. Confronto sospeso.',
      )
    }
    const key = liquid ? event.date : (quote?.day ?? 'pending')
    if (!groups.has(key)) groups.set(key, { quote, requests: [] })
    groups.get(key)!.requests.push(event)
  }
  let cash = 0n,
    units = 0n,
    expense = 0n,
    invested = 0n
  const fills: Fill[] = []
  let pending = false
  for (const [key, { quote, requests }] of groups) {
    let net = 0n
    for (const request of requests) {
      net += amount(request)
      if (!quote && net + cash < 0n) {
        throw Error(
          'Il prelievo del ' +
            date(request.date, true) +
            ' supera la liquidità e manca una chiusura utile per finanziarlo. Nessuna vendita retrodatata.',
        )
      }
    }
    cash += net
    invested += net
    let trade = 0n,
      cost = 0n
    let action = liquid ? 'Liquidità' : 'Nessun ordine'
    if (quote) {
      const px = ticks(quote.close)
      if (cash < 0n) {
        const bid = px * (10000n - friction)
        const sell = ceil((-cash + fixed) * factor * 10000n, bid)
        if (sell > units) {
          throw Error(
            'Il riferimento non può sostenere il prelievo alla chiusura del ' +
              date(quote.day, true) +
              ' con i costi indicati. Confronto sospeso senza ricorrere al credito.',
          )
        }
        const credit = (sell * bid) / (factor * 10000n) - fixed
        cash += credit
        cost = mark(sell, px) - credit
        trade = -sell
        action = 'Vendita'
      } else if (net > 0n && cash > fixed) {
        const ask = px * (10000n + friction)
        trade = ((cash - fixed) * factor * 10000n) / ask
        if (trade) {
          const debit = ceil(trade * ask, factor * 10000n) + fixed
          cash -= debit
          cost = debit - mark(trade, px)
          action = 'Acquisto'
        }
      }
      if (!trade) action = net < 0n ? 'Prelievo da cassa' : net === 0n ? 'Compensazione' : 'Residuo in cassa'
    } else if (!liquid) {
      pending = net > 0n
      action = pending ? 'In attesa di chiusura' : 'Regolato in cassa'
    }
    units += trade
    expense += cost
    fills.push({
      requests,
      day: key === 'pending' ? null : key,
      action,
      delta: euros(net),
      quantity: quantity(trade),
      close: trade ? quote.close : null,
      expense: euros(cost),
      cash: euros(cash),
      delayed: !!quote && requests.some((r) => r.date !== quote.day),
    })
  }
  const last = quotes.at(-1)
  const value = cash + (units && last ? mark(units, ticks(last.close)) : 0n)
  return {
    cash: euros(cash),
    units: quantity(units),
    expense: euros(expense),
    invested: euros(invested),
    total: euros(value),
    fills,
    pending,
    skippedFX,
    last,
  }
}

function Results({ result, asset, data, settings, open }: any) {
  const p = data.portfolio
  const { fills, cash, total, invested, units, last, pending, expense, skippedFX }: Result = result
  const diff = (Math.round(p.value * 100) - Math.round(total * 100)) / 100
  const delayed = fills.filter((f) => f.delayed).length
  const q = (value: number) => n(value, settings.fractional ? 8 : 0)
  function exportRows() {
    csv('atlante-riferimento-' + asset.id + '.csv', [
      [
        'id',
        'richieste_eur',
        'regolamento',
        'operazione',
        'flusso_netto_eur',
        'quantita',
        'prezzo_eur',
        'costi_eur',
        'residuo_eur',
        'commissione_eur',
        'attrito_pb',
        'valore_riferimento',
        'valore_registro',
        'differenza_eur',
      ],
      ...fills.map((f) => [
        asset.id,
        f.requests.map((r) => r.date + ' ' + signed(euros(amount(r)))).join(' / '),
        f.day,
        f.action,
        f.delta,
        f.quantity,
        f.close,
        f.expense,
        f.cash,
        settings.fee,
        settings.bps,
        total,
        p.value,
        diff,
      ]),
    ])
  }
  return (
    <>
      <div className="bm-line row fwrap">
        <Instrument a={asset} open={open} />
        <span className="hint">
          {last
            ? 'Chiusura del ' + date(last.day, true) + ' · ' + price(last.close)
            : 'Liquidità in euro senza interessi'}
        </span>
      </div>
      <div className="bm-metrics statgrid">
        <div>
          <small>Registro meno riferimento</small>
          <b className={diff > 0 ? 'pos' : diff < 0 ? 'neg' : ''}>{signed(diff)}</b>
          <small>Scarto finale in euro</small>
        </div>
        <div>
          <small>Registro</small>
          <b>{euro(p.value)}</b>
          <small>{signed(p.value - invested)} oltre i flussi</small>
        </div>
        <div>
          <small>{last ? asset.id + ' e cassa' : 'Liquidità EUR'}</small>
          <b>{euro(total)}</b>
          <small>{signed(total - invested)} oltre i flussi</small>
        </div>
        <div>
          <small>Flussi netti</small>
          <b>{euro(invested)}</b>
          <small>Versamenti meno prelievi</small>
        </div>
      </div>
      <p className="hint">
        {last ? (
          <>
            Il riferimento termina con {q(units)} unità e {euro(cash)} in cassa. Costi di esecuzione simulati
            pari a {euro(expense)}. Sono esclusi dividendi e cedole distribuiti e imposte.
          </>
        ) : (
          'Il saldo in euro resta in cassa senza interessi o costi di esecuzione.'
        )}
      </p>
      {pending && (
        <p className="notice">
          Un versamento successivo all’ultima chiusura resta in cassa. Nessun acquisto a prezzi precedenti al
          flusso.
        </p>
      )}
      {delayed > 0 && (
        <p className="hint">
          In {delayed} {delayed === 1 ? 'seduta' : 'sedute'} il regolamento è successivo alla richiesta. I
          prelievi simulati possono quindi essere disponibili più tardi.
        </p>
      )}
      {asset.manual && (
        <p className="notice">Il riferimento include quotazioni importate. Verificane date e rettifiche.</p>
      )}
      <div className="bm-line row fwrap">
        <h3>Flussi e regolamenti</h3>
        <button className="plain" onClick={exportRows}>
          <Download size={15} /> Esporta CSV
        </button>
      </div>
      <div className="tablewrap bm-scroll">
        <table className="bm-table">
          <thead>
            <tr>
              {['Richieste', 'Regolamento', 'Operazione', 'Quantità', 'Chiusura', 'Costi', 'Cassa'].map(
                (k) => (
                  <th key={k}>{k}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {fills.map((fill, i) => (
              <tr key={i}>
                <td>
                  {fill.requests.map((r, j) => (
                    <div key={j} className="bm-request">
                      <span>{date(r.date, true)}</span> <b>{signed(euros(amount(r)))}</b>
                    </div>
                  ))}
                </td>
                <td data-field="Regolamento">{date(fill.day, true)}</td>
                <td data-field="Operazione">{fill.action}</td>
                <td data-field="Quantità">{fill.quantity ? q(fill.quantity) : '—'}</td>
                <td data-field="Chiusura">{price(fill.close)}</td>
                <td data-field="Costi">{euro(fill.expense)}</td>
                <td data-field="Cassa">{euro(fill.cash)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details>
        <summary>Come leggere il confronto</summary>
        <p>
          Il riferimento riceve solo versamenti e prelievi nominali del registro in euro. Lo scarto confronta
          i risultati dopo aver sottratto gli stessi flussi netti. Gli acquisti e le vendite del registro
          restano scelte della strategia originale.
        </p>
        <p>
          Si assume una richiesta prima della chiusura. I flussi con la stessa prima chiusura disponibile si
          compensano in un solo ordine. Se la cassa non copre il prelievo, si vendono le unità necessarie. Gli
          acquisti includono i residui precedenti. Sono state escluse {skippedFX} date con tasso di cambio di
          un giorno precedente.
        </p>
        <p>
          Un punto base equivale a 0,01%. L’attrito aumenta il prezzo di acquisto e riduce quello di vendita.
          A ogni ordine si applica anche la commissione fissa. Gli addebiti sono arrotondati per eccesso al
          centesimo, gli accrediti per difetto. L’eventuale frazionamento a otto decimali è teorico. I cambi
          di riferimento e i prezzi di chiusura possono non essere eseguibili.
        </p>
        <p>
          Valori finali alle ultime chiusure disponibili entro il {date(data.serverDate, true)}, senza vendita
          finale. Calendari e orari possono differire. Il confronto usa i prezzi di chiusura in euro, senza
          aggiungere dividendi o cedole distribuiti. Nel registro questi importi incidono se registrati. I
          fondi ad accumulazione riflettono i proventi nel prezzo. Nessuna imposta simulata.
        </p>
      </details>
    </>
  )
}

export default function Benchmark({ data, map, open }: any) {
  const [id, choose] = useState('VWCE.DE')
  const [fee, commission] = useState('1')
  const [bps, friction] = useState('5')
  const [fractional, split] = useState(true)
  const [state, load] = useState<{ key: string; asset?: any; error?: string }>({ key: '' })
  const [retry, again] = useState(0)
  const p = data.portfolio
  const hasFlows = p.entries.some((x: any) => x.type === 'deposit' || x.type === 'withdraw')
  const base = map[id]
  const liquid = id === 'EUR'
  const key = JSON.stringify([id, base?.date, base?.knownAt, base?.manual, base?.payloadSHA256, retry])
  useEffect(() => {
    if (!hasFlows || liquid || !base) return
    let active = true
    api('/api/asset/' + encodeURIComponent(id))
      .then(({ asset }) => {
        if (asset?.id !== id) throw Error('Identificativo inatteso')
        if (active) load({ key, asset })
      })
      .catch((err) => {
        if (active) load({ key, error: err.message })
      })
    return () => {
      active = false
    }
  }, [key, hasFlows])
  const asset = liquid ? base : state.key === key ? state.asset : null
  const options = useMemo(() => [...data.assets].sort((a, b) => a.id.localeCompare(b.id)), [data.assets])
  const settings = { fee: liquid ? 0 : Number(fee), bps: liquid ? 0 : Number(bps), fractional }
  let result: Result | null = null,
    error = ''
  if (hasFlows && asset) {
    try {
      if (!liquid && (!fee || !bps || !/^\d+(?:\.\d{1,2})?$/.test(fee)))
        throw Error('Indica la commissione in euro con al massimo due decimali e un attrito in punti base.')
      if (p.positions.some((x: any) => !map[x.id] || map[x.id].stale || map[x.id].error))
        throw Error('Aggiorna le posizioni del registro con prezzi assenti, datati o in errore.')
      result = simulate(asset, p.entries, data.serverDate, settings)
      if (result && Math.abs(result.invested - p.invested) > 0.005)
        throw Error('I flussi del registro non si riconciliano al centesimo. Verifica gli importi.')
    } catch (e: any) {
      error = e.message
    }
  }
  return (
    <article className="card bm">
      <h2>Stessi flussi, un solo riferimento</h2>
      {!hasFlows ? (
        <p className="hint">Serve almeno un versamento per confrontare il registro con un riferimento.</p>
      ) : (
        <>
          <p className="hint">
            Simulazione con i versamenti e i prelievi del registro. Il risultato dipende da costi, date e
            strumento scelto. Il registro rimane invariato.
          </p>
          <div className="bm-controls">
            <label>
              Riferimento
              <select value={id} onChange={(e) => choose(e.target.value)}>
                <optgroup label="Principali">
                  {preferred
                    .filter((k) => map[k])
                    .map((k) => (
                      <option key={k} value={k}>
                        {k} · {name(map[k])}
                      </option>
                    ))}
                </optgroup>
                {Object.entries(cats)
                  .filter(([k]) => options.some((x) => x.kind === k && !preferred.includes(x.id)))
                  .map(([k, label]) => (
                    <optgroup label={String(label)} key={k}>
                      {options
                        .filter((x) => x.kind === k && !preferred.includes(x.id))
                        .map((x) => (
                          <option value={x.id} key={x.id}>
                            {x.id} · {name(x)}
                          </option>
                        ))}
                    </optgroup>
                  ))}
              </select>
            </label>
            <label>
              Commissione per ordine (€)
              <input
                type="number"
                step=".01"
                min="0"
                disabled={liquid}
                value={liquid ? '0' : fee}
                onChange={(e) => commission(e.target.value)}
              />
            </label>
            <label>
              Attrito (punti base)
              <input
                type="number"
                step="1"
                min="0"
                max="9999"
                disabled={liquid}
                value={liquid ? '0' : bps}
                onChange={(e) => friction(e.target.value)}
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={fractional}
                disabled={liquid}
                onChange={(e) => split(e.target.checked)}
              />
              Unità frazionarie
            </label>
          </div>
          {!base ? (
            <p className="notice">Riferimento assente. Seleziona un altro strumento.</p>
          ) : state.key === key && state.error ? (
            <p className="notice">
              {state.error}{' '}
              <button className="plain" onClick={() => again((v) => v + 1)}>
                Riprova
              </button>
            </p>
          ) : error ? (
            <p className="notice" role="status">
              {error}
            </p>
          ) : result ? (
            <Results {...{ result, asset, settings, data, open }} />
          ) : (
            <p className="hint" role="status">
              Lettura delle chiusure in euro…
            </p>
          )}
        </>
      )}
    </article>
  )
}
