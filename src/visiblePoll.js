import {onReconnect} from './reconnect.js';
export function sameScanMinute(started,now=Date.now()){
  return Number.isFinite(started)&&now>=started&&Math.floor(now/60000)===Math.floor(started/60000);
}
// Sleep while hidden. Keep the original deadline on a quick tab switch,
// but refresh immediately if a new minute started or a scan was interrupted.
// Live quotes, authentication and broker subscriptions have their own timers.
export function visiblePoll(load,interval,canReuse=()=>true,previousStart){
  let timer,started=previousStart,paused=document.hidden||previousStart!==undefined;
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
    const current=paused&&interval>=60000&&sameScanMinute(started,now)&&canReuse();
    paused=false;
    if(current)timer=setTimeout(run,interval-elapsed);
    else run();
  }
  const disconnect=onReconnect(run,()=>{started=undefined;});
  change();
  document.addEventListener('visibilitychange',change);
  return ()=>{disconnect();clearTimeout(timer);document.removeEventListener('visibilitychange',change);};
}
