// Only idempotent reads subscribe. Their visibility handlers resume paused
// work, so invalidate the old deadline without scheduling a second refresh.
export function onReconnect(refresh,invalidate){
  if(typeof window==='undefined')return ()=>{};
  let timer;
  function cancel(){clearTimeout(timer);}
  function resume(){
    cancel();
    invalidate();
    if(!document.hidden)timer=setTimeout(()=>{if(!document.hidden)refresh();},150);
  }
  // A back/forward cache restore can arrive with or without a separate
  // visibility event. Invalidate before freezing and coalesce both orders.
  let returned=false;
  function visibility(){
    cancel();
    returned=!document.hidden;
  }
  function freeze(event){
    if(!event.persisted)return;
    cancel();returned=false;invalidate();
  }
  function restore(event){
    if(!event.persisted)return;
    if(!returned)resume();
    returned=false;
  }
  window.addEventListener('pagehide',freeze);
  window.addEventListener('pageshow',restore);
  window.addEventListener('online',resume);
  window.addEventListener('opening-bell:session-restored',resume);
  document.addEventListener('visibilitychange',visibility);
  return ()=>{
    cancel();
    window.removeEventListener('online',resume);
    window.removeEventListener('opening-bell:session-restored',resume);
    window.removeEventListener('pagehide',freeze);
    window.removeEventListener('pageshow',restore);
    document.removeEventListener('visibilitychange',visibility);
  };
}
