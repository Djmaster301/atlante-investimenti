import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const b=await chromium.launch({channel:'chrome',headless:true})
const ctx=await b.newContext({viewport:{width:393,height:852},locale:'it-IT',isMobile:true,hasTouch:true})
const page=await ctx.newPage()
page.setDefaultTimeout(16000)
const cdp=await ctx.newCDPSession(page)
await cdp.send('WebAuthn.enable')
await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',ctap2Version:'ctap2_1',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,hasPrf:true,automaticPresenceSimulation:true}})
const btn=name=>page.getByRole('button',{name,exact:true})
const text=s=>page.getByText(s,{exact:true})
const errs=[]
page.on('pageerror',err=>errs.push(err.name+': '+err.message.slice(0,120)))
async function atRest(){
  return await page.evaluate(()=>new Promise((resolve,reject)=>{
    const req=indexedDB.open('atlante-device-v1',1)
    req.onsuccess=()=>{
      const db=req.result
      const t=db.transaction('files','readonly'),s=t.objectStore('files')
      const a=s.get('atlante.sqlite'),v=s.get('vault')
      t.oncomplete=()=>{db.close();resolve([!!v.result,a.result?.cipher instanceof ArrayBuffer,a.result instanceof Uint8Array])}
      t.onabort=reject
    }
  }))
}
try{
 await page.goto((process.env.MOBILE_URL||'http://localhost:18810/')+'#settings')
 await btn('Configura').first().waitFor({timeout:30000})
 await page.screenshot({path:'/tmp/at-features-settings.png'})
 await btn('Configura').first().click()
 const code=await page.locator('.rescue code').innerText()
 await page.getByLabel('Ho conservato il codice di recupero').check()
 await btn('Crea passkey').click()
 await btn('Conferma e proteggi').waitFor({timeout:8000})
 await btn('Conferma e proteggi').click()
 await btn('Sblocca con passkey').waitFor({timeout:15000})
 await page.screenshot({path:'/tmp/at-features-locked.png'})
 assert.deepEqual(await atRest(),[true,true,false])
 assert.equal(await page.locator('header').count(),0)
 await btn('Sblocca con passkey').click()
 await btn('Blocca adesso').waitFor()
 console.log('Protected, verified, unlocked via virtual platform passkey')
 await ctx.setOffline(true)
 await btn('Blocca adesso').click()
 await btn('Usa il codice di recupero').click()
 await page.locator('input[type=password]').fill('0'.repeat(32))
 await btn('Sblocca con il codice').click()
 await page.getByRole('alert').waitFor()
 assert.equal(await page.locator('header').count(),0)
 await page.locator('input[type=password]').fill(code)
 await btn('Sblocca con il codice').click()
 await ctx.setOffline(false)
 await btn('Gestisci').click()
 await page.getByLabel('Confermo di voler disattivare il blocco').check()
 await btn('Disattiva protezione').click()
 await btn('Configura').first().waitFor()
 assert.deepEqual(await atRest(),[false,false,true])
 console.log('Recovery, rejection, authenticated deactivation and storage checks passed')
 assert.deepEqual(errs,[])
}catch(e){
 console.log(e.message.slice(0,260),errs)
 console.log((await page.locator('[role="alert"]').allTextContents()).map(s=>s.slice(0,100)))
 process.exitCode=1
}finally{await b.close()}
