import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createECDH, randomBytes, createDecipheriv, hkdfSync } from 'node:crypto'
import { generateRequestDetails, generateVAPIDKeys } from 'web-push'
import { seal, keys, randomId, sha, MAC, SITE } from './protocol.mjs'
import { createNotifier, subscription, pushOptions } from './notify.mjs'

// Verifica indipendente del singolo record breve RFC 8291 generato da web-push.
function openWebPush(data, receiver, auth) {
  const salt = data.subarray(0, 16)
  const offset = 21 + data[20]
  const sender = data.subarray(21, offset)
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), receiver.getPublicKey(), sender])
  const ikm = hkdfSync('sha256', receiver.computeSecret(sender), Buffer.from(auth, 'base64url'), info, 32)
  const key = hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16)
  const nonce = hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12)
  const cipher = createDecipheriv('aes-128-gcm', key, nonce)
  cipher.setAuthTag(data.subarray(-16))
  const plain = Buffer.concat([cipher.update(data.subarray(offset, -16)), cipher.final()])
  assert.equal(plain.at(-1), 2)
  return plain.subarray(0, -1).toString('utf8')
}

const apple = 'https://web.push.apple.com/'
const google = 'https://fcm.googleapis.com/fcm/send/'
function browser() {
  const privateKey = createECDH('prime256v1')
  const p256dh = privateKey.generateKeys().toString('base64url')
  const auth = randomBytes(16).toString('base64url')
  return {
    privateKey,
    device: { endpoint: apple + randomId(), expirationTime: null, keys: { auth, p256dh } },
  }
}

function fixture(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'atlante-notify-'))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  const config = { url: SITE, code: randomId(), token: 'test-' + randomId() }
  const f = {
    folder,
    config,
    device: browser().device,
    macToken: randomId(),
    time: 1700000000000,
    id: null,
    body: null,
    home: [],
    publications: [],
    sends: [],
    calls: [],
  }
  f.enable = (changes = {}, id = randomId()) => {
    const command = { at: f.time, subscription: f.device, kinds: ['custom', 'move'], test: false, ...changes }
    f.id = id
    f.body = seal(keys(config).key, 'push:' + id, Buffer.from(JSON.stringify(command)))
    return id
  }
  f.alert = (type = 'move', options = {}) => ({
    type,
    key: randomId(),
    at: new Date(f.time).toISOString(),
    answer: null,
    title: 'privato-' + randomId(),
    ...options,
  })
  f.fetch = async (url, options) => {
    const { method, headers, body } = options
    f.calls.push({ url, method, headers, body, redirect: options.redirect })
    if (url === SITE + '/sync/push') {
      if (f.relayDown) throw Error(config.token)
      if (!f.id) return new Response(null, { status: 204 })
      return new Response(f.body, { headers: { 'X-Atlante-Id': f.id } })
    }
    if (url === SITE + '/sync/push-state') {
      f.publications.push(JSON.parse(body))
      return Response.json({ ok: !f.conflict }, { status: f.conflict ? 409 : 200 })
    }
    if (url === MAC + '/')
      return new Response('<head><meta name="atlante" content="' + f.macToken + '"></head>')
    if (url === MAC + '/api/home') {
      if (f.localDown) throw Error(f.macToken)
      if (f.renew) {
        f.renew = false
        return Response.json({ error: 'sessione' }, { status: 403 })
      }
      return Response.json({ alerts: f.home })
    }
    throw Error('Richiesta inattesa')
  }
  f.push = async (sub, payload, opts) => {
    f.sends.push({ sub, payload, opts })
    if (f.failure) throw Object.assign(Error(sub.endpoint), { statusCode: f.failure })
    return { statusCode: 201 }
  }
  f.read = (file) => JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'))
  f.last = () => f.publications.at(-1)
  f.restart = () => {
    f.worker = createNotifier(config, folder, { fetchImpl: f.fetch, pushImpl: f.push, now: () => f.time })
  }
  f.tick = async (ms = 30000) => {
    f.time += ms
    await f.worker.tick()
  }
  f.restart()
  return f
}

