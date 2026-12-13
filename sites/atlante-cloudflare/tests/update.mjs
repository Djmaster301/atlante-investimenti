import http from 'node:http'
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.wasm':'application/wasm','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.woff2':'font/woff2'}
let second=false
const server=http.createServer(async(req,res)=>{
  try{
    const pathname=new URL(req.url,'http://localhost').pathname
    const f=path.resolve('dist/client','.'+(pathname==='/'?'/index.html':pathname))
    assert(f.startsWith(path.resolve('dist/client')+path.sep))
    let body=await readFile(f)
    if(second&&pathname==='/sw.js')body=body.toString().replace("version='atlante-mobile-","version='atlante-mobile-next-")
    res.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream','Cache-Control':'no-store'})
    res.end(body)
  }catch{res.writeHead(404);res.end()}
})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
const browser=await chromium.launch({channel:'chrome'})
try{
  const p=await browser.newPage({viewport:{width:375,height:812}})
  p.setDefaultTimeout(15000)
  await p.goto('http://127.0.0.1:'+server.address().port+'/#settings')
  await p.locator('.dock').waitFor()
  await p.waitForFunction(()=>navigator.serviceWorker.controller!==null)
  const input=p.getByLabel('Codice di abbinamento')
  await input.fill('test')
  second=true
  await p.evaluate(async()=>{await (await navigator.serviceWorker.ready).update()})
  const button=p.getByRole('button',{name:'Aggiorna app',exact:true})
  await button.waitFor()
  assert.equal(await input.inputValue(),'test')
  await p.screenshot({path:'/tmp/at-update.png'})
  p.on('pageerror',e=>console.log(e.message.slice(0,100)))
  const loaded=p.waitForEvent('load',{timeout:10000}).then(()=>true).catch(()=>false)
  await button.click({timeout:5500})
  console.log('Clicked update')
  assert(await loaded)
  await p.locator('.dock').waitFor()
  assert((await p.evaluate(()=>caches.keys())).some(k=>k.startsWith('atlante-mobile-next-')))
  assert.equal(await button.count(),0)
  assert.equal(await input.inputValue(),'')
  console.log('Update downloads in background, preserves drafts until consent, and changes cache')
}finally{
  await browser.close()
  server.close()
}
