// SQLite and all personal data stay inside this worker and the device's IndexedDB.
const folder='/atlante/data/', database='atlante.sqlite'
const tables=['markets.json','intel.json','earnings.json','holdings.json','catalog.json']
const edits=new Set(['prefs','screen-save','screen-drop','alert-rule','drop-rule','feedback','check','movements','void','undo-quote','quote','hypothesis','lesson','lab/backtest','lab/register','lab/stop','restore','kraken'])
let py, db, execute, ready, stale=false, revision=0, replica=null, databaseName='atlante-device-v1'
function openStore(){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(databaseName,1)
    req.onupgradeneeded=()=>req.result.createObjectStore('files')
    req.onerror=()=>reject(Error('Archivio locale non disponibile. Consenti il salvataggio dei dati del sito.'))
    req.onsuccess=()=>{req.result.onversionchange=()=>{stale=true;req.result.close()};resolve(req.result)}
  })
}
let fileKey
function fileParams(name,iv){
  return {name:'AES-GCM',iv,additionalData:new TextEncoder().encode('atlante-file:1:'+databaseName+':'+name)}
}
async function encrypted(key,name,plain){
  if(!key)return plain
  const iv=crypto.getRandomValues(new Uint8Array(12))
  return {iv,cipher:await crypto.subtle.encrypt(fileParams(name,iv),key,plain)}
}
async function restore(){
  const raw=await new Promise((resolve,reject)=>{
    const tr=db.transaction('files','readonly'), store=tr.objectStore('files'), result={}
    for (const name of [database,...tables,'revision','replica','vault']){
      const req=store.get(name)
      req.onsuccess=()=>{result[name]=req.result}
    }
    tr.oncomplete=()=>resolve(result)
    tr.onabort=()=>reject(Error('Impossibile leggere l’archivio. Riapri Atlante.'))
  })
  if(!!raw.vault!==!!fileKey)throw Error('La protezione è cambiata. Riapri Atlante.')
  revision=raw.revision??0
  replica=raw.replica??null
  for(const name of [database,...tables]){
    const record=raw[name]
    if(record==null)continue
    let bytes=record
    if(fileKey)bytes=new Uint8Array(await crypto.subtle.decrypt(fileParams(name,record.iv),fileKey,record.cipher))
    if(!(bytes instanceof Uint8Array))throw Error('Archivio non leggibile. Riapri Atlante.')
    py.FS.writeFile(folder+name,bytes)
  }
}
async function persist(keys, nextKey=fileKey, vault=undefined){
  const files=[]
  for(const name of keys)files.push([name,await encrypted(nextKey,name,py.FS.readFile(folder+name))])
  return new Promise((resolve,reject)=>{
    const tr=db.transaction('files','readwrite'), store=tr.objectStore('files')
    const req=store.get('revision')
    let conflict=false
    req.onsuccess=()=>{
      if ((req.result??0)!==revision) {conflict=true;tr.abort();return}
      for (const [k,v] of files) store.put(v,k)
      if(vault===null)store.delete('vault')
      else if(vault!==undefined)store.put(vault,'vault')
      if(replica)store.put(replica,'replica')
      store.put(revision+1,'revision')
    }
    tr.oncomplete=()=>{revision++;fileKey=nextKey;resolve()}
    tr.onabort=()=>reject(Error(conflict?'Archivio aggiornato in un’altra finestra. Riapri Atlante.':'Salvataggio non riuscito. Controlla lo spazio disponibile e riapri Atlante.'))
  })
}
async function start(){
  const {loadPyodide}=await import('/runtime/pyodide.mjs')
  const [runtime,response,storage]=await Promise.all([
    loadPyodide({indexURL:new URL('/runtime/',self.location.origin).href}),
    fetch('/runtime/engine.zip'),openStore()
  ])
  db=storage
  if(!response.ok) throw Error('Archivio di avvio non disponibile. Riprova con una connessione.')
  py=runtime
  py.FS.mkdirTree('/atlante')
  py.unpackArchive(new Uint8Array(await response.arrayBuffer()),'zip',{extractDir:'/atlante'})
  await restore()
  py.runPython("import sys; sys.path.insert(0,'/atlante');import phone;phone.init()")
  execute=py.globals.get('phone').run
  if(!revision) await persist([database])
}
async function request({id,path,body,channel,storageKey}){
  if(!ready)fileKey=storageKey
  if(!ready&&/^[0-9a-f]{64}$/.test(channel||''))databaseName='atlante-replica-'+channel
  if(stale) throw Error('Ricarica Atlante per riaprire l’ultima copia salvata.')
  await (ready??=start())
  if(path==='set-vault'){
    if(!!fileKey===!!body.key||!!body.key!==!!body.vault)throw Error('Stato del blocco non valido.')
    await persist([database,...tables],body.key,body.vault)
    postMessage({id,value:true})
    return
  }
  if(path==='replica'){postMessage({id,value:replica});return}
  if(path==='inspect'){
    py.FS.writeFile('/atlante/transfer.zip',new Uint8Array(body))
    body={}
  }
  let value
  try{
    value=JSON.parse(execute(path,JSON.stringify(body??{})))
    if(path==='backup'||path==='archive') {
      value=py.FS.readFile('/atlante/export.bin')
      py.FS.unlink('/atlante/export.bin')
    }
  }catch(e){
    if(path==='restore'||path==='kraken') stale=true
    const detail=e.message.trim().split('\n').at(-1).replace(/^\w+Error: /,'')
    throw Error(detail+(stale?' Riapri Atlante per tornare alla copia salvata.':''))
  }
  if(edits.has(path)) {
    if(path==='restore'&&body?.replica)replica=body.replica
    const keys=path==='restore'?tables:path==='kraken'?['markets.json']:[]
    try{await persist([database,...keys])}catch(e){stale=true;throw e}
  }
  postMessage({id,value})
}
let queue=Promise.resolve()
self.onmessage=({data})=>{
  queue=queue.then(()=>request(data)).catch(e=>postMessage({id:data.id,error:e.message||String(e),stale}))
}
