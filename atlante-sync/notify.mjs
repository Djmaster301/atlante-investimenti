import fs from 'node:fs'
import path from 'node:path'
import { createECDH, ECDH } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { generateVAPIDKeys, sendNotification } from 'web-push'
import { SITE, MAC, idOK, keys, object, sha, unseal } from './protocol.mjs'
import { lock, saveJSON } from './storage.mjs'

const POLL = 30000
const PUBLISH = 120000
const MAX_GAP = 90000
const KEY_FILE = 'push-keys.json'
const STATE_FILE = 'push-receipts.json'
const STATUS_FILE = 'push-status.json'
const kinds = new Set([
  'move',
  'custom',
  'volume',
  'stale',
  'earnings',
  'outcome',
  'company',
  'macro',
  'insider',
  'crypto',
  'news',
])

function check(value) {
  if (!value) throw Error('Verifica non riuscita')
}

function decode64(value, size) {
  check(typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value) && value.length < 128)
  const bin = Buffer.from(value, 'base64url')
  check(bin.toString('base64url') === value && bin.length === size)
  return bin
}

function readPrivate(file) {
  try {
    const stat = fs.lstatSync(file)
    check(stat.isFile() && stat.nlink === 1)
    if ((stat.mode & 0o777) !== 0o600) fs.chmodSync(file, 0o600)
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
    return undefined
  }
}

function vapidKeys(folder) {
  const file = path.join(folder, KEY_FILE)
  let pair = readPrivate(file)
  if (pair === undefined) {
    pair = generateVAPIDKeys()
    saveJSON(file, pair)
  }
  // Una chiave illeggibile non deve essere sostituita silenziosamente.
  const ecdh = createECDH('prime256v1')
  ecdh.setPrivateKey(decode64(pair.privateKey, 32))
  check(ecdh.getPublicKey().equals(decode64(pair.publicKey, 65)))
  return { publicKey: pair.publicKey, privateKey: pair.privateKey }
}

// Nessun dominio generico, schema alternativo, utente, porta, redirect o opzione
// di trasporto controllabile tramite il contenuto della sottoscrizione.
export function subscription(value) {
  check(object(value) && object(value.keys))
  const { endpoint, expirationTime = null } = value
  check(typeof endpoint === 'string' && endpoint.length <= 4096)
  const url = new URL(endpoint)
  check(
    url.protocol === 'https:' &&
      url.href === endpoint &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password &&
      !url.port,
  )
  check(
    /^https:\/\/web\.push\.apple\.com\/[A-Za-z0-9_-]+={0,2}$/.test(endpoint) ||
      /^https:\/\/fcm\.googleapis\.com\/(?:fcm\/send|wp)\/[A-Za-z0-9_:-]+={0,2}$/.test(endpoint),
  )
  const { p256dh, auth } = value.keys
  const point = decode64(p256dh, 65)
  check(point[0] === 4 && ECDH.convertKey(point, 'prime256v1').equals(point))
  decode64(auth, 16)
  check(expirationTime === null || (Number.isSafeInteger(expirationTime) && expirationTime >= 0))
  return { endpoint, expirationTime, keys: { auth, p256dh } }
}

export function decodeSubscription(key, id, payload) {
  check(idOK(id))
  const raw = unseal(key, 'push:' + id, payload)
  const obj = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw))
  check(object(obj) && typeof obj.test === 'boolean' && Number.isSafeInteger(obj.at) && obj.at > 0)
  check(Array.isArray(obj.kinds) && obj.kinds.length <= kinds.size && obj.kinds.every((k) => kinds.has(k)))
  return {
    subscription: subscription(obj.subscription),
    kinds: [...new Set(obj.kinds)].sort(),
    test: obj.test,
    at: obj.at,
  }
}

export function pushOptions(pair, type) {
  check(type === 'alert' || type === 'test')
  return {
    vapidDetails: { subject: SITE, publicKey: pair.publicKey, privateKey: pair.privateKey },
    TTL: 60,
    urgency: 'normal',
    timeout: 12000,
    contentEncoding: 'aes128gcm',
    topic: type === 'test' ? 'atlante-test' : 'atlante-alert',
  }
}

async function bytes(res, limit) {
  if (Number(res.headers.get('content-length')) > limit) {
    await res.body?.cancel()
    throw Error('Risposta troppo grande')
  }
  const chunks = []
  let total = 0
  if (res.body)
    for await (const part of res.body) {
      total += part.length
      check(total <= limit)
      chunks.push(part)
    }
  return Buffer.concat(chunks, total)
}

