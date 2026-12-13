import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { webcrypto, randomBytes } from 'node:crypto'
import { deflateRawSync, crc32 } from 'node:zlib'
import { createBridge } from './bridge.mjs'
import { SITE, MAC, sha, fingerprint, keys, randomId, idOK, decodeCommand, routes, MAX_SNAPSHOT } from './protocol.mjs'
import { lock } from './storage.mjs'

// Archivio sintetico compatibile con zipfile.writestr, senza accessi al Mac.
function archive(epoch=0, revision=0, broken=false) {
  const db=Buffer.alloc(500)
  db.write('SQLite format 3\0')
  db.writeUInt32BE(epoch,24)
  db.writeUInt32BE(epoch,92)
  db.writeUInt32BE(revision,300)
  const files={'atlante.sqlite':db}
  for (const name of ['catalog','earnings','holdings','intel','markets']) files[name+'.json']=Buffer.from('[]')
  const manifest={version:1,at:epoch,files:Object.fromEntries(Object.entries(files).map(([k,b])=>[k,sha(b)]))}
  if (broken) manifest.files['intel.json']='x'
  files['manifest.json']=Buffer.from(JSON.stringify(manifest))
  const local=[], central=[]
  let position=0
  for (const [name,data] of Object.entries(files)) {
    const compressed=deflateRawSync(data)
    const header=Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50,0)
    header.writeUInt16LE(20,4)
    header.writeUInt16LE(8,8)
    header.writeUInt32LE(epoch,10)
    header.writeUInt32LE(crc32(data),14)
    header.writeUInt32LE(compressed.length,18)
    header.writeUInt32LE(data.length,22)
    header.writeUInt16LE(name.length,26)
    const text=Buffer.from(name)
    local.push(header,text,compressed)
    const directory=Buffer.alloc(46)
    directory.writeUInt32LE(0x02014b50,0)
    directory.writeUInt16LE(20,4)
    header.copy(directory,6,4)
    directory.writeUInt32LE(position,42)
    central.push(directory,text)
    position+=30+name.length+compressed.length
  }
  const end=Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50,0)
  end.writeUInt16LE(7,8)
  end.writeUInt16LE(7,10)
  end.writeUInt32LE(Buffer.concat(central).length,12)
  end.writeUInt32LE(position,16)
  return Buffer.concat([...local,...central,end])
}

const config=()=>({url:SITE,code:randomId(),token:'test-'+randomId()})
async function webKey(code) {
  const bytes=await webcrypto.subtle.digest('SHA-256',Buffer.from('atlante-key:'+code))
  return webcrypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt'])
}
async function request(code,id,body) {
  const iv=randomBytes(12)
  const params={name:'AES-GCM',iv,additionalData:Buffer.from('pending:'+id)}
  const payload=await webcrypto.subtle.encrypt(params,await webKey(code),Buffer.from(JSON.stringify(body)))
  return Buffer.concat([iv,Buffer.from(payload)])
}
async function open(code,version,data) {
  const params={name:'AES-GCM',iv:data.subarray(0,12),additionalData:Buffer.from('snapshot:'+version)}
  const raw=Buffer.from(await webcrypto.subtle.decrypt(params,await webKey(code),data.subarray(12)))
  const lf=raw.indexOf(10)
  return {meta:JSON.parse(raw.subarray(0,lf)),archive:raw.subarray(lf+1)}
}