test('convalida rigorosa del solo endpoint HTTPS Apple o FCM e delle chiavi', () => {
  const { device } = browser()
  for (const endpoint of [apple + 'abc_123', google + 'a:b_123', 'https://fcm.googleapis.com/wp/test']) {
    assert.deepEqual(subscription({ ...device, endpoint, proxy: 'no' }), { ...device, endpoint })
  }
  for (const endpoint of [
    'http://web.push.apple.com/a',
    'https://web.push.apple.com.evil.example/a',
    'https://web.push.apple.com:444/a',
    'https://fcm.googleapis.com/other/a',
    'https://x@web.push.apple.com/a',
    'https://127.0.0.1/a',
    'https://web.push.apple.com@localhost/a',
    apple + 'abc?unused=1',
    apple + 'a/b',
    apple + '%2fother',
    google + '../../other',
    apple + 'abc#fragment',
  ])
    assert.throws(() => subscription({ ...device, endpoint }))
  assert.throws(() => subscription({ ...device, keys: { ...device.keys, auth: 'X' } }))
  assert.throws(() =>
    subscription({ ...device, keys: { ...device.keys, p256dh: Buffer.alloc(65).toString('base64url') } }),
  )
})

test('web-push costruisce VAPID e AES128GCM decifrabile dal destinatario senza connessioni', () => {
  const { device, privateKey } = browser()
  const pair = generateVAPIDKeys()
  for (const type of ['test', 'alert']) {
    const payload = JSON.stringify({ type })
    const details = generateRequestDetails(device, payload, pushOptions(pair, type))
    assert.equal(details.method, 'POST')
    assert.equal(details.headers['Content-Encoding'], 'aes128gcm')
    assert.match(details.headers.Authorization, /^vapid t=/)
    assert.ok(details.headers.Authorization.includes(pair.publicKey))
    assert.equal(details.headers.TTL, 60)
    assert.ok(!details.body.includes(Buffer.from(payload)))
    assert.equal(openWebPush(details.body, privateKey, device.keys.auth), payload)
    const tampered = Buffer.from(details.body)
    tampered[tampered.length - 1] ^= 1
    assert.throws(() => openWebPush(tampered, privateKey, device.keys.auth))
  }
})

test('disattivato, chiave pubblica immediata e rinnovo ogni due minuti senza leggere il Mac', async (t) => {
  const f = fixture(t)
  await f.tick(0)
  assert.equal(f.last().state, 'idle')
  assert.equal(f.last().id, null)
  const pair = f.read('push-keys.json')
  assert.equal(f.last().publicKey, pair.publicKey)
  assert.equal(fs.statSync(path.join(f.folder, 'push-keys.json')).mode & 0o777, 0o600)
  await f.tick(119999)
  assert.equal(f.publications.length, 1)
  await f.tick(1)
  assert.equal(f.publications.length, 2)
  f.restart()
  await f.tick()
  assert.equal(f.last().publicKey, pair.publicKey)
  assert.equal(f.calls.filter((c) => c.url.startsWith(MAC)).length, 0)
  assert.equal(f.sends.length, 0)
})

test('una prova richiesta per id, mai ripetuta anche dopo il riavvio', async (t) => {
  const f = fixture(t)
  const id = f.enable({ test: true })
  await f.tick()
  assert.equal(f.last().id, id)
  assert.equal(f.last().state, 'sent')
  assert.equal(f.last().testAt, f.time)
  await f.tick()
  f.restart()
  await f.tick()
  assert.equal(f.sends.length, 1)
  assert.equal(f.sends[0].payload, '{"type":"test"}')
  f.enable({ test: true })
  await f.tick()
  assert.equal(f.sends.length, 2)
})

test('prima lettura silenziosa e invio aggregato dei soli tipi richiesti, deduplicato', async (t) => {
  const f = fixture(t)
  f.enable()
  f.home = [f.alert()]
  await f.tick(0)
  assert.equal(f.last().state, 'ready')
  assert.equal(f.sends.length, 0)
  f.home.push(
    f.alert('volume'),
    f.alert('move', { answer: 1 }),
    f.alert('custom', { at: '2021-01-01T00:00:00Z' }),
  )
  await f.tick()
  assert.equal(f.sends.length, 0)
  f.home.push(f.alert('custom'), f.alert('move'), f.alert('move'))
  await f.tick()
  assert.equal(f.last().lastSent, f.time)
  await f.tick()
  assert.equal(f.sends.length, 1)
  const sent = f.sends[0]
  assert.equal(sent.payload, '{"type":"alert"}')
  assert.equal(sent.opts.TTL, 60)
  assert.equal(sent.opts.contentEncoding, 'aes128gcm')
  assert.equal(sent.opts.vapidDetails.subject, SITE)
  f.home.push(f.alert())
  await f.tick(150000)
  assert.equal(f.sends.length, 1)
  f.restart()
  f.home.push(f.alert())
  await f.tick()
  assert.equal(f.sends.length, 1)
})

