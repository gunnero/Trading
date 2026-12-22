import {onReconnect} from './reconnect.js';
// Sleep while hidden. Keep the original deadline on a quick tab switch,
// but refresh immediately if a new minute started or a scan was interrupted.
// Live quotes, authentication and broker subscriptions have their own timers.
export function visiblePoll(load,interval,canReuse=()=>true){
  let timer,started,paused=document.hidden;
  function run(){
    clearTimeout(timer);
    if(document.hidden)return;
    started=Date.now();
    void load();
    timer=setTimeout(run,interval);
  }
  function change(){
    clearTimeout(timer);
    if(document.hidden){paused=true;return;}
    const now=Date.now(),elapsed=now-started;
    const current=paused&&interval>=60000&&elapsed>=0&&elapsed<interval&&
      Math.floor(now/60000)===Math.floor(started/60000)&&canReuse();
    paused=false;
    if(current)timer=setTimeout(run,interval-elapsed);
    else run();
  }
  const disconnect=onReconnect(run,()=>{started=undefined;});
  run();
  document.addEventListener('visibilitychange',change);
  return ()=>{disconnect();clearTimeout(timer);document.removeEventListener('visibilitychange',change);};
}
