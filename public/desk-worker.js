// This worker has no fetch handler. Activate the new push handler for open
// tabs without reloading them. The server remains authoritative for display.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('push',event=>{
  event.waitUntil((async()=>{
    try{
      const data=event.data?.json()||{};
      const attempt=data.attempt;
      if(attempt!==undefined&&(typeof attempt!=='string'||!/^[a-f0-9-]{36}$/.test(attempt)))return;
      const options={credentials:'same-origin',cache:'no-store',redirect:'error'};
      const response=await fetch('/api/alerts/push/display',{
        ...options,headers:attempt?{'X-Desk-Delivery':attempt}:{},signal:AbortSignal.timeout(5000),
      });
      if(!response.ok)return;
      const {show,test,csrf}=await response.json();
      // A visible tab must never silence an authorized userVisibleOnly push.
      // Only fixed, locally defined text can appear on the lock screen.
      let browser='suppressed';
      if(show===true){
        try{
          await self.registration.showNotification('Trading Desk',{
            body:test===true?'Test notification. No action needed.':'Open your desk to review a new alert.',
            tag:test===true?'desk-background-test':'desk-background',silent:true,
          });
          browser='shown';
        }catch{browser='blocked';}
      }
      if(attempt&&csrf)await fetch('/api/alerts/push',{
        ...options,method:'POST',signal:AbortSignal.timeout(4000),
        headers:{'X-CSRF-Token':csrf,'Content-Type':'application/json'},
        body:JSON.stringify({action:'receipt',attempt,browser}),
      });
    }catch{/* A missing authorization response must not reveal an alert. */}
  })());
});

self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(tabs=>{
    const desk=tabs.find(tab=>new URL(tab.url).pathname==='/');
    return desk?desk.focus():self.clients.openWindow(event.notification.tag==='desk-background-test'?'/':'/#ask/alerts');
  }));
});