test('nessun arretrato dopo errore Mac o disattivazione', async (t) => {
  const f = fixture(t)
  f.enable()
  await f.tick()
  f.localDown = true
  f.home.push(f.alert())
  await f.tick()
  assert.equal(f.last().state, 'error')
  f.localDown = false
  f.renew = true
  await f.tick()
  assert.equal(f.last().state, 'ready')
  assert.equal(f.sends.length, 0)
  f.id = null
  f.home.push(f.alert())
  await f.tick()
  assert.equal(f.last().state, 'idle')
  f.enable()
  await f.tick()
  assert.equal(f.sends.length, 0)
})

test('conflitto 409 prima di inviare, blocco delle iscrizioni revocate', async (t) => {
  const f = fixture(t)
  const id = f.enable({ test: true })
  f.conflict = true
  await f.tick()
  assert.equal(f.sends.length, 0)
  f.id = null
  f.conflict = false
  await f.tick()
  f.id = id
  await f.tick()
  assert.equal(f.last().state, 'error')
  assert.equal(f.sends.length, 0)
})

test('iscrizioni scadute dal client e codici 404 o 410 richiedono un nuovo id', async (t) => {
  const f = fixture(t)
  f.enable({ subscription: { ...f.device, expirationTime: f.time - 1 }, test: true })
  await f.tick()
  assert.equal(f.last().state, 'expired')
  assert.equal(f.sends.length, 0)
  for (const code of [404, 410]) {
    f.failure = code
    f.enable({ test: true })
    await f.tick()
    assert.equal(f.last().state, 'expired')
    f.home.push(f.alert())
    await f.tick()
  }
  assert.equal(f.sends.length, 2)
  f.restart()
  await f.tick()
  assert.equal(f.sends.length, 2)
})

test('errore o limitazione del servizio, nessun reinvio automatico della prova', async (t) => {
  const f = fixture(t)
  f.enable({ test: true })
  f.failure = 429
  await f.tick()
  assert.equal(f.last().state, 'error')
  assert.equal(f.last().testAt, null)
  f.failure = null
  f.home.push(f.alert())
  await f.tick()
  assert.equal(f.sends.length, 1)
  f.restart()
  await f.tick(360000)
  assert.equal(f.sends.length, 1)
  f.home.push(f.alert())
  await f.tick()
  assert.equal(f.sends.length, 2)
  assert.equal(f.last().state, 'sent')
})

test('autenticazione, AAD, canale e riservatezza di stato e ricevute', async (t) => {
  const f = fixture(t)
  f.enable({ test: true })
  f.body[15] ^= 1
  await f.tick()
  assert.equal(f.last().state, 'error')
  f.enable({ test: true })
  f.id = randomId()
  await f.tick()
  assert.equal(f.last().state, 'error')
  assert.equal(f.sends.length, 0)
  f.enable({ test: true })
  f.failure = 500
  const alert = f.alert()
  f.home.push(alert)
  await f.tick()
  assert.equal(f.last().state, 'error')
  const exposed = JSON.stringify([f.publications, f.read('push-status.json'), f.read('push-receipts.json')])
  for (const secret of [
    alert.key,
    alert.title,
    f.config.code,
    f.config.token,
    f.macToken,
    f.device.endpoint,
    f.device.keys.auth,
    f.device.keys.p256dh,
    f.read('push-keys.json').privateKey,
  ]) {
    assert.ok(!exposed.includes(secret))
  }
  for (const { url, method, headers, redirect } of f.calls) {
    assert.equal(redirect, 'error')
    if (url.startsWith(MAC)) {
      assert.ok(!headers['Authorization'])
      if (url.endsWith('home')) assert.equal(headers['X-Atlante'], f.macToken)
    } else {
      assert.ok([SITE + '/sync/push', SITE + '/sync/push-state'].includes(url))
      assert.equal(headers['Authorization'], 'Bearer ' + f.config.token)
      assert.equal(headers['X-Atlante-Channel'], sha('atlante-channel:' + f.config.code))
      assert.ok(!headers['X-Atlante'])
      if (method === 'PUT') assert.equal(headers['Content-Type'], 'application/json')
    }
  }
})
