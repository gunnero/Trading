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
  window.addEventListener('online',resume);
  window.addEventListener('opening-bell:session-restored',resume);
  document.addEventListener('visibilitychange',cancel);
  return ()=>{
    cancel();
    window.removeEventListener('online',resume);
    window.removeEventListener('opening-bell:session-restored',resume);
    document.removeEventListener('visibilitychange',cancel);
  };
}
