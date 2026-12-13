import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import worker,{environment,token} from './local-worker.mjs'
const env=environment(token().slice(0,32),token())
const checkRemote=process.env.TEST_WRANGLER==='1'
const root=checkRemote?'http://127.0.0.1:18831':'https://example.test'
if(checkRemote){
  const {readFileSync}=await import('node:fs')
  Object.assign(env,JSON.parse(readFileSync('.wrangler/fixture.json')))
}
const service={Authorization:'Bearer '+env.macToken,'X-Atlante-Channel':env.channel}
const phone={Authorization:'Bearer '+env.phone,'X-Atlante-Channel':env.channel}
const call=(method,path,auth={},extra={},body)=>{
  const req=new Request(root+'/sync/'+path,{method,headers:{'Content-Type':'application/octet-stream',...auth,...extra},body,redirect:'error'})
  return checkRemote?fetch(req):worker.fetch(req,env)
}
const expect=async(r,code=200)=>{const a=await r;assert.equal(a.status,code,a.url+' HTTP '+a.status);return a}
const version=token().slice(0,32),id=token().slice(0,32)
const bytes=randomBytes(2100571),blob=randomBytes(100)
const v={'X-Atlante-Version':version},i={'X-Atlante-Id':id}
for(const headers of [{},{'X-Atlante-Channel':env.channel},{...phone,Authorization:'Bearer '+token()},{...phone,'X-Atlante-Channel':token()},{...service,Origin:'https://other.invalid'},{...phone,'Sec-Fetch-Site':'cross-site'}]){
  await expect(call('GET','status',headers),403)
}
await expect(call('GET','status?other=1',phone),403)
await expect(call('GET','status',phone))
await expect(call('PUT','snapshot',phone,v,blob),403)
await expect(call('PUT','snapshot',service,v,bytes))
await expect(call('PUT','pulse',service))
await expect(call('GET','snapshot',phone,{'X-Atlante-Version':id}),409)
assert.deepEqual(Buffer.from(await (await expect(call('GET','snapshot',phone,v))).arrayBuffer()),bytes)
await expect(call('PUT','pending',service,{...v,...i},blob),403)
await expect(call('PUT','pending',phone,{...v,...i},blob))
await expect(call('PUT','pending',phone,{...v,...i},blob),409)
await expect(call('DELETE','pending',phone,i),403)
await expect(call('GET','pending',service,i))
await expect(call('DELETE','pending',service,i))
const pushState={id:null,publicKey:'B'+'s'.repeat(86),at:Date.now(),state:'idle',lastSent:null,testAt:null}
const sender={'Content-Type':'application/json'}
await expect(call('GET','push',service),204)
await expect(call('PUT','push-state',phone,sender,JSON.stringify(pushState)),403)
await expect(call('PUT','push-state',service,sender,JSON.stringify(pushState)))
await expect(call('PUT','push',service,i,blob),403)
await expect(call('PUT','push',phone,i,blob))
await expect(call('PUT','push',phone,i,blob),409)
await expect(call('PUT','push-state',service,sender,JSON.stringify({...pushState,id,state:'ready'})))
assert.equal((await (await call('GET','push-state',phone)).json()).currentId,id)
await expect(call('PUT','push',phone,{'X-Atlante-Id':version,'X-Atlante-Previous':id},blob))
await expect(call('DELETE','push',phone,i),409)
await expect(call('DELETE','push',phone,{'X-Atlante-Id':version}))
console.log('OK · public isolation, service and phone permissions, encrypted bytes, SQLite chunks, versioning, push')
