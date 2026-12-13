import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
import assert from 'node:assert/strict'
const events={},sent=[],windows=[],open=[],messages=[]
let activation=0,closed=0
const self={
  location:{origin:'https://test.example'},
  addEventListener:(name,fn)=>{events[name]=fn},
  registration:{showNotification:async(name,content)=>sent.push({name,content})},
  clients:{matchAll:async()=>windows,openWindow:async url=>open.push(url)},
  skipWaiting:async()=>{activation++}
}
vm.runInNewContext(await readFile('dist/client/sw.js','utf8'),{self,URL})
function fire(type,event){
  let promise
  events[type]({...event,waitUntil:p=>{promise=p}})
  return promise
}
await fire('push',{data:{json:()=>({type:'alert',private:'confidential'})}})
assert.equal(sent[0].name,'Atlante')
assert(!JSON.stringify(sent[0]).includes('confidential'))
const click=()=>fire('notificationclick',{notification:{data:sent.at(-1).content.data,close:()=>closed++}})
await click()
assert.equal(open[0],'/#alerts')
windows.push({url:'https://other.invalid/',focus:()=>assert.fail()},{url:self.location.origin+'/#home',focus:async()=>{},postMessage:m=>messages.push(m)})
await fire('push',{data:{json:()=>({type:'test'})}})
await click()
assert.equal(messages[0].page,'settings')
assert.equal(closed,2)
await fire('push',{})
assert.equal(sent.length,3)
await fire('message',{data:{type:'other'}})
assert.equal(activation,0)
await fire('message',{data:{type:'ACTIVATE_UPDATE'}})
assert.equal(activation,1)
console.log('SW generic notifications, app focus, routing and explicit update verified')
