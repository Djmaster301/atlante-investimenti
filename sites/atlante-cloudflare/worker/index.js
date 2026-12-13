// The public site has no user identity. Authenticate before touching storage.
// This Worker contains the two credential verifiers, never the encryption key.
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}
const json=(value,status=200)=>Response.json(value,{status,headers})
const fail=status=>json({ok:false},status)
const ok=()=>json({ok:true})
const hex=s=>typeof s==='string'&&/^[0-9a-f]{32}$/.test(s)
const hash=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)
const macOnly=new Set(['PUT /sync/snapshot','GET /sync/pending','DELETE /sync/pending','PUT /sync/pulse','PUT /sync/push-state'])
const phoneOnly=new Set(['PUT /sync/pending','PUT /sync/push','DELETE /sync/push'])
const shared=new Set(['GET /sync/status','GET /sync/snapshot','GET /sync/push-state','GET /sync/push'])
const limits={'PUT /sync/snapshot':32*1024*1024,'PUT /sync/pending':2900000,'PUT /sync/push':32768,'PUT /sync/push-state':1500}
const encode=s=>new TextEncoder().encode(s)
async function authorize(request,env){
  const h=request.headers,channel=h.get('X-Atlante-Channel'),auth=h.get('Authorization')
  const url=new URL(request.url)
  if(url.search||!hash(channel)||!/^Bearer [a-f0-9]{64}$/.test(auth||''))return null
  if(h.has('Origin')&&h.get('Origin')!==url.origin)return null
  if(h.has('Sec-Fetch-Site')&&!['same-origin','none'].includes(h.get('Sec-Fetch-Site')))return null
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',encode(channel+':'+auth.slice(7))))
  const check=value=>{
    if(!hash(value))return false
    const expected=Uint8Array.from(value.match(/../g),s=>parseInt(s,16))
    if(crypto.subtle.timingSafeEqual)return crypto.subtle.timingSafeEqual(digest,expected)
    return digest.reduce((diff,b,i)=>diff|(b^expected[i]),0)===0
  }
  if(check(env.MAC_VERIFY))return 'mac'
  if(check(env.PHONE_VERIFY))return 'phone'
  return null
}
export default {
  async fetch(request,env){
    const url=new URL(request.url)
    if(!url.pathname.startsWith('/sync/'))return fail(404)
    const role=await authorize(request,env)
    if(!role)return fail(403)
    const action=request.method+' '+url.pathname
    if(!shared.has(action)&&!(role==='mac'?macOnly:phoneOnly).has(action))return fail(403)
    const max=limits[action]||0, n=Number(request.headers.get('content-length')||0)
    if(!Number.isSafeInteger(n)||n<0||n>max)return fail(413)
    if(max&&!n)return fail(411)
    const forwarded=new Headers()
    for(const name of ['Content-Type','X-Atlante-Id','X-Atlante-Version','X-Atlante-Previous']){
      const value=request.headers.get(name)
      if(value!=null)forwarded.set(name,value)
    }
    try{
      const relay=env.RELAY.get(env.RELAY.idFromName('primary'))
      return await relay.fetch(new Request(url,{method:request.method,headers:forwarded,body:max?request.body:null,duplex:'half'}))
    }catch{return fail(503)}
  }
}

