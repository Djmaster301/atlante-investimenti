import { createHash, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { inflateRawSync } from 'node:zlib'

export const SITE = 'https://atlante-investimenti.michele-gallo33.workers.dev'
export const MAC = 'http://127.0.0.1:8765'
export const idOK = x => typeof x === 'string' && /^[0-9a-f]{32}$/.test(x)
export const object = x => x !== null && typeof x === 'object' && !Array.isArray(x)
export const sha = x => createHash('sha256').update(x).digest('hex')
export const randomId = () => randomBytes(16).toString('hex')
export const routes = new Set([
  'prefs', 'screen-save', 'screen-drop', 'alert-rule', 'drop-rule', 'feedback', 'check',
  'movements', 'void', 'undo-quote', 'quote', 'hypothesis', 'lesson', 'lab/register',
  'lab/stop', 'batch-ai', 'refresh',
])

export function keys(config) {
  if (!object(config) || config.url !== SITE || !idOK(config.code) ||
      typeof config.token !== 'string' || !/^[!-~]{1,16384}$/.test(config.token))
    throw Error('Configurazione non valida')
  return {
    key: Buffer.from(sha('atlante-key:' + config.code), 'hex'),
    channel: sha('atlante-channel:' + config.code),
    token: config.token,
  }
}

export function seal(key, aad, plaintext) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })
  cipher.setAAD(Buffer.from(aad, 'utf8'))
  return Buffer.concat([iv, cipher.update(plaintext), cipher.final(), cipher.getAuthTag()])
}

export function unseal(key, aad, bytes) {
  if (bytes.length < 28) throw Error('Messaggio incompleto')
  const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12), { authTagLength: 16 })
  cipher.setAAD(Buffer.from(aad, 'utf8'))
  cipher.setAuthTag(bytes.subarray(-16))
  return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()])
}

export function encodeSnapshot(key, version, zip, at, ack) {
  const header = Buffer.from(JSON.stringify({ at, ack }) + '\n')
  if (header.length + zip.length + 28 > MAX_SNAPSHOT) throw new ArchiveLimit()
  return seal(key, 'snapshot:' + version, Buffer.concat([header, zip]))
}

export function decodeCommand(key, id, encrypted) {
  const raw = unseal(key, 'pending:' + id, encrypted)
  const obj = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw))
  if (!object(obj) || obj.id !== id || !idOK(id) || !idOK(obj.version) ||
      !Number.isSafeInteger(obj.at) || obj.at <= 0 ||
      !routes.has(obj.route) || !object(obj.body) || Buffer.byteLength(JSON.stringify(obj.body)) >= 3000000)
    throw Error('Comando non valido')
  return obj
}

// archivio.full() scrive soltanto questi sei file e manifest.json in uno ZIP
// classico in memoria. Nessuna estrazione su disco e nessun percorso arbitrario.
const files = ['atlante.sqlite','catalog.json','earnings.json','holdings.json','intel.json','markets.json']
const entries = [...files, 'manifest.json']
export const MAX_SNAPSHOT = 32 * 1024 * 1024
export class ArchiveLimit extends Error {
  constructor() {
    super('Archivio troppo grande. Limiti di 32 MiB inviati e 64.000.000 byte estratti.')
  }
}
const MAX_CONTENT = 64000000
function valid(condition) {
  if (!condition) throw Error('Archivio locale non valido')
}

function stableSQL(bytes) {
  // Contatori tecnici delle pagine SQLite scritti durante una copia. Le
  // modifiche applicative sono nelle altre pagine e rimangono nel digest.
  if (bytes.length < 100 || !bytes.subarray(0, 16).equals(Buffer.from('SQLite format 3\0'))) return sha(bytes)
  const header = Buffer.from(bytes.subarray(0, 100))
  header.fill(0, 24, 28)   // file change counter
  header.fill(0, 92, 100)  // version-valid-for e versione del motore
  return createHash('sha256').update(header).update(bytes.subarray(100)).digest('hex')
}

export function fingerprint(zip) {
  if (zip.length > MAX_SNAPSHOT) throw new ArchiveLimit()
  const end = zip.length - 22
  valid(end >= 0 && zip.readUInt32LE(end) === 0x06054b50 && zip.readUInt16LE(end+20) === 0)
  valid(zip.readUInt32LE(end+4) === 0 && zip.readUInt16LE(end+8) === entries.length &&
        zip.readUInt16LE(end+10) === entries.length)
  const directory = zip.readUInt32LE(end+16)
  valid(directory + zip.readUInt32LE(end+12) === end)
  let pos = directory, sum = 0, location = 0
  const hashes = new Map()
  let manifest, stable
  for (let i=0; i<entries.length; i++) {
    valid(pos + 46 <= end && zip.readUInt32LE(pos) === 0x02014b50)
    const flags = zip.readUInt16LE(pos+8), method = zip.readUInt16LE(pos+10)
    const compressed = zip.readUInt32LE(pos+20), size = zip.readUInt32LE(pos+24)
    const nameSize = zip.readUInt16LE(pos+28)
    const name = zip.subarray(pos+46, pos+46+nameSize).toString('utf8')
    valid(entries.includes(name) && !hashes.has(name) && (method === 8 || method === 0))
    valid((flags & ~0x800) === 0 && location === zip.readUInt32LE(pos+42))
    valid(location + 30 <= directory && zip.readUInt32LE(location) === 0x04034b50)
    valid(zip.readUInt16LE(location+6) === flags && zip.readUInt16LE(location+8) === method)
    valid(zip.readUInt32LE(location+18) === compressed && zip.readUInt32LE(location+22) === size)
    valid(zip.readUInt16LE(location+26) === nameSize &&
      zip.subarray(location+30,location+30+nameSize).toString('utf8') === name)
    const first = location + 30 + nameSize + zip.readUInt16LE(location+28)
    location = first + compressed
    sum += size
    if (sum > MAX_CONTENT) throw new ArchiveLimit()
    valid(location <= directory && (name !== 'manifest.json' || size <= 16384))
    const part = zip.subarray(first, location)
    const bytes = method === 8 ? inflateRawSync(part, { maxOutputLength: Math.max(1,size) }) : part
    valid(bytes.length === size)
    hashes.set(name, sha(bytes))
    if (name === 'manifest.json') manifest = JSON.parse(bytes.toString('utf8'))
    if (name === 'atlante.sqlite') stable = stableSQL(bytes)
    pos += 46 + nameSize + zip.readUInt16LE(pos+30) + zip.readUInt16LE(pos+32)
  }
  valid(pos === end && location === directory && manifest?.version === 1 && object(manifest.files))
  valid(Object.keys(manifest.files).length === files.length)
  for (const name of files) valid(hashes.get(name) === manifest.files[name])
  // Ignora gli orari dei record ZIP, manifest.at e le sole intestazioni tecniche.
  return sha(JSON.stringify(files.map(name => [name, name==='atlante.sqlite' ? stable : hashes.get(name)])))
}
