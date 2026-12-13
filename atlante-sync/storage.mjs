import fs from 'node:fs'
import path from 'node:path'
import { idOK, object, randomId, sha } from './protocol.mjs'

const syncPath = name => {
  const fd = fs.openSync(name, 'r')
  try { fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
}

export function saveJSON(file, record) {
  const temp = file + '.' + randomId() + '.tmp'
  const fd = fs.openSync(temp, 'wx', 0o600)
  try {
    try {
      fs.writeFileSync(fd, JSON.stringify(record) + '\n')
      fs.fsyncSync(fd)
    } finally { fs.closeSync(fd) }
    fs.renameSync(temp, file)
    syncPath(path.dirname(file))
  } finally { fs.rmSync(temp, {force:true}) }
}

export function store(folder, channel) {
  const file = path.join(folder, 'bridge-state.json')
  const scope = sha('bridge-local:' + channel)
  let state = {scope, version:null, fingerprint:null, ack:null, current:null, uploading:null, receipts:{}}
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!object(saved) || typeof saved.scope !== 'string') throw Error('Stato non valido')
    if (saved.scope === scope) {
      if (!(saved.version === null || idOK(saved.version)) ||
         !(saved.fingerprint === null || /^[a-f0-9]{64}$/.test(saved.fingerprint)) ||
         !(saved.ack === null || idOK(saved.ack?.id)) ||
         !(saved.current === null || idOK(saved.current?.id)) ||
         !(saved.uploading === null || idOK(saved.uploading?.version)) ||
          !object(saved.receipts)) throw Error('Stato non valido')
      state = saved
    }
  } catch (e) { if (e.code !== 'ENOENT') throw e }
  return {
    get value() { return state },
    update(fields) {
      const next = {...state,...fields}
      saveJSON(file, next)
      state = next
    },
  }
}

export function writeStatus(folder, at, ok, version, detail) {
  saveJSON(path.join(folder, 'status.json'), {at,ok,version,detail})
}

// launchd usa un solo processo. Un secondo avvio manuale non deve competere
// per la stessa ricevuta. Il link crea atomicamente un lock con PID già scritto.
export function lock(folder) {
  const file = path.join(folder, 'bridge.lock')
  const temp = file + '.' + randomId()
  const marker = process.pid + ':' + randomId()
  fs.writeFileSync(temp, marker, {flag:'wx',mode:0o600})
  try {
    try { fs.linkSync(temp,file) }
    catch (e) {
      if (e.code !== 'EEXIST') throw e
      const seen = fs.readFileSync(file,'utf8')
      if (!/^[1-9][0-9]*:[a-f0-9]{32}$/.test(seen)) throw Error('Lock non valido')
      try {
        process.kill(Number(seen.split(':')[0]),0)
        throw Error('Servizio già attivo')
      } catch (err) { if (err.code !== 'ESRCH') throw err }
      if (fs.readFileSync(file,'utf8') !== seen) throw Error('Lock occupato')
      fs.unlinkSync(file)
      fs.linkSync(temp,file)
    }
  } finally { fs.rmSync(temp,{force:true}) }
  return () => { if (fs.readFileSync(file,'utf8') === marker) fs.unlinkSync(file) }
}
