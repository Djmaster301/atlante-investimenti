import {chromium,webkit} from 'playwright-core'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
const apple=!!process.env.WEBKIT
const b=apple?await webkit.launch({headless:true}):await chromium.launch({channel:'chrome',headless:true})
const url=process.env.MOBILE_URL||'http://127.0.0.1:18810/'
const c=await b.newContext({viewport:{width:393,height:852},deviceScaleFactor:1,isMobile:true,hasTouch:true,locale:'it-IT',acceptDownloads:true})
const p=await c.newPage()
const errors=[]
p.setDefaultTimeout(11000)
p.on('pageerror',err=>{errors.push(err.message);console.log('Page error',err.message.slice(0,200))})
p.on('console',msg=>{if(msg.type()==='error')console.log('console',msg.text().slice(0,220))})
p.on('requestfailed',r=>{if(r.url()!==url)console.log('failed',r.url(),r.failure()?.errorText)})
const shot=async label=>p.screenshot({path:'/tmp/at-'+(apple?'apple-':'')+label+'.png'})
const text=t=>p.getByText(t,{exact:true})
const btn=t=>p.getByRole('button',{name:t,exact:true})
const go=async path=>{await p.evaluate(path=>location.hash=path,path);await p.waitForTimeout(330)}
try{
 await p.goto(url)
 await p.locator('.dock').waitFor({timeout:30000})
 await text('Disponibile offline').waitFor({timeout:20000})
 await p.waitForTimeout(500)
 await shot('home')
 console.log('Initial load ok')
 await btn('Installa').click()
 await p.locator('dialog').waitFor()
 await shot('install')
 await p.keyboard.press('Escape')
 for (const w of [393,320,430,768]){
   await p.setViewportSize({width:w,height:844})
   for(const path of ['scanner','watch','brief','news','portfolio','settings','calendar','alerts','compare','lab','diary','home']){
     await go(path)
     assert(await p.locator('header h1').count(),path)
     const [width,overflow]=await p.evaluate(()=>[document.documentElement.scrollWidth,
      [...document.querySelectorAll('main *')].filter(el=>el.getBoundingClientRect().right>innerWidth+2 && !el.closest('.tablewrap, .chips')).map(el=>el.className?.toString()?.slice(0,32)||el.tagName).slice(0,10)])
     if(width>w+1){console.log('Overflow',w,path,width,overflow);errors.push('overflow '+w+' '+path)}
     if((w===393||w===320)&&['settings','portfolio','scanner','lab','brief','home'].includes(path))await shot(path+w)
   }
   console.log(w,'checked 12 sections')
 }
 await p.setViewportSize({width:393,height:852})
 await btn('Cerca').click()
 await p.locator('dialog input').fill('BTC')
 await p.locator('dialog .instrument').first().click()
 await text('Comitato di analisi').waitFor()
 await shot('btc')
 await p.getByLabel('Storico analisi').selectOption({label:await p.locator('option[value="sample-BTC"]').textContent()})
 await text('Esempio storico ·').waitFor()
 await btn('Osserva').click()
 await p.locator('dialog textarea').fill('Verifica offline sul telefono')
 await btn('Salva nella lista').click()
 await p.locator('dialog textarea').waitFor({state:'detached'})
 await p.keyboard.press('Escape')
 await p.locator('.dock').getByText('Osservati').click()
 await text('Verifica offline sul telefono').first().waitFor()
 console.log('Watch saved')
 await btn('Trasferimento e impostazioni').click()
 const [d]=await Promise.all([p.waitForEvent('download'),btn('Esporta ZIP').click()])
 const file=await readFile(await d.path())
 assert(file.length>100000)
 const upload=p.getByLabel('Seleziona backup ZIP')
 await upload.setInputFiles({name:'invalid.zip',mimeType:'application/zip',buffer:Buffer.from('bad')})
 await p.getByText(/Backup non valido/).waitFor()
 await upload.setInputFiles({name:'test.zip',mimeType:'application/zip',buffer:file})
 await text('Archivio verificato').waitFor()
 await p.getByLabel(/Tutto, inclusi/).check()
 assert(await btn('Sostituisci tutto').isDisabled())
 await p.getByLabel(/Solo mercati/).check()
 await shot('transfer')
 await btn('Importa mercati').click()
 await p.getByText(/Mercati importati/).waitFor({timeout:25000})
 console.log('ZIP validation and recovery ok')
 await p.locator('.dock').getByText('Oggi').click()
 await text('Disponibile offline').waitFor()
 await c.setOffline(true)
 await p.reload({waitUntil:'domcontentloaded'})
 await text('Senza connessione').waitFor({timeout:20000})
 await p.locator('.dock').getByText('Osservati').click()
 await text('Verifica offline sul telefono').first().waitFor()
 await shot('offline')
 console.log('Offline restart and persistence ok')
 assert.deepEqual(errors,[])
}catch(e){
 console.log('Fail',e.message.slice(0,800))
 console.log((await p.locator('body').innerText()).slice(0,680))
 await shot('failure')
 process.exitCode=1
}finally{await b.close()}
