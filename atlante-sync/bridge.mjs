import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  MAC, SITE, ArchiveLimit, MAX_SNAPSHOT, keys, idOK, object, decodeCommand, encodeSnapshot, randomId, fingerprint, routes,
} from './protocol.mjs'
import { lock, store, writeStatus } from './storage.mjs'

const MB = 1024 * 1024
const POLL = 10000, CHECK = 50000, PULSE = 60000
const AMBIGUOUS = 'Esito incerto sul Mac. Controlla il registro prima di riprovare.'
const CONFLICT = 'La copia è cambiata. Controlla i dati aggiornati e ripeti la modifica se serve.'
const REJECTED = 'Il Mac ha rifiutato il comando. Controlla i valori e il registro.'
const INVALID = 'Comando non valido o non autenticato.'
const ASYNC_ERROR = 'Operazione in background incompleta. Verifica le fonti sul Mac.'

class Fault extends Error {}
class Busy extends Error {}

async function bytes(response, limit, tooLarge = new Error()) {
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel()
    throw tooLarge
  }
  let size = 0
  const parts = []
  if (response.body) {
    for await (const chunk of response.body) {
      size += chunk.length
      if (size > limit) throw tooLarge
      parts.push(chunk)
    }
  }
  return Buffer.concat(parts, size)
}

const opts = timeout => ({
  redirect:'error', credentials:'omit', cache:'no-store', signal:AbortSignal.timeout(timeout),
})

function relay(auth, fetchImpl) {
  async function request(method, route, extra={}, body) {
    try {
      const headers = {
        'Authorization':'Bearer ' + auth.token,
        'X-Atlante-Channel':auth.channel, ...extra,
      }
      const res = await fetchImpl(SITE + '/sync/' + route,{
        ...opts(route==='snapshot' ? 60000 : 10000), method, headers, body,
      })
      if (res.status !== 200 || res.redirected) {
        await res.body?.cancel()
        throw Error()
      }
      if (method === 'GET' && route === 'pending') return await bytes(res, 3 * MB)
      const json = JSON.parse((await bytes(res, 16384)).toString('utf8'))
      if (!object(json) || (method !== 'GET' && json.ok !== true)) throw Error()
      return json
    } catch { throw new Fault('Servizio di sincronizzazione non disponibile') }
  }
  return {
    async status() {
      const row = await request('GET','status')
      if (!(row.version === null || idOK(row.version)) || !(row.pending === null || idOK(row.pending)) ||
          !Number.isFinite(row.seen)) throw new Fault('Stato remoto non valido')
      return row
    },
    pulse: () => request('PUT','pulse',{},Buffer.alloc(0)),
    get: id => request('GET','pending',{'X-Atlante-Id':id}),
    remove: id => request('DELETE','pending',{'X-Atlante-Id':id}),
    publish: (version,body) => request('PUT','snapshot',{
      'Content-Type':'application/octet-stream','X-Atlante-Version':version,
    },body),
  }
}

