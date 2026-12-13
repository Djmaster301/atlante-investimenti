self.addEventListener('push',event=>{
  let test=false
  try{test=event.data.json().type==='test'}catch{}
  event.waitUntil(self.registration.showNotification('Atlante',{
    body:test?'Le notifiche funzionano su questo dispositivo.':'Hai nuovi avvisi da consultare.',
    icon:'/icon-192.png',badge:'/icon-192.png',tag:test?'atlante-test':'atlante-alert',
    data:{test}
  }))
})
self.addEventListener('notificationclick',event=>{
  event.notification.close()
  const page=event.notification.data?.test?'settings':'alerts'
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true})
    for(const client of windows){
      const url=new URL(client.url)
      if(url.origin!==self.location.origin||url.pathname!=='/')continue
      try{
        await client.focus()
        client.postMessage({type:'OPEN_FROM_NOTIFICATION',page})
        return
      }catch{}
    }
    await self.clients.openWindow('/#'+page)
  })())
})
self.addEventListener('message',e=>{
  if(e.data?.type==='ACTIVATE_UPDATE')e.waitUntil(self.skipWaiting())
})
