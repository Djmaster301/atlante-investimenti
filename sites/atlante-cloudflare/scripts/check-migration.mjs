import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {createBridge} from '../../../atlante-sync/bridge.mjs'
import {SITE, MAC, keys, sha, unseal, fingerprint, idOK} from '../../../atlante-sync/protocol.mjs'
process.umask(0o077)
const root=path.join(os.homedir(),'Library/Application Support/AtlanteSync')
const phase=process.argv[2]
const read=(dir,file)=>JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'))
const dir=phase==='stage'?path.join(root,'cloudflare-stage'):root
const cfg=read(dir,'config.json')
const auth=keys(cfg)
const check=(condition,detail)=>{if(!condition)throw Error(detail)}
const timed=(url,options={})=>fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(60000)})
const request=async(route,phone=false,extra={},expected=200)=>{
 const headers={'X-Atlante-Channel':auth.channel,Authorization:'Bearer '+(phone?sha(auth.key):auth.token),...extra}
 if(phone)headers.Origin=SITE
 const r=await timed(SITE+'/sync/'+route,{headers})
 console.log(phone?'Phone':'Mac',route,r.status)
 check(r.status===expected,'Unexpected service response')
 check(r.headers.get('cache-control')?.includes('no-store'),'Unexpected cache policy')
 return r
}
async function liveMac(){
 const home=await timed(MAC+'/')
 const id=(await home.text()).match(/<meta\s+name=["']atlante["']\s+content=["']([\w-]{16,256})["']\s*\/?>/i)?.[1]
 check(!!id,'Local server unavailable')
 const a=await timed(MAC+'/api/archive',{headers:{'X-Atlante':id}})
 check(a.ok,'Mac is busy')
 return fingerprint(Buffer.from(await a.arrayBuffer()))
}
async function run(){
 check(phase==='stage'||phase==='active','Unknown verification')
 const initial=await (await request('status')).json()
 check(!initial.pending,'Unconfirmed request')
 if(phase==='stage'){
   check(cfg.code===read(root,'config.json').code,'Pairing code mismatch')
   const bridge=createBridge(cfg,dir,{fetchImpl:async(url,params)=>{
     if(url.startsWith(MAC+'/'))check(params.method==='GET','Read-only staging')
     if(url.includes('/sync/pending'))throw Error('Pending request')
     const r=await fetch(url,params)
     if(!r.ok)console.log('Stage response',params.method,new URL(url).pathname,r.status)
     return r
   }})
   await bridge.tick()
   const status=read(dir,'status.json')
   console.log('Transfer:',status.ok,status.detail)
   check(status.ok,'Transfer not ready')
 }
 const status=await (await request('status',true)).json()
 check(!status.pending&&idOK(status.version),'Missing first copy or new command pending')
 const snap=await request('snapshot',true,{'X-Atlante-Version':status.version})
 const bytes=Buffer.from(await snap.arrayBuffer())
 const plain=unseal(auth.key,'snapshot:'+status.version,bytes)
 const split=plain.indexOf(10)
 check(split>0&&split<8192,'Missing encrypted envelope')
 const ref=fingerprint(plain.subarray(split+1))
 const stored=read(dir,'bridge-state.json')
 check(stored.fingerprint===ref&&stored.version===status.version,'State mismatch')
 check(await liveMac()===ref,'Mac archive has changed')
 console.log('Mac and decrypted Cloudflare copy match, authenticated and validated')
 await request('pending',true,{},403)
 await request('status',false,{Authorization:'Bearer '+'0'.repeat(64)},403)
 if(phase==='active'){
   const push=await (await request('push-state',true)).json()
   check(!!push.publicKey&&Date.now()-push.at<300000,'Push service not ready')
   console.log('Notification service:',push.state,'subscription',!!push.currentId)
 }
}
run().catch(e=>{console.error('Check failed:',e.message.slice(0,120),e.cause?.code||'');process.exitCode=1})
