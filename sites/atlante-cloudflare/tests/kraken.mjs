import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const b=await chromium.launch({channel:'chrome',headless:true})
const p=await b.newPage({viewport:{width:393,height:852},isMobile:true,hasTouch:true,locale:'it-IT'})
let n=0
p.on('request',r=>{if(r.url().includes('api.kraken.com')){
 assert.equal(r.method(),'GET')
 assert.match(r.url(),/^https:\/\/api\.kraken\.com\/0\/public\/OHLC\?pair=[A-Z0-9]+EUR&interval=1440$/)
 n++
}})
try{
 await p.goto('http://127.0.0.1:18810/#settings')
 await p.getByRole('button',{name:'Aggiorna cripto'}).click()
 await p.locator('.phone-transfers .note').filter({hasText:/Serie verificate|Kraken non raggiungibile|Nessuna quotazione|interrotto/}).waitFor({timeout:95000})
 console.log(n,await p.locator('.phone-transfers .note').innerText())
 assert.equal(n,21)
}finally{await b.close()}
