import {loadPyodide} from 'pyodide'
import {readFile,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
try{
 const py=await loadPyodide()
 const folder=process.argv[2]
 py.FS.mkdirTree('/atlante')
 py.unpackArchive(new Uint8Array(await readFile('./public/runtime/engine.zip')),'zip',{extractDir:'/atlante'})
 py.FS.writeFile('/atlante/transfer.zip',new Uint8Array(await readFile(folder+'/transfer.zip')))
 py.runPython("import sys;sys.path.insert(0,'/atlante');import phone;phone.init()")
 const proc=py.globals.get('phone').run
 function api(k,v={}){return JSON.parse(proc(k,JSON.stringify(v)))}
 const meta=api('inspect')
 assert.equal(meta.entries,1)
 api('restore',{mode:'full',signature:meta.signature})
 const d=api('home')
 assert.equal(d.portfolio.value,732)
 assert.equal(d.prefs.watch.BTC,'Test Mac')
 api('movements',{entries:[{type:'deposit',amount:7,date:d.serverDate}]})
 api('archive')
 await writeFile(folder+'/export.bin',py.FS.readFile('/atlante/export.bin'))
}catch(e){console.error(e.message.slice(-1500));process.exitCode=1}
