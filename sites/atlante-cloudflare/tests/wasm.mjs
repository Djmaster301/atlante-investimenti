import {loadPyodide} from 'pyodide'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
try{
console.time('boot')
const py=await loadPyodide()
py.FS.mkdirTree('/atlante')
py.unpackArchive(new Uint8Array(await readFile('./public/runtime/engine.zip')),'zip',{extractDir:'/atlante'})
py.runPython("import sys;sys.path.insert(0,'/atlante');import phone;phone.init()")
console.timeEnd('boot')
const process=py.globals.get('phone').run
function api(path,body={}){
 console.time(path);const val=JSON.parse(process(path,JSON.stringify(body)));console.timeEnd(path);return val
}
const d=api('home')
console.log('Assets',d.assets.length,'Kraken',api('market-list').length,'Ledger',d.portfolio.value)
assert.equal(d.assets.length,252)
assert.equal(api('asset/BTC').analysis.roles.length,7)
api('prefs',{watch:{BTC:'Prova'}})
api('archive')
py.FS.writeFile('/atlante/transfer.zip',py.FS.readFile('/atlante/export.bin'))
const {signature}=api('inspect')
api('prefs',{watch:{ETH:'Nuova tesi'}})
api('movements',{entries:[{date:d.serverDate,type:'deposit',amount:1200}]})
api('restore',{mode:'markets',signature})
const retained=api('home')
assert.equal(retained.prefs.watch.ETH,'Nuova tesi')
assert.equal(retained.portfolio.value,1200)
api('restore',{mode:'full',signature})
assert.equal(api('home').prefs.watch.BTC,'Prova')
assert(api('verify').ok)
api('lab/backtest',{days:365})
console.log('ok')
}catch(e){console.error(e.message.slice(-2300));process.exitCode=1}