function fixture(t) {
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'atlante-sync-test-'))
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}))
  const settings=config()
  const macToken=randomId()
  const f={folder,settings,macToken,time:1700000000000,rev:1,version:null,pending:null,
    calls:[],uploads:[],posts:[],pulses:0,archives:0,rotate:false}
  f.state=()=>JSON.parse(fs.readFileSync(path.join(folder,'bridge-state.json'),'utf8'))
  f.status=()=>JSON.parse(fs.readFileSync(path.join(folder,'status.json'),'utf8'))
  f.queue=async (patch={},id=randomId())=>{
    const cmd={id,version:f.version,route:'movements',body:{entries:[{type:'deposit',amount:42,date:'2023-10-10'}]},at:f.time,...patch}
    f.pending=id
    f.bytes=await request(settings.code,id,cmd)
    return id
  }
  const json=(data,status=200)=>Response.json(data,{status})
  f.fetch=async (url,options)=>{
    const {method,headers={},body}=options
    f.calls.push({url,method,headers,options})
    if (url===MAC+'/') return new Response('<head><meta name="atlante" content="'+macToken+'"></head>')
    if (url.startsWith(MAC+'/api/')) {
      if (f.offline) throw Error(settings.token)
      if (f.rotate) { f.rotate=false; return json({error:macToken},403) }
      if (url===MAC+'/api/job') return json({busy:!!f.busy,error:f.jobError || null})
      if (url===MAC+'/api/archive') {
        f.archives++
        if (f.size) return new Response('x',{headers:{'content-length':String(f.size)}})
        return new Response(archive(f.archives,f.rev))
      }
      if (method==='POST') {
        f.posts.push({url,body,receipt:f.state().current})
        if (f.reject) return json({error:f.macToken},400)
        f.rev++
        if (f.afterPost) return f.afterPost()
        return json({ok:true})
      }
    }
    if (url===SITE+'/sync/status') {
      if (f.statusError) throw Error(settings.token)
      if (f.onStatus) f.onStatus()
      return json({version:f.version,pending:f.pending,seen:f.time})
    }
    if (url===SITE+'/sync/pulse') { f.pulses++;return json({ok:true}) }
    if (url===SITE+'/sync/pending' && method==='GET') return new Response(f.bytes)
    if (url===SITE+'/sync/pending' && method==='DELETE') {
      if (f.noDelete) return json({ok:false},503)
      f.pending=null
      return json({ok:true})
    }
    if (url===SITE+'/sync/snapshot') {
      if (f.noUpload) throw Error('Interruzione fittizia')
      f.version=headers['X-Atlante-Version']
      f.uploads.push(await open(settings.code,f.version,body))
      if (f.uploadTimeout) throw Error('Conferma persa')
      return json({ok:true})
    }
    throw Error('Destinazione non simulata')
  }
  f.restart=()=>{f.worker=createBridge(settings,folder,{fetchImpl:f.fetch,now:()=>f.time})}
  f.tick=async (duration=10000)=>{f.time+=duration;await f.worker.tick()}
  f.restart()
  return f
}

test('ZIP sintetico, impronta stabile per timestamp, contatori e diversa sui dati',()=>{
  assert.equal(fingerprint(archive(1)),fingerprint(archive(2)))
  assert.notEqual(fingerprint(archive(1)),fingerprint(archive(1,2)))
  assert.throws(()=>fingerprint(archive(3,2,true)))
  assert.throws(()=>fingerprint(archive().subarray(0,-1)))
})

test('configurazione vincolata al solo dominio, canale e chiave separati',()=>{
  const cfg=config()
  for (const url of [SITE+'/',SITE+'.other.example', SITE+'?x=1',MAC]) assert.throws(()=>keys({...cfg,url}))
  for (const code of ['', 'a'.repeat(31), 'A'.repeat(32)]) assert.throws(()=>keys({...cfg,code}))
  assert.throws(()=>keys({...cfg,token:'a\nb'}))
  assert.equal(keys(cfg).channel,sha('atlante-channel:'+cfg.code))
  assert.notEqual(keys(cfg).channel,keys(cfg).key.toString('hex'))
})

test('WebCrypto iPhone interoperabile, AAD e autenticazione obbligatorie',async()=>{
  const cfg=config(),id=randomId(),version=randomId(),key=keys(cfg).key
  for (const route of routes) {
    const cmd={id,version,route,body:{},at:123}
    const box=await request(cfg.code,id,cmd)
    assert.deepEqual(decodeCommand(key,id,box),cmd)
    assert.throws(()=>decodeCommand(key,randomId(),box))
    box[13]^=1
    assert.throws(()=>decodeCommand(key,id,box))
  }
})

