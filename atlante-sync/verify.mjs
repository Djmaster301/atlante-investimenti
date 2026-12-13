import {readFile} from 'node:fs/promises'
import {keys,SITE,randomId,unseal,fingerprint} from './protocol.mjs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
const cfg=JSON.parse(await readFile(fileURLToPath(new URL('./config.json',import.meta.url))))
const auth=keys(cfg)
async function probe(url,method='GET',headers={},body){
 const res=await fetch(SITE+url,{method,headers:url.startsWith('/sync/')?{'Authorization':'Bearer '+auth.token,'X-Atlante-Channel':auth.channel,...headers}:{},body,redirect:'manual',signal:AbortSignal.timeout(35000)})
 console.log(url,res.status,res.headers.get('content-type')?.split(';')[0])
 return res
}
try{
 if(process.argv[2]==='check'){
   for(const url of ['/','/index.html','/phone-worker.mjs','/sw.js','/manifest.webmanifest','/runtime/pyodide.asm.wasm']){
    const r=await probe(url)
    if(url==='/')console.log('Build reference', /index-[a-zA-Z0-9_-]+\.js/.exec(await r.text())?.[0])
    else await r.body?.cancel()
   }
 }
 const status=await probe('/sync/status')
 if(status.status!==200)throw Error('Status')
 const state=await status.json()
 console.log('Version',!!state.version,'pending',!!state.pending,'last seen',state.seen?Math.round((Date.now()-state.seen)/1000):'-')
 if(!state.version){
   const test=await probe('/sync/pulse','PUT',{},Buffer.alloc(0))
   if(test.status!==200)throw Error('Relay')
 }else{
   const snap=await probe('/sync/snapshot','GET',{'X-Atlante-Version':state.version})
   const blob=Buffer.from(await snap.arrayBuffer())
   const plain=unseal(auth.key,'snapshot:'+state.version,blob)
   const marker=plain.indexOf(10)
   const revision=JSON.parse(plain.subarray(0,marker).toString())
   const hash=fingerprint(plain.subarray(marker+1))
   const local=JSON.parse(await readFile(new URL('./bridge-state.json',import.meta.url)))
   if(hash!==local.fingerprint||local.version!==state.version||!revision.at)throw Error('Integrity')
   console.log('Encrypted archive round trip verified')
 }
}catch(e){console.error('Verifica non superata',e.name, e.cause?.code||'');process.exitCode=1}
