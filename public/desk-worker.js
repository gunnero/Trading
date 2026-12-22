// Notification clicks only. No interception, private response caching or forced reload.
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(tabs=>{
    const desk=tabs.find(tab=>new URL(tab.url).pathname==='/');
    return desk?desk.focus():self.clients.openWindow('/#ask/alerts');
  }));
});