test('solo snapshot cifrato, pulsazioni ogni 60s e ricontrollo 50s',async t=>{
  const f=fixture(t)
  await f.tick(0)
  assert.equal(f.uploads.length,1)
  assert.ok(idOK(f.version))
  assert.deepEqual(f.uploads[0].meta,{at:f.time,ack:null})
  assert.deepEqual(f.uploads[0].archive,archive(1,1))
  assert.equal(f.status().version,f.version)
  await f.tick(49000)
  assert.equal(f.archives,1)
  await f.tick(1000)
  assert.equal(f.archives,2)
  assert.equal(f.pulses,1)
  await f.tick()
  assert.equal(f.pulses,2)
  f.restart()
  await f.tick()
  assert.equal(f.uploads.length,1)
  f.rev++
  await f.tick(50000)
  assert.equal(f.uploads.length,2)
  for(const {url,method,headers,options} of f.calls){
    assert.equal(options.redirect,'error')
    assert.ok(!url.includes('?'))
    if(url.startsWith(SITE)) {
      assert.equal(headers['Authorization'],'Bearer '+f.settings.token)
      assert.equal(headers['X-Atlante-Channel'],sha('atlante-channel:'+f.settings.code))
      assert.ok(!headers['X-Atlante'])
      if(url.endsWith('/snapshot')) {
        assert.equal(method,'PUT')
        assert.equal(headers['Content-Type'],'application/octet-stream')
        assert.ok(!options.body.includes(Buffer.from('manifest.json')))
      }
    } else {
      assert.ok(url.startsWith(MAC+'/'))
      assert.ok(!headers['Authorization'])
      if (url.includes('/api/')) assert.equal(headers['X-Atlante'],f.macToken)
    }
  }
})

test('ricevuta prima e dopo POST, pubblicazione prima di DELETE, ack persistente',async t=>{
  const f=fixture(t)
  await f.tick()
  const id=await f.queue()
  await f.tick()
  assert.equal(f.pending,null)
  assert.equal(f.posts.length,1)
  assert.deepEqual(f.posts[0].receipt,{id,stage:'reserved'})
  assert.equal(f.posts[0].url,MAC+'/api/movements')
  assert.deepEqual(f.state().ack,{id,error:null})
  assert.equal(f.state().receipts[id],null)
  assert.deepEqual(f.uploads.at(-1).meta.ack,{id,error:null})
  assert.equal(f.calls.at(-1).method,'DELETE')
  assert.ok(f.calls.at(-2).url.endsWith('snapshot'))
  for (const c of f.calls.filter(c=>c.url.endsWith('/pending'))) assert.equal(c.headers['X-Atlante-Id'],id)
  f.restart();f.rev++
  await f.tick()
  assert.deepEqual(f.uploads.at(-1).meta.ack,{id,error:null})
  await f.queue({},id)
  await f.tick()
  assert.equal(f.posts.length,1)
})

test('conflitto versione remota o nuova modifica locale, niente POST',async t=>{
  const f=fixture(t)
  await f.tick()
  await f.queue({version:randomId()})
  await f.tick()
  assert.match(f.state().ack.error,/cambiata/)
  await f.queue()
  f.rev++
  await f.tick()
  assert.match(f.state().ack.error,/cambiata/)
  assert.equal(f.posts.length,0)
  assert.equal(f.pending,null)
})

test('comandi manipolati, id discordante e route estranee non raggiungono il Mac',async t=>{
  const f=fixture(t)
  await f.tick()
  for (const patch of [{id:randomId()},{route:'archive'},{route:'https://example.org'},{body:[]},{route:'lab/../../prefs'},{route:'__proto__'}]) {
    await f.queue(patch)
    await f.tick()
    assert.ok(f.state().ack.error)
  }
  await f.queue();f.bytes[4]^=1
  await f.tick()
  assert.ok(f.state().ack.error)
  assert.equal(f.posts.length,0)
})

test('niente heartbeat se il Mac è offline, busy legittimo e verifica immediata al rientro',async t=>{
  const f=fixture(t)
  f.offline=true
  await f.tick()
  assert.equal(f.pulses,0)
  assert.equal(f.status().ok,false)
  f.offline=false;f.busy=true
  await f.tick()
  assert.equal(f.pulses,1)
  assert.equal(f.archives,0)
  f.busy=false
  await f.tick()
  assert.equal(f.archives,1)
  f.statusError=true
  await f.tick()
  f.statusError=false
  f.rev++
  await f.tick()
  assert.equal(f.archives,2)
  assert.equal(f.uploads.length,2)
})

