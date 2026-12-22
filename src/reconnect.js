// Resume reads only. Saves and trading actions keep their own confirmation paths.
export function onReconnect(refresh){
  if(typeof window==='undefined')return ()=>{};
  let timer,waiting=false;
  function resume(){
    waiting=true;
    if(document.hidden)return;
    clearTimeout(timer);
    timer=setTimeout(()=>{
      if(!document.hidden){waiting=false;refresh();}
    },150);
  }
  function visible(){
    if(waiting&&!document.hidden)resume();
  }
  window.addEventListener('online',resume);
  window.addEventListener('opening-bell:session-restored',resume);
  document.addEventListener('visibilitychange',visible);
  return ()=>{
    clearTimeout(timer);
    window.removeEventListener('online',resume);
    window.removeEventListener('opening-bell:session-restored',resume);
    document.removeEventListener('visibilitychange',visible);
  };
}
