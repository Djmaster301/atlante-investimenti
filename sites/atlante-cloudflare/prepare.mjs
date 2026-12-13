import {mkdir,readFile,copyFile,writeFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import sharp from 'sharp'
await mkdir('public/runtime',{recursive:true})
for (let name of ['pyodide.mjs','pyodide.asm.mjs','pyodide.asm.wasm','python_stdlib.zip','pyodide-lock.json']) {
 await copyFile('node_modules/pyodide/'+name,'public/runtime/'+name)
}
const svg=(await readFile('public/mark.svg','utf8')).replace('rx="12"','rx="0"')
for(const d of [180,192,512]) await sharp(Buffer.from(svg)).resize(d,d).png().toFile('public/icon-'+d+'.png')
execFileSync('python3',['bundle.py'],{stdio:'inherit'})
