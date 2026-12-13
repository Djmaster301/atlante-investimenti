import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
const root=process.env.MOBILE_URL
assert(/^https:\/\/atlante-investimenti\.[a-z0-9-]+\.workers\.dev\/$/.test(root))
const sw=await readFile('dist/client/sw.js','utf8')
const check=JSON.parse(sw.match(/new Set\((\[.*\])\), version/)[1])
check.push('/sw.js')
const sha=x=>createHash('sha256').update(x).digest('hex')
const get=path=>fetch(new URL(path,root),{redirect:'error',signal:AbortSignal.timeout(60000)})
const jobs=check.slice()
await Promise.all(Array.from({length:4},async()=>{
  while(jobs.length){
    const path=jobs.shift()
    const r=await get(path==='/index.html'?'/':path)
    assert.equal(r.status,200,path)
    const live=Buffer.from(await r.arrayBuffer())
    assert.equal(sha(live),sha(await readFile('dist/client'+path)),path)
    if(path==='/index.html')assert(r.headers.has('content-security-policy'))
  }
}))
console.log('Live site anonymously served all '+check.length+' resources with exact digests')
for(const p of ['/sync/status','/sync/snapshot','/sync/pending','/sync/push-state','/sync/push']){
  const r=await get(p)
  assert.equal(r.status,403,p)
  console.log(p,r.status)
}