async function request(fetchImpl, url, method, headers, body) {
  const res = await fetchImpl(url, {
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
    method,
    headers,
    body,
  })
  check(!res.redirected)
  return res
}

function localAlerts(fetchImpl) {
  let token
  return async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!token) {
        const res = await request(fetchImpl, MAC + '/', 'GET', {})
        check(res.status === 200)
        const html = (await bytes(res, 1024 * 1024)).toString('utf8')
        token = html.match(/<meta\s+name=["']atlante["']\s+content=["']([\w-]{16,256})["']\s*\/?>/i)?.[1]
        check(token)
      }
      const res = await request(fetchImpl, MAC + '/api/home', 'GET', { 'X-Atlante': token })
      if (res.status === 403) {
        token = null
        await res.body?.cancel()
        continue
      }
      check(res.status === 200)
      const home = JSON.parse((await bytes(res, 48 * 1024 * 1024)).toString('utf8'))
      check(Array.isArray(home.alerts))
      return home.alerts
    }
    throw Error('Archivio non disponibile')
  }
}

function fresh(scope) {
  return {
    scope,
    id: null,
    digest: null,
    retired: [],
    tried: false,
    expired: false,
    failed: false,
    lastSent: null,
    testAt: null,
    seen: [],
    cooldown: 0,
  }
}

function delayFor(error, now) {
  const retry = error?.headers?.['retry-after']
  let ms = Number(retry) * 1000
  if (!Number.isFinite(ms)) ms = Date.parse(retry) - now
  if (!Number.isFinite(ms)) ms = error?.statusCode === 429 ? 300000 : 60000
  return Math.min(86400000, Math.max(POLL, ms))
}