function local(fetchImpl) {
  let token
  async function getToken() {
    const response = await fetchImpl(MAC + '/', {...opts(5000),method:'GET'})
    if (response.status !== 200 || response.redirected) throw Error()
    const html = (await bytes(response, MB)).toString('utf8')
    const match = html.match(/<meta\s+name=["']atlante["']\s+content=["']([\w-]{16,256})["']\s*\/?>/i)
    if (!match) throw Error()
    return match[1]
  }

  async function read(route) {
    try {
      for (let attempt=0;attempt<2;attempt++) {
        token ??= await getToken()
        const res = await fetchImpl(MAC + '/api/' + route,{
          ...opts(route === 'archive' ? 35000 : 5000),method:'GET',headers:{'X-Atlante':token},
        })
        if (res.status===403) {
          token = null
          await res.body?.cancel()
          continue
        }
        if (res.status===400 && route==='archive') {
          const message = JSON.parse((await bytes(res,16384)).toString('utf8')).error
          if (message === 'Attendi la conclusione degli aggiornamenti') throw new Busy()
        }
        if (res.status!==200 || res.redirected) throw Error()
        if (route==='archive') {
          const zip = await bytes(res,MAX_SNAPSHOT,new ArchiveLimit())
          return {zip,fingerprint:fingerprint(zip)}
        }
        const job = JSON.parse((await bytes(res,16384)).toString('utf8'))
        if (typeof job?.busy !== 'boolean') throw Error()
        if (job.busy) throw new Busy()
        return job
      }
      throw Error()
    } catch (e) {
      if (e instanceof Busy || e instanceof ArchiveLimit) throw e
      throw new Fault('Atlante sul Mac non disponibile o archivio non valido')
    }
  }

  return {
    ready:()=>read('job'),
    archive:()=>read('archive'),
    async post({route,body}) {
      // Un comando applicativo non si ritenta dopo un errore di trasporto.
      if (!routes.has(route) || !token) throw Error()
      try {
        const res = await fetchImpl(MAC + '/api/' + route,{
          ...opts(35000),method:'POST',
          headers:{'X-Atlante':token,'Content-Type':'application/json'},body:JSON.stringify(body),
        })
        if (res.status===403) token=null
        const msg = JSON.parse((await bytes(res,64*MB)).toString('utf8'))
        if (res.status===400 && msg?.error==='Attendi il completamento del lavoro in corso' &&
            (route==='batch-ai' || route==='refresh')) throw new Busy()
        if (res.status===400 || res.status===403) return {error:REJECTED}
        if (res.status!==200 || res.redirected) return {error:AMBIGUOUS}
        return {error:null,async:route==='refresh'||route==='batch-ai'}
      } catch (e) {
        if (e instanceof Busy) throw e
        return {error:AMBIGUOUS}
      }
    },
  }
}

export function createBridge(config, folder, {fetchImpl=globalThis.fetch,now=Date.now}={}) {
  const auth = keys(config)
  const state = store(folder,auth.channel)
  const remote = relay(auth,fetchImpl)
  const mac = local(fetchImpl)
  let lastCheck = -Infinity, lastBeat = -Infinity, active = false

  const status = (ok,detail) => {
    writeStatus(folder,now(),ok,state.value.version,detail)
  }
  function finishUpload() {
    const {uploading} = state.value
    state.update({...uploading,current:null,uploading:null})
  }
  async function upload(archive, ack) {
    const version = randomId()
    const body = encodeSnapshot(auth.key,version,archive.zip,now(),ack)
    // Se si perde la risposta al PUT, il prossimo status conferma la versione.
    state.update({uploading:{version,fingerprint:archive.fingerprint,ack}})
    await remote.publish(version,body)
    finishUpload()
  }
  function received(id,error,async=false) {
    state.update({current:{id,stage:'posted',error,async},
                  receipts:{...state.value.receipts,[id]:error}})
  }
  async function handle(id, serverVersion, archive, command) {
    const s = state.value
    if (Object.hasOwn(s.receipts,id)) {
      received(id,s.receipts[id])
      return
    }
    if (!command) { received(id,INVALID); return }
    if (command.version!==serverVersion || command.version!==s.version ||
        archive.fingerprint!==s.fingerprint) {
      received(id,CONFLICT)
      return
    }
    // La prenotazione sincronizzata su disco precede sempre l'unico POST.
    state.update({current:{id,stage:'reserved'},receipts:{...s.receipts,[id]:AMBIGUOUS}})
    let outcome
    try { outcome=await mac.post(command) }
    catch (e) {
      if (!(e instanceof Busy)) throw e
      // enqueue() ha esplicitamente respinto la richiesta prima di avviarla.
      state.update({current:null,receipts:s.receipts})
      throw e
    }
    received(id,outcome.error,outcome.async)
  }

  async function sync() {
    const started = now()
    const server = await remote.status()
    const id = server.pending
    if (state.value.uploading?.version===server.version) finishUpload()
    else if (state.value.uploading) state.update({uploading:null})
    let s = state.value
    if (s.current?.stage==='reserved') {
      received(s.current.id,AMBIGUOUS)
      s=state.value
    }
    const check = id || s.current || server.version!==s.version || started-lastCheck>=CHECK || started<lastCheck
    const heartbeat = started-lastBeat>=PULSE || started<lastBeat
    let job, busy=false
    if (check || heartbeat) {
      try { job=await mac.ready() }
      catch (e) {
        if (!(e instanceof Busy)) throw e
        busy=true
      }
      // Il solo relay raggiungibile non dimostra che Atlante sia operativo.
      if (heartbeat) {
        await remote.pulse()
        lastBeat=started
      }
      if (busy) throw new Busy()
    }
    // Una conferma visibile chiude una cancellazione fallita o interrotta.
    if (id && !s.current && s.ack?.id===id && server.version===s.version) {
      await remote.remove(id)
      status(true,'Conferma consegnata')
      return
    }
    if (!check) {
      status(true,'Sincronizzato')
      return
    }
    let command = null
    if (id && !s.current && !Object.hasOwn(s.receipts,id)) {
      const message = await remote.get(id)
      try { command=decodeCommand(auth.key,id,message) }
      catch { /* mai inoltrare testo non autenticato */ }
    }
    let archive=await mac.archive()
    if (id && !s.current) {
      // Una sostituzione del comando sul relay non può eseguire il precedente.
      const current = await remote.status()
      if (current.pending!==id || current.version!==server.version)
        throw new Fault('Copia remota cambiata, nuova verifica necessaria')
      await handle(id,server.version,archive,command)
      if (command && !state.value.current.error) {
        job=await mac.ready()
        archive=await mac.archive()
      } else if (state.value.current.error===AMBIGUOUS) {
        job=await mac.ready()
        archive=await mac.archive()
      }
    }
    s=state.value
    if (s.current) {
      if (s.current.async && job.error) {
        received(s.current.id,ASYNC_ERROR)
        s=state.value
      }
      const ack = {id:s.current.id,error:s.current.error}
      await upload(archive,ack)
      lastCheck=started
      if (id===ack.id) await remote.remove(id)
      status(true,ack.error?'Comando da verificare sul telefono':'Comando sincronizzato')
      return
    }
    if (archive.fingerprint!==s.fingerprint || server.version!==s.version || !s.version) {
      await upload(archive,s.ack)
      lastCheck=started
      status(true,'Copia aggiornata')
    } else {
      lastCheck=started
      status(true,'Sincronizzato')
    }
  }

  return {
    async tick() {
      if (active) return
      active=true
      try { await sync() }
      catch (e) {
        lastCheck=-Infinity
        if (e instanceof Busy) status(true,'Aggiornamento locale in corso')
        else status(false,e instanceof Fault || e instanceof ArchiveLimit?e.message:'Verifica locale non riuscita')
      } finally { active=false }
    },
  }
}

async function main() {
  process.umask(0o077)
  if (process.argv.length!==3) throw Error()
  const file=path.resolve(process.argv[2])
  const folder=path.dirname(file)
  if (['bridge-state.json','status.json','bridge.lock'].includes(path.basename(file))) throw Error()
  const release=lock(folder)
  const controller=new AbortController()
  const close=()=>controller.abort()
  process.once('SIGINT',close)
  process.once('SIGTERM',close)
  try {
    let bridge
    try {
      const config=JSON.parse(fs.readFileSync(file,'utf8'))
      bridge=createBridge(config,folder)
    } catch {
      writeStatus(folder,Date.now(),false,null,'Configurazione o stato locale non valido')
      throw Error()
    }
    while (!controller.signal.aborted) {
      const start=Date.now()
      await bridge.tick()
      const delay=Math.max(0,POLL-(Date.now()-start))
      await sleep(delay,undefined,{signal:controller.signal}).catch(()=>{})
    }
  } finally { release() }
}

// L'importazione nei test non legge configurazioni e non avvia connessioni.
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url) {
  main().catch(()=>{process.exitCode=1})
}
