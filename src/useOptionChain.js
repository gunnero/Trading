import {marketDay} from './data/calendar.mjs';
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
    let busy=false,first=true,timer,due=0;
    async function load(){
      if(document.hidden||busy||life.signal.aborted)return;
      busy=true;
      clearTimeout(timer);
      const started=performance.now();
      let next,interrupted=false;
      try{
        next=await optionRequest(path+(first&&claim?'&select=1':''),life.signal);
        first=false;
      }catch(error){interrupted=!error.auth&&(error instanceof TypeError||error.name==='TimeoutError'||error.transient);next={status:'error',message:error.message};}
      if(life.signal.aborted)return;
      busy=false;
      if(document.hidden)return;
      const received=Date.now(),roundTrip=Math.round(performance.now()-started);
      set(previous=>{
        const last=previous.data;
        const health=claim?{roundTrip,received,
          lastReady:next.status==='ready'&&next.contracts?.length&&!next.cached?received:
            previous.path===path?last?.health?.lastReady:null}:null;
        if(interrupted&&claim&&previous.key===key&&last?.contracts?.length&&
           last.clock?.today===marketDay(received)&&last.expiry>=last.clock.today){
          return {key,path,data:{...last,health,status:'loading',cached:true,stock:null,
            contracts:last.cached?last.contracts:last.contracts.map(row=>({...row,cached:true}))}};
        }
        // TWS releases an idle window after 35 seconds. Keep its rows mounted
        // during reconnect, but never reuse them for another selection or day.
        if(claim&&next.status==='loading'&&previous.key===key&&last?.contracts?.length&&
           last.symbol===next.symbol&&last.listing===next.listing&&last.clock?.today&&last.clock.today===next.clock?.today&&
           (!next.expiry||next.expiry===last.expiry)){
          return {key,path,data:{...last,health,status:'loading',cached:true,
            contracts:last.cached?last.contracts:last.contracts.map(row=>({...row,cached:true}))}};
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
      clearTimeout(timer);
      if(document.hidden||busy)return;
      // Live chain and wall subscriptions still refresh immediately on return.
      const remaining=due-Date.now();
      if((path.startsWith('history?')||path==='flow'||path==='paper')&&remaining>0&&remaining<=ms)timer=setTimeout(load,remaining);
      else void load();
    }
    const disconnect=onReconnect(load,()=>{due=0;});
    load();
    document.addEventListener('visibilitychange',change);
    return ()=>{disconnect();life.abort();clearTimeout(timer);document.removeEventListener('visibilitychange',change);};
  },[key,ms,claim,path]);
  if(state.key===key)return state.data;
  // An explicit history refresh changes the revision, but the instrument and
  // frame are still the same. Keep that dated chart visible until it settles.
  if(path?.startsWith('history?')&&state.path===path&&state.data?.candles?.length){
    return {...state.data,status:'loading',refreshing:true};
  }
  return {status:'loading'};
}