export function createNotifier(
  config,
  folder,
  { fetchImpl = globalThis.fetch, pushImpl = sendNotification, now = Date.now } = {},
) {
  const auth = keys(config),
    pair = vapidKeys(folder)
  const scope = sha('push-local:' + auth.channel + ':' + pair.publicKey)
  const file = path.join(folder, STATE_FILE)
  const stored = readPrivate(file)
  let s = stored?.scope === scope ? stored : fresh(scope)
  check((s.id === null || idOK(s.id)) && Array.isArray(s.seen) && Array.isArray(s.retired))
  const home = localAlerts(fetchImpl)
  const headers = { 'Authorization': 'Bearer ' + auth.token, 'X-Atlante-Channel': auth.channel }
  let active = false,
    lastRead = null,
    lastPublish = null,
    signature = null

  function persist(fields) {
    const next = { ...s, ...fields }
    saveJSON(file, next)
    s = next
  }

  function change(id, digest = null) {
    if (id === s.id) return
    const retired = s.id ? [...s.retired, sha(s.id)] : s.retired
    persist({ ...fresh(scope), id, digest, retired })
    lastRead = null
  }

  function view(state, id = s.id) {
    return {
      publicKey: pair.publicKey,
      id,
      state,
      at: now(),
      lastSent: id === s.id ? s.lastSent : null,
      testAt: id === s.id ? s.testAt : null,
    }
  }

  async function publish(state, id = s.id, force = false) {
    const packet = view(state, id)
    const token = [id, state, packet.lastSent, packet.testAt].join(':')
    if (
      !force &&
      signature === token &&
      lastPublish !== null &&
      packet.at >= lastPublish &&
      packet.at - lastPublish < PUBLISH
    )
      return true
    signature = null
    const response = await request(
      fetchImpl,
      SITE + '/sync/push-state',
      'PUT',
      { ...headers, 'Content-Type': 'application/json' },
      JSON.stringify(packet),
    )
    if (response.status === 409) {
      await response.body?.cancel()
      lastRead = null
      return false
    }
    check(response.status === 200 && JSON.parse((await bytes(response, 16384)).toString('utf8'))?.ok === true)
    signature = token
    lastPublish = packet.at
    saveJSON(path.join(folder, STATUS_FILE), packet)
    return true
  }

  function state() {
    if (s.expired) return 'expired'
    if (s.failed) return 'error'
    return s.testAt || s.lastSent ? 'sent' : 'ready'
  }

  async function deliver(plan, type) {
    // Il PUT verifica che il dispositivo sia ancora attivo prima di inviare.
    if (!(await publish(state(), s.id, true))) return false
    if (plan.subscription.expirationTime !== null && plan.subscription.expirationTime <= now()) {
      persist({ expired: true })
      return
    }
    // La ricevuta precede l'invio. Un timeout con esito ignoto non genera duplicati.
    persist({ tried: s.tried || type === 'test', failed: true })
    try {
      const result = await pushImpl(plan.subscription, JSON.stringify({ type }), pushOptions(pair, type))
      check(result?.statusCode >= 200 && result.statusCode < 300)
    } catch (error) {
      const expired = [404, 410].includes(error?.statusCode)
      persist({ expired, cooldown: expired ? 0 : now() + delayFor(error, now()) })
      return
    }
    persist({ failed: false, cooldown: 0, ...(type === 'test' ? { testAt: now() } : { lastSent: now() }) })
  }

  async function run() {
    const res = await request(fetchImpl, SITE + '/sync/push', 'GET', headers)
    if (res.status === 204) {
      change(null)
      await publish('idle', null)
      return
    }
    check(res.status === 200)
    const id = res.headers.get('X-Atlante-Id')
    check(idOK(id))
    let plan, digest
    try {
      plan = decodeSubscription(auth.key, id, await bytes(res, 32768))
      digest = sha(JSON.stringify(plan))
      check(!s.retired.includes(sha(id)) && (id !== s.id || digest === s.digest))
    } catch {
      lastRead = null
      await publish('error', id)
      return
    }
    change(id, digest)
    if (plan.subscription.expirationTime !== null && plan.subscription.expirationTime <= now() && !s.expired)
      persist({ expired: true })
    if (s.expired) {
      await publish('expired')
      return
    }
    const test = plan.test && !s.tried
    let hasAlerts = false,
      available = true
    const start = now()
    if (plan.kinds.length > 0) {
      try {
        const alerts = await home()
        const previous = new Set(s.seen)
        const first = lastRead === null || start < lastRead || start - lastRead > MAX_GAP
        for (const row of alerts) {
          if (typeof row?.key !== 'string' || !row.key) continue
          const hash = sha('alert:' + scope + ':' + row.key)
          const unseen = !previous.has(hash)
          previous.add(hash)
          const created = Date.parse(row.at)
          if (first || !unseen || row.answer != null || !plan.kinds.includes(row.type ?? row.kind)) continue
          // Il Mac assegna at al secondo. date è invece la data della notizia
          // o dell'evento, che può cadere sia prima sia dopo il rilevamento.
          if (
            Number.isFinite(created) &&
            created >= Math.floor(Math.max(lastRead, plan.at) / 1000) * 1000 &&
            created <= now() + 1000
          )
            hasAlerts = true
        }
        const seen = [...previous].slice(-2048)
        if (seen.length !== s.seen.length || seen.some((v, i) => s.seen[i] !== v)) persist({ seen })
        lastRead = start
      } catch {
        lastRead = null
        available = false
      }
    }
    if ((test || hasAlerts) && now() >= s.cooldown) {
      if ((await deliver(plan, test ? 'test' : 'alert')) === false) return
    }
    await publish(!available && !s.expired && !test ? 'error' : state())
  }

  return {
    async tick() {
      if (active) return
      active = true
      try {
        await run()
      } catch {
        lastRead = null
        signature = null
        saveJSON(path.join(folder, STATUS_FILE), view('error'))
      } finally {
        active = false
      }
    },
  }
}

async function main() {
  process.umask(0o077)
  if (process.argv.length !== 3 || process.env.ECE_KEYLOG === '1') throw Error()
  const file = path.resolve(process.argv[2])
  check(![KEY_FILE, STATE_FILE, STATUS_FILE].includes(path.basename(file)))
  const folder = path.dirname(file)
  const dir = path.join(folder, '.push-run')
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const release = lock(dir)
  try {
    const stop = new AbortController()
    process.once('SIGINT', () => stop.abort())
    process.once('SIGTERM', () => stop.abort())
    const notifier = createNotifier(JSON.parse(fs.readFileSync(file, 'utf8')), folder)
    while (!stop.signal.aborted) {
      const start = Date.now()
      await notifier.tick()
      await sleep(Math.max(0, POLL - (Date.now() - start)), undefined, { signal: stop.signal }).catch(
        () => {},
      )
    }
  } finally {
    release()
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url)
  main().catch(() => {
    process.exitCode = 1
  })
