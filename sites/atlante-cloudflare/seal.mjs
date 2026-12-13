import {readdir,readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
async function list(dir){
  const out=[]
  for(const entry of await readdir(dir,{withFileTypes:true})){
    if (entry.name.startsWith('.')||entry.name==='sw.js')continue
    const path=join(dir,entry.name)
    if(entry.isDirectory())out.push(...await list(path))
    else out.push(path.slice(4))
  }
  return out.sort()
}
const paths=await list('dist')
const events=await readFile('worker/phone-events.js','utf8')
const h=createHash('sha256').update(await readFile('seal.mjs')).update(events)
for (const path of paths)h.update(path).update(await readFile('dist'+path))
const prefix='atlante-mobile-',version=prefix+h.digest('hex').slice(0,20)
await writeFile('dist/sw.js',`
const files=new Set(${JSON.stringify(paths)}), version='${version}'
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const cache=await caches.open(version)
  try{
    await Promise.all([...files].map(async path=>{
      const res=await fetch(path==='/index.html'?'/':path,{cache:'reload',redirect:'error',credentials:'same-origin'})
      if(!res.ok || (path!='/index.html' && (res.headers.get('content-type')||'').includes('text/html'))) throw Error('Risorsa non disponibile')
      await cache.put(path,res)
    }))
  }catch(e){await caches.delete(version);throw e}
})()))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const key of await caches.keys()) if(key.startsWith('${prefix}')&&key!==version) await caches.delete(key)
  await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url)
  if(e.request.method!=='GET'||u.origin!==location.origin||u.search)return
  const path=u.pathname==='/'?'/index.html':u.pathname
  if(!files.has(path))return
  e.respondWith((async()=>{
    const cache=await caches.open(version)
    if(path==='/index.html'){
      try{
        const res=await fetch(e.request)
        if(!res.ok||res.redirected)return res
      }catch{}
    }
    return await cache.match(path,{ignoreVary:true})||fetch(e.request)
  })())
})
${events}
`)
console.log(version,paths.length,'offline resources')
