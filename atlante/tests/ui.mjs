import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { join } from 'node:path'
import { mkdir, readFile } from 'node:fs/promises'
const out = process.env.ATLANTE_QA_OUTPUT
if (out) await mkdir(out, { recursive: true })
const testAI = !!process.env.ATLANTE_QA_AI
let b = await chromium.launch({ channel: 'chrome', headless: true })
const proc = spawn('python3', ['tests/local_qa.py'], { stdio: ['ignore', 'pipe', 'inherit'] })
try {
  const [base] = await once(createInterface({ input: proc.stdout }), 'line', {
    signal: AbortSignal.timeout(10000),
  })
  assert(base.startsWith('http://127.0.0.1:'))
  let p = await b.newPage({ viewport: { width: 1365, height: 870 }, locale: 'it-IT' })
  let errors = []
  p.setDefaultTimeout(7500)
  p.on('pageerror', (err) => {
    errors.push(err.message)
    console.log('Page error', err.message)
  })
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 200))
  })
  const click = async (name) => p.getByRole('button', { name, exact: true }).first().click()
  const nav = async (k) => {
    await p.goto(base + '#' + k)
    await p.waitForTimeout(140)
  }
  const text = async (t) => p.getByText(t, { exact: false }).first().waitFor()
  const snap = async (k) => out && p.screenshot({ path: join(out, k + '.png') })
  const poll = async (path) =>
    p.evaluate(
      async (path) =>
        await (
          await fetch('/api/' + path, {
            headers: { 'X-Atlante': document.querySelector('[name="atlante"]').content },
          })
        ).json(),
      path,
    )
  await nav('home')
  await text('Allocazione')
  await snap('home')
  await click('Cerca')
  await p.locator('dialog input').fill('MSFT')
  await p.keyboard.press('Enter')
  await text('Comitato di analisi')
  await click('Osserva')
  await p.locator('textarea').fill('Valutare il prossimo bilancio')
  await click('Salva nella lista')
  await p.locator('textarea').waitFor({ state: 'hidden' })
  await click('Fattori')
  await text('Copertura dei fattori')
  await click('Scenari')
  await text('Sensibilità alla volatilità')
  await click('Fonti')
  await click('Conferma')
  await p.locator('dialog .macro .btn').first().waitFor()
  await p.locator('dialog').getByRole('button', { name: 'Trimestrali', exact: true }).click()
  await text('Utili per azione')
  if (testAI) {
    await click('Analisi')
    await click('Esegui AI locale')
    await p.waitForFunction(
      () => document.querySelector('dialog')?.textContent?.includes('qwen'),
      undefined,
      { timeout: 70000 },
    )
    await snap('ai')
    let result = await poll('asset/MSFT')
    assert.equal(result.past[0].report.mode, 'ollama')
    assert.equal(result.past[0].report.roles.length, 7)
  }
  await p.keyboard.press('Escape')
  await nav('watch')
  await text('Valutare il prossimo bilancio')
  await nav('portfolio')
  await click('Personale')
  await text('Inizia dal tuo saldo virtuale')
  await click('Movimenti')
  const submit = async (t) => {
    let done = p.waitForResponse((r) => r.url().endsWith('/api/' + t))
    await click('Registra')
    return (await done).status()
  }
  const amount = p.locator('form input[type=number]').first()
  await amount.fill('2000')
  assert.equal(await submit('movements'), 200)
  await p.locator('form select').first().selectOption('buy')
  await p.locator('form select').nth(1).selectOption('BTC')
  await amount.fill('0.01')
  await p.locator('form input[type=number]').nth(1).fill('43000')
  await p.locator('form input[type=number]').nth(2).fill('2')
  assert.equal(await submit('movements'), 200)
  let val = (await poll('home')).portfolio
  assert.equal(val.cash, 1568)
  assert.equal(val.gap, false)
  assert.equal(val.positions.length, 1)
  console.log('Ledger', val.cash, val.value, val.twr)
  await click('Posizioni')
  await text('Dettaglio posizioni')
  await snap('portfolio')
  await click('Stress e profilo')
  await text('Stress simultaneo')
  await click('Dinamico')
  await click('Esposizioni')
  await text('Società sottostanti')
  await click('Piano e obiettivi')
  await text('Piano di accumulo')
  await p.locator('form input').first().fill('170')
  await click('Salva ipotesi')
  await text('Ipotesi del piano salvate')
  await click('Movimenti')
  await p.locator('.file input').setInputFiles({
    name: 'conto.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'date;type;id;qty;price;fee;amount\n' + (await poll('home')).serverDate + ';income;;;;;2,50',
    ),
  })
  let save = p.waitForResponse((r) => r.url().endsWith('/api/movements'))
  await click('Conferma importazione')
  assert.equal((await save).status(), 200)
  assert.equal((await poll('home')).portfolio.cash, 1570.5)
  await click('Storna')
  save = p.waitForResponse((r) => r.url().endsWith('/api/void'))
  await click('Conferma storno')
  assert.equal((await save).status(), 200)
  assert.equal((await poll('home')).portfolio.cash, 1568)
  await nav('calendar')
  await text('Utili per azione')
  await click('Risultati')
  await snap('calendar')
  await nav('alerts')
  await click('Utile')
  await text('Hai valutato 1')
  await click('Nuova condizione')
  await p.getByLabel('Soglia', { exact: true }).fill('0.01')
  await click('Attiva condizione')
  await text('Condizione raggiunta')
  assert.equal((await poll('home')).rules[0].hits, 1)
  await click('Disattiva')
  await p.getByText('Disattiva', { exact: true }).waitFor({ state: 'hidden' })
  assert.equal((await poll('home')).rules.length, 0)
  await nav('settings')
  await click('Verifica integrità')
  await text('Controllo superato')
  const download = p.waitForEvent('download')
  await click('Backup SQLite')
  assert((await download).suggestedFilename().endsWith('.sqlite'))
  const archive = p.waitForEvent('download')
  await click('Backup completo ZIP')
  assert((await archive).suggestedFilename().endsWith('.zip'))
  assert.equal((await poll('verify')).ok, true)
  await nav('diary')
  await click('Nuova tesi')
  await p.locator('textarea').first().fill('Ipotesi di collaudo')
  await p.locator('textarea').last().fill('Condizione di riesame')
  await click('Registra nel diario')
  await text('In attesa della prima chiusura')
  assert.equal((await poll('diary')).length, 1)
  await nav('brief')
  await click('Settimana')
  let file = p.waitForEvent('download')
  await click('Esporta TXT')
  assert((await file).suggestedFilename().endsWith('.txt'))
  file = p.waitForEvent('download')
  await click('HTML offline')
  const offline = await file
  const report = await readFile(await offline.path(), 'utf8')
  assert(
    report.includes('Revisione settimanale') && !report.includes('<script') && !report.includes('127.0.0.1'),
  )
  const phone = await b.newPage({ viewport: { width: 375, height: 812 } })
  await phone.context().setOffline(true)
  await phone.setContent(report)
  await phone.getByText('Strumenti da riesaminare').waitFor()
  assert(!(await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth)))
  if (out) await phone.screenshot({ path: join(out, 'phone.png') })
  await phone.close()
  await nav('scanner')
  await click('Altri filtri')
  await p.getByLabel('Copertura minima').selectOption('70')
  await p.getByLabel('Nome ricerca').fill('Qualità test')
  await click('Salva ricerca')
  await click('Qualità test')
  assert.equal((await poll('home')).screens.length, 1)
  await click('Rimuovi ricerca Qualità test')
  await nav('portfolio')
  await click('Esempio')
  await click('Riferimento')
  await text('Flussi e regolamenti')
  await snap('benchmark')
  await click('Stress e profilo')
  await text('Rischio ai pesi attuali')
  await p.locator('.risk-worst').waitFor()
  await nav('lab')
  await click('Collaudo')
  await text('Prova iniziale')
  await click('Costi più alti')
  await text('6 su 17')
  await snap('validation')
  await click('Ricalcola')
  await text('Registro operativo')
  await click('Robustezza')
  await click('Confronta finestre')
  await text('Tutti i periodi')
  await snap('robustness')
  for (const width of [1440, 390, 320]) {
    await p.setViewportSize({ width, height: 900 })
    for (const name of [
      'home',
      'brief',
      'scanner',
      'compare',
      'watch',
      'news',
      'calendar',
      'alerts',
      'portfolio',
      'lab',
      'diary',
      'settings',
    ]) {
      await nav(name)
      await p.locator('main .content').waitFor()
      await p.waitForTimeout(100)
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
        'Overflow ' + name + ' ' + width,
      )
      if (width !== 320) await snap(name + '-' + width)
    }
  }
  assert.equal(errors.length, 0)
  console.log('COMPLETE')
} finally {
  proc.kill('SIGINT')
  await b.close()
}
