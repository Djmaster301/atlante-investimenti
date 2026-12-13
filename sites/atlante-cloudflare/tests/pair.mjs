import http from 'node:http'
import {spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {readFile,mkdtemp,readdir,copyFile,mkdir,cp,rm} from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'
import {chromium,webkit} from 'playwright-core'
import assert from 'node:assert/strict'
import {SITE as site} from '../../../atlante-sync/protocol.mjs'
import worker,{environment,token as serviceToken} from './local-worker.mjs'
import {createBridge} from '../../../atlante-sync/bridge.mjs'
const apple=!!process.env.WEBKIT
const folder=await mkdtemp(path.join(tmpdir(),'at-phone-test-')),desktop=path.resolve('../../atlante')
for (const name of await readdir(desktop))if(name.endsWith('.py'))await copyFile(path.join(desktop,name),path.join(folder,name))
await cp('engine/data',path.join(folder,'data'),{recursive:true})
await mkdir(path.join(folder,'dist'))
await copyFile('index.html',path.join(folder,'dist/index.html'))
const macPort=apple?18824:18814, webPort=apple?18822:18812
const host='http://127.0.0.1:'+macPort,root=(process.env.SECURITY?'http://localhost:':'http://127.0.0.1:')+webPort
const child=spawn('python3',['server.py','--no-schedule'],{cwd:folder,env:{...process.env,ATLANTE_PORT:String(macPort)}})
child.stderr.on('data',s=>console.log(s.toString().slice(-200)))
let server,browser,interval
try{
 await new Promise((ok,fail)=>{child.stdout.once('data',ok);child.once('exit',()=>fail(Error('Mac test server failed')))})
 const token=(await (await fetch(host)).text()).match(/name="atlante" content="([^"]+)"/)[1]
 const mac=async(route,data)=>await(await fetch(host+'/api/'+route,{headers:{'X-Atlante':token,'Content-Type':'application/json'},method:data?'POST':'GET',body:data?JSON.stringify(data):undefined})).json()
 await mac('prefs',{watch:{ETH:'Prova dal Mac'}})
 const code=randomBytes(16).toString('hex')
 const env=environment(code,serviceToken())
 const sync=createBridge({url:site,token:env.macToken,code},folder,{fetchImpl:async(url,config)=>{
   if(url.startsWith('http://127.0.0.1:8765/'))return fetch(url.replace('http://127.0.0.1:8765',host),config)
   assert(url.startsWith(site+'/sync/'))
   return worker.fetch(new Request(url,config),env)
 }})
 await sync.tick()
 assert((JSON.parse(await readFile(path.join(folder,'status.json')))).ok)
 let stopped=false
 interval=setInterval(()=>{if(!stopped)sync.tick()},450)
 const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.wasm':'application/wasm','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.woff2':'font/woff2'}
 server=http.createServer(async(req,res)=>{
  try{
   if(req.url.startsWith('/sync/')){
    const parts=[]
    for await(const part of req)parts.push(part)
    const raw=Buffer.concat(parts)
    assert(!raw.includes('Verifica iPhone'))
    const response=await worker.fetch(new Request(root+req.url,{method:req.method,headers:req.headers,body:parts.length?raw:undefined}),env)
    if(!response.ok)console.log('Sync error',req.method,req.url,response.status,req.headers['origin'],req.headers['sec-fetch-site'])
    const bytes=Buffer.from(await response.arrayBuffer())
    assert(!bytes.includes('Prova dal Mac'))
    res.writeHead(response.status,Object.fromEntries(response.headers))
    return res.end(bytes)
   }
   const pathname=new URL(req.url,root).pathname
   const dest=path.resolve('dist/client','.'+(pathname==='/'?'/index.html':pathname))
   if(!dest.startsWith(path.resolve('dist/client')+path.sep))throw Error()
   const data=await readFile(dest)
   res.writeHead(200,{'Content-Type':mime[path.extname(dest)]||'application/octet-stream'})
   res.end(data)
  }catch{res.writeHead(404);res.end()}
 })
 await new Promise(ok=>server.listen(webPort,'127.0.0.1',ok))
 browser=apple?await webkit.launch():await chromium.launch({channel:'chrome'})
 const ctx=await browser.newContext({viewport:{width:393,height:852},locale:'it-IT',isMobile:true,hasTouch:true})
 const p=await ctx.newPage()
 const exercise=process.env.SECURITY?await (await import('./phone-flow.mjs')).setup(ctx,p,env,worker,site,code):null
 p.setDefaultTimeout(22000)
 p.on('pageerror',e=>console.log(e.message.slice(0,200)))
 const button=name=>p.getByRole('button',{name,exact:true})
 const txt=t=>p.getByText(t,{exact:true})
 try{
   await p.goto(root+'/#settings')
   await p.getByLabel('Codice di abbinamento').fill('0'.repeat(32))
   await button('Collega al Mac').click()
   await p.getByText(/Codice non riconosciuto/).waitFor()
   await p.getByLabel('Codice di abbinamento').fill(code)
   await button('Collega al Mac').click()
   await p.getByText(/Sincronizzato con il Mac/).waitFor()
   await p.screenshot({path:'/tmp/at-paired.png'})
   console.log('Abbinamento e decifratura riusciti')
   await p.locator('.dock').getByText('Osservati').click()
   await txt('Prova dal Mac').first().waitFor()
   await button('Cerca').click()
   await p.locator('dialog input').fill('BTC')
   await p.locator('dialog .instrument').first().click()
   await button('Osserva').click()
   await p.locator('dialog textarea').fill('Verifica iPhone')
   await button('Salva nella lista').click()
   await p.locator('dialog textarea').waitFor({state:'detached'})
   await p.keyboard.press('Escape')
   assert.equal((await mac('home')).prefs.watch.BTC,'Verifica iPhone')
   await txt('Verifica iPhone').first().waitFor()
   console.log('iPhone > Mac > iPhone confermato')
   await ctx.setOffline(true)
   await p.reload({waitUntil:'domcontentloaded'})
   await txt('Verifica iPhone').first().waitFor()
   await ctx.setOffline(false)
   await button('Trasferimento e impostazioni').click()
   await txt('Mac collegato').waitFor()
   await button('Sincronizza').click()
   await p.getByText(/Sincronizzato con il Mac/).first().waitFor()
   console.log('Riapertura senza rete, riconnessione OK')
   if(exercise)await exercise()
   await button('Scollega iPhone').click()
   await button('Conferma e scollega').click()
   await button('Collega al Mac').waitFor()
   await p.locator('.dock').getByText('Osservati').click()
   await p.waitForTimeout(600)
   assert.equal(await txt('Verifica iPhone').count(),0)
   console.log('Archivio locale separato OK')
 }catch(e){console.log((await p.locator('body').innerText()).slice(0,720));throw e}
}finally{
 clearInterval(interval)
 if(browser)await browser.close()
 if(server)server.close()
 child.kill()
 await delay(700)
 await rm(folder,{recursive:true,force:true})
}
