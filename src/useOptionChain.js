import {flushSync} from 'react-dom';
import {chainClock} from './data/option-chain.mjs';
import {onReconnect} from './reconnect.js';
import {useEffect,useState} from 'react';
import {marketRead} from './market-read';
import {apiFetch} from './auth-client';

export async function optionRequest(path,signal,input){
  const options={signal:AbortSignal.any([signal,AbortSignal.timeout(32000)])};
  if(!input&&path.startsWith('pins?'))return marketRead('/api/options/'+path,options);
  const response=await apiFetch('/api/options/'+path,{...options,
    ...(input&&{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)})});
  if(!input&&response.status>=500)throw Object.assign(Error('Options service unavailable.'),{transient:true});
  const data=await response.json();
  if(!response.ok)throw Error(data.message||'Options data unavailable.');
  return data;
}

export function useOptions(path,refresh,ms,claim=false){
  const key=path+'|'+refresh;
  const [state,set]=useState({});
  useEffect(()=>{
    if(!path){set({});return;}
    const life=new AbortController();
    let current,first=true,timer,due=0,lastRead=0;
    // Fence requests started before the tab was hidden. Commit the cached
    // state before Safari can freeze the page and restore its previous paint.
    function suspend(){
      clearTimeout(timer);
      if(!claim)return;
      current?.abort();
      current=null;
      lastRead=0;
      flushSync(()=>set(previous=>{
        const last=previous.data;
        if(previous.key!==key||last?.status!=='ready'||last.cached||!last.contracts?.length)return previous;
        return {key,path,data:{...last,status:'loading',checking:true,cached:true,stock:null,
          contracts:last.contracts.map(row=>({...row,cached:true}))}};
      }));
    }
    function freeze(event){if(event.persisted)suspend();}
    function focus(){
      // Switching apps need not hide a window on a second desktop. Leave a
      // continuously updating visible feed alone.
      if(document.hidden||!lastRead||Date.now()-lastRead<=15000)return;
      suspend();
      void load();
    }
    async function load(){
      if(document.hidden||current||life.signal.aborted)return;
      const request=new AbortController();
      current=request;
      clearTimeout(timer);
      const started=performance.now();
      let next,interrupted=false;
      try{
        next=await optionRequest(path+(first&&claim?'&select=1':''),request.signal);
        first=false;
      }catch(error){interrupted=!error.auth&&(error instanceof TypeError||error.name==='TimeoutError'||error.transient);next={status:'error',message:error.message};}
      if(life.signal.aborted||request.signal.aborted)return;
      current=null;
      if(document.hidden)return;
      const received=Date.now(),roundTrip=Math.round(performance.now()-started);
      lastRead=received;
      if(claim&&(next.status==='offline'||next.status==='loading')&&next.serverTime!==undefined){
        const at=next.serverTime;
        if(!Number.isSafeInteger(at)||!Number.isFinite(new Date(at).getTime())||
           chainClock(at,next.symbol).today!==next.clock?.today){
          next={status:'error',message:'Could not verify the chain timestamp.'};
        }
      }
      set(previous=>{
        const last=previous.data;
        const health=claim?{roundTrip,received,
          lastReady:next.status==='ready'&&next.contracts?.length&&!next.cached?received:
            previous.path===path?last?.health?.lastReady:null}:null;
        // TWS can report offline (clock only) before rebuilding its idle
        // window (loading with listing). Keep only this exact request's rows.
        if(claim&&previous.key===key&&last?.contracts?.length){
          const offline=next.status==='offline'&&(!next.symbol||last.symbol===next.symbol)&&
            (!next.listing||last.listing===next.listing)&&(!next.expiry||next.expiry===last.expiry);
          const loading=next.status==='loading'&&last.symbol===next.symbol&&last.listing===next.listing&&
            (!next.expiry||next.expiry===last.expiry);
          const clock=interrupted?last.clock:next.clock;
          const current=chainClock(received,last.symbol);
          if((interrupted||offline||loading)&&clock?.today===current.today&&clock.first===current.first&&
             last.clock?.today===current.today&&last.expiry>=current.first){
            return {key,path,data:{...last,checking:false,health,clock,serverTime:next.serverTime??last.serverTime,
              status:offline?'offline':'loading',message:next.message,code:next.code,cached:true,stock:null,
              contracts:last.cached?last.contracts:last.contracts.map(row=>({...row,cached:true}))}};
          }
        }
        // Preserve the canvas and zoom if a history refresh only changed metadata.
        if(previous.path===path&&path.startsWith('history?')&&next.candles&&last?.candles&&
           next.key===last.key&&next.frame===last.frame&&next.day===last.day&&
           JSON.stringify(next.candles)===JSON.stringify(last.candles)){
          return {key,path,data:{...next,candles:last.candles}};
        }
        return {key,path,data:claim?{...next,health}:next};
      });
      const delay=path.split('?')[0]==='walls'?(next.poll===2000?2000:15000):
        next.status==='loading'?1000:next.status==='offline'?6000:next.reason==='busy'?3000:ms;
      due=Date.now()+delay;
      timer=setTimeout(load,delay);
    }
    function change(){
      if(document.hidden){suspend();return;}
      clearTimeout(timer);
      if(current)return;
      // Live chain and wall subscriptions still refresh immediately on return.
      const remaining=due-Date.now();
      if((path.startsWith('history?')||path==='flow'||path==='paper')&&remaining>0&&remaining<=ms)timer=setTimeout(load,remaining);
      else void load();
    }
    const disconnect=onReconnect(load,()=>{due=0;});
    load();
    document.addEventListener('visibilitychange',change);
    if(claim){
      window.addEventListener('pagehide',freeze);
      window.addEventListener('focus',focus);
    }
    return ()=>{
      disconnect();life.abort();current?.abort();clearTimeout(timer);
      document.removeEventListener('visibilitychange',change);
      window.removeEventListener('pagehide',freeze);
      window.removeEventListener('focus',focus);
    };
  },[key,ms,claim,path]);
  if(state.key===key)return state.data;
  // An explicit history refresh changes the revision, but the instrument and
  // frame are still the same. Keep that dated chart visible until it settles.
  if(path?.startsWith('history?')&&state.path===path&&state.data?.candles?.length){
    return {...state.data,status:'loading',refreshing:true};
  }
  return {status:'loading'};
}
