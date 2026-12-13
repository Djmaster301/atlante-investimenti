import {DatabaseSync} from 'node:sqlite'
import {createHash,randomBytes} from 'node:crypto'
import worker,{AtlanteRelay} from '../worker/index.js'
export const sha=s=>createHash('sha256').update(s).digest('hex')
export const token=()=>randomBytes(32).toString('hex')
export function environment(code,macToken){
  const db=new DatabaseSync(':memory:')
  const channel=sha('atlante-channel:'+code)
  const phone=sha(Buffer.from(sha('atlante-key:'+code),'hex'))
  const relay=new AtlanteRelay({storage:{
    sql:{exec(q,...args){
      const rows=db.prepare(q).all(...args.map(a=>a instanceof ArrayBuffer?new Uint8Array(a):a))
      return Object.assign(rows,{toArray:()=>rows})
    }},
    transactionSync(fn){
      db.exec('BEGIN')
      try{const response=fn();db.exec('COMMIT');return response}
      catch(e){db.exec('ROLLBACK');throw e}
    }
  }})
  return {MAC_VERIFY:sha(channel+':'+macToken),PHONE_VERIFY:sha(channel+':'+phone),
    RELAY:{get:()=>relay,idFromName:n=>n},macToken,phone,channel}
}
export default {async fetch(r,env){
  if(r.body&&!r.headers.has('content-length'))r.headers.set('content-length',String((await r.clone().arrayBuffer()).byteLength))
  return worker.fetch(r,env)
}}