test('avvio job asincrono, attesa busy, errore del lavoro senza dati privati',async t=>{
  const f=fixture(t)
  await f.tick()
  const id=await f.queue({route:'refresh',body:{kind:'all'}})
  f.afterPost=()=>{f.busy=true;return Response.json({job:{busy:true}})}
  await f.tick()
  assert.equal(f.posts.length,1)
  assert.equal(f.pending,id)
  assert.equal(f.state().current.stage,'posted')
  f.restart()
  await f.tick()
  assert.equal(f.uploads.length,1)
  f.busy=false;f.jobError=f.settings.token
  await f.tick()
  assert.equal(f.posts.length,1)
  assert.ok(f.state().ack.error)
  assert.equal(f.pending,null)
  assert.ok(!JSON.stringify(f.state()).includes(f.settings.token))
})

test('riavvio tra prenotazione e conferma, esito incerto senza ripetizione',async t=>{
  const f=fixture(t)
  await f.tick()
  const id=await f.queue()
  let atCrash
  f.afterPost=()=>{
    atCrash=JSON.stringify(f.state())
    throw Error('Timeout simulato')
  }
  f.noUpload=true
  await f.tick()
  assert.equal(f.posts.length,1)
  assert.equal(f.pending,id)
  fs.writeFileSync(path.join(f.folder,'bridge-state.json'),atCrash)
  f.restart()
  f.noUpload=false
  await f.tick()
  assert.equal(f.posts.length,1)
  assert.equal(f.pending,null)
  assert.match(f.state().ack.error,/incerto/)
})

test('PUT accettato ma risposta persa, DELETE fallito e riavvio',async t=>{
  const f=fixture(t)
  await f.tick()
  const id=await f.queue()
  f.uploadTimeout=true
  await f.tick()
  assert.equal(f.pending,id)
  f.uploadTimeout=false;f.noDelete=true;f.restart()
  await f.tick()
  f.noDelete=false;f.restart()
  await f.tick()
  assert.equal(f.pending,null)
  assert.equal(f.posts.length,1)
  assert.equal(f.uploads.length,2)
})

test('stato atomico privato, token rinnovato, nessuna credenziale persistita',async t=>{
  const f=fixture(t)
  f.rotate=true
  await f.tick()
  await f.queue()
  f.reject=true
  await f.tick()
  assert.equal(f.posts.length,1)
  assert.ok(f.state().ack.error)
  for (const filename of fs.readdirSync(f.folder)) {
    const p=path.join(f.folder,filename)
    assert.equal(fs.statSync(p).mode & 0o777,0o600)
    const data=fs.readFileSync(p,'utf8')
    for (const secret of [f.settings.token,f.settings.code,f.macToken,'deposit']) assert.ok(!data.includes(secret))
  }
  const release=lock(f.folder)
  assert.throws(()=>lock(f.folder))
  release()
})

test('limite di dimensione e stato sicuro al fallimento',async t=>{
  const f=fixture(t)
  f.size=MAX_SNAPSHOT+1
  await f.tick()
  assert.equal(f.status().ok,false)
  assert.match(f.status().detail,/32 MiB.*64.000.000/)
  assert.equal(f.uploads.length,0)
})

test('il limite estratto protegge anche da intestazioni con dimensione esorbitante',()=>{
  const fake=archive()
  const directory=fake.readUInt32LE(fake.length-6)
  fake.writeUInt32LE(64000001,22)
  fake.writeUInt32LE(64000001,directory+24)
  assert.throws(()=>fingerprint(fake),/64.000.000/)
})

test('sostituzione durante la verifica di un comando, nessuna mutazione',async t=>{
  const f=fixture(t)
  await f.tick()
  await f.queue()
  let reads=0
  f.onStatus=()=>{if(++reads===2)f.pending=randomId()}
  await f.tick()
  assert.equal(f.posts.length,0)
  assert.equal(f.uploads.length,1)
  assert.equal(f.status().ok,false)
})

test('POST rifiutato come occupato, nuovo tentativo solo a Mac libero',async t=>{
  const f=fixture(t)
  await f.tick()
  const id=await f.queue({route:'refresh',body:{kind:'all'}})
  f.afterPost=()=>{
    f.rev-- // enqueue rifiutato senza mutazioni
    f.busy=true
    return Response.json({error:'Attendi il completamento del lavoro in corso'},{status:400})
  }
  await f.tick()
  assert.equal(f.pending,id)
  assert.equal(f.state().current,null)
  assert.equal(f.posts.length,1)
  f.busy=false;f.afterPost=null
  await f.tick()
  assert.equal(f.pending,null)
  assert.equal(f.posts.length,2)
  assert.deepEqual(f.state().ack,{id,error:null})
})