// A single, private Durable Object serializes the one Mac and its paired devices.
// All checks and writes below run synchronously in the same SQLite transaction.
export class AtlanteRelay {
  constructor(ctx){
    this.storage=ctx.storage
    this.sql=ctx.storage.sql
    this.sql.exec('CREATE TABLE IF NOT EXISTS meta (name TEXT PRIMARY KEY, ref TEXT, stamp INTEGER, size INTEGER)')
    this.sql.exec('CREATE TABLE IF NOT EXISTS chunks (name TEXT, seq INTEGER, bytes BLOB NOT NULL, PRIMARY KEY(name,seq))')
  }
  head(name){return this.sql.exec('SELECT ref,stamp,size FROM meta WHERE name=?',name).toArray()[0]}
  write(name,ref,body){
    const size=body?.byteLength||0
    this.sql.exec('INSERT OR REPLACE INTO meta VALUES(?,?,?,?)',name,ref,Date.now(),size)
    if(!size)return ok()
    this.sql.exec('DELETE FROM chunks WHERE name=?',name)
    const unit=512*1024
    for(let i=0;i<size;i+=unit){
      this.sql.exec('INSERT INTO chunks VALUES(?,?,?)',name,i/unit,body.slice(i,i+unit))
    }
    return ok()
  }
  read(name,row){
    const data=new Uint8Array(row.size)
    let offset=0
    for(const {bytes} of this.sql.exec('SELECT bytes FROM chunks WHERE name=? ORDER BY seq',name)){
      data.set(new Uint8Array(bytes),offset);offset+=bytes.byteLength
    }
    if(offset!==data.length)throw Error('Incomplete value')
    return data
  }
  load(name,id){
    const row=this.head(name)
    if(!row)return name==='push'?new Response(null,{status:204,headers}):fail(404)
    if(name!=='push'&&row.ref!==id)return fail(409)
    return new Response(this.read(name,row),{headers:{...headers,'Content-Type':'application/octet-stream','X-Atlante-Id':row.ref}})
  }
  remove(name,id){
    const row=this.head(name)
    if(name==='push'&&!row)return ok()
    if(!hex(id)||row?.ref!==id)return fail(409)
    this.sql.exec('DELETE FROM chunks WHERE name=?',name)
    this.sql.exec('DELETE FROM meta WHERE name=?',name)
    return ok()
  }
  async fetch(request){
    const action=request.method+' '+new URL(request.url).pathname
    const max=limits[action]||0, h=request.headers
    const body=max?await request.arrayBuffer():null
    if(max){
      const state=action==='PUT /sync/push-state'
      if(body.byteLength>max||body.byteLength<(state?1:29))return fail(413)
      if(h.get('content-type')?.split(';')[0]!== (state?'application/json':'application/octet-stream'))return fail(415)
    }
    return this.storage.transactionSync(()=>this.handle(action,h,body))
  }
  handle(action,h,body){
    const id=h.get('X-Atlante-Id'),version=h.get('X-Atlante-Version')
    switch(action){
      case 'GET /sync/status':{
        const s=this.head('snapshot'),p=this.head('pending'),beat=this.head('pulse')
        return json({version:s?.ref??null,pending:p?.ref??null,seen:Math.max(s?.stamp||0,beat?.stamp||0)})
      }
      case 'PUT /sync/pulse':return this.write('pulse',null)
      case 'GET /sync/snapshot':return this.load('snapshot',version)
      case 'PUT /sync/snapshot':return hex(version)?this.write('snapshot',version,body):fail(400)
      case 'GET /sync/pending':return this.load('pending',id)
      case 'DELETE /sync/pending':return this.remove('pending',id)
      case 'PUT /sync/pending':
        if(!hex(version)||!hex(id)||this.head('snapshot')?.ref!==version||this.head('pending'))return fail(409)
        return this.write('pending',id,body)
      case 'GET /sync/push':return this.load('push')
      case 'PUT /sync/push':{
        const old=this.head('push')?.ref??null
        if(!hex(id))return fail(400)
        if(!this.head('push-state')||old!==h.get('X-Atlante-Previous')||old===id)return fail(409)
        return this.write('push',id,body)
      }
      case 'DELETE /sync/push':return this.remove('push',id)
      case 'PUT /sync/push-state':{
        let s
        try{s=JSON.parse(new TextDecoder().decode(body))}catch{return fail(400)}
        if(!s||!(s.id===null||hex(s.id))||!/^B[A-Za-z0-9_-]{86}$/.test(s.publicKey)||
          !['ready','idle','sent','expired','error'].includes(s.state)||!Number.isSafeInteger(s.at)||
          ![s.lastSent,s.testAt].every(t=>t===null||Number.isSafeInteger(t)))return fail(400)
        if((this.head('push')?.ref??null)!==s.id)return fail(409)
        const {id:ref,publicKey,state,at,lastSent,testAt}=s
        return this.write('push-state',ref,encode(JSON.stringify({id:ref,publicKey,state,at,lastSent,testAt})).buffer)
      }
      case 'GET /sync/push-state':{
        const r=this.head('push-state'),currentId=this.head('push')?.ref??null
        if(!r)return json({publicKey:null,currentId,state:'offline'})
        const s=JSON.parse(new TextDecoder().decode(this.read('push-state',r)))
        if(currentId!==r.ref)return json({currentId,publicKey:s.publicKey,at:s.at,state:currentId?'pending':'idle'})
        return json({...s,currentId})
      }
      default:return fail(404)
    }
  }
}
