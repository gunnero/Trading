// No fetch interception, private response cache or automatic page reload.
// Push data is a generic signal only. Recheck revocation, expiry, quiet hours
// and freshness with the desk before displaying a fixed same-origin notice.
self.addEventListener('push',event=>{
  event.waitUntil((async()=>{
    try{
      const response=await fetch('/api/alerts/push/display',{
        credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000),
      });
      if(!response.ok)return;
      const {show,foreground}=await response.json();
      if(show!==true)return;
      if(foreground){
        const tabs=await self.clients.matchAll({type:'window',includeUncontrolled:true});
        if(tabs.some(tab=>tab.visibilityState==='visible'))return;
      }
      await self.registration.showNotification('Trading Desk',{
        body:'Open your desk to review a new alert.',tag:'desk-background',silent:true,
      });
    }catch{/* Never reveal a notice without a current authorization check. */}
  })());
});

self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(tabs=>{
    const desk=tabs.find(tab=>new URL(tab.url).pathname==='/');
    return desk?desk.focus():self.clients.openWindow('/#ask/alerts');
  }));
});
