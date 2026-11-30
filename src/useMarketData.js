import {apiFetch} from './auth-client';
import {useEffect, useMemo, useRef, useState} from 'react';
import {PRIMARY_QUOTES, listingQuote, quoteKey} from './data/quotes.mjs';
import {overviewWatchlist} from './data/watchlist.mjs';
const empty={status:'loading',quote:null};
export function useLiveWatchlist(watchlist,yahoo,active){
  const key=watchlist.map(entry=>`${entry.group}:${entry.id}`).join(',');
  const [state,setState]=useState(null);
  useEffect(()=>{
    if(!active||!key){setState(null);return;}
    const controller=new AbortController();
    let busy=false,supported=true;
    async function refresh(){
      if(document.hidden||busy||!supported)return;
      busy=true;
      try{
        const response=await apiFetch('/api/market/watchlist-live',{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(6000)])});
        if(response.status===404){supported=false;return;}
        if(!response.ok)throw Error();
        const data=await response.json();
        if(!data.quotes||typeof data.quotes!=='object')throw Error();
        if(!controller.signal.aborted&&!document.hidden)setState({key,quotes:data.quotes});
      }catch{if(!controller.signal.aborted)setState(null);}
      finally{busy=false;}
    }
    const visibility=()=>{if(document.hidden)setState(null);else refresh();};
    refresh();const timer=setInterval(refresh,5000);
    document.addEventListener('visibilitychange',visibility);
    return()=>{controller.abort();clearInterval(timer);document.removeEventListener('visibilitychange',visibility);};
  },[key,active]);
  return useMemo(()=>{
    if(!active||state?.key!==key)return yahoo;
    const rows=watchlist.flatMap(entry=>{
      const live=state.quotes[entry.id];
      if(!live)return [];
      if(live.status==='ok'&&live.quote?.live)return [[entry.id,live]];
      const fallback=listingQuote(entry,yahoo);
      return [[entry.id,fallback?.quote?{...fallback,liveFallback:live.message}:fallback?.status==='loading'?fallback:{...live,quote:null}]];
    });
    return {...yahoo,...Object.fromEntries(rows)};
  },[active,key,state,watchlist,yahoo]);
}

export function useMarketQuotes(watchlist,full=false,extra=[],active=true,includePrimary=true){
  const extraKey=extra.filter(Boolean).join(',');
  const keys=useMemo(()=>[...new Set([...(includePrimary?PRIMARY_QUOTES:[]),...extraKey.split(',').filter(Boolean),...(full?watchlist:overviewWatchlist(watchlist)).map(quoteKey)])],[watchlist,full,extraKey,includePrimary]);
  const keyString=keys.join(',');
  const [state,setState]=useState({});
  useEffect(()=>{
    if(!active)return;
    let cancelled=false,busy=false;const controller=new AbortController();
    async function refresh(){
      if(busy||document.hidden)return;busy=true;
      // Keep the primary instruments first. Each response updates the page independently.
      for(let offset=0;offset<keys.length&&!cancelled&&!document.hidden;offset+=8){
        const batch=keys.slice(offset,offset+8);
        try{
          const response=await apiFetch(`/api/market/quotes?${new URLSearchParams({symbols:batch.join(',')})}`,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(35000)])});
          if(!response.ok)throw new Error();const body=await response.json();if(!body.quotes)throw new Error();
          if(!cancelled)setState(s=>({...s,...Object.fromEntries(batch.map(k=>[k,body.quotes[k]||{status:'unavailable',quote:null}]))}));
        }catch{if(!cancelled)setState(s=>({...s,...Object.fromEntries(batch.map(k=>[k,s[k]?.quote?{...s[k],status:'stale',message:'Refresh unavailable. Showing the previous reading.'}:{status:'unavailable',quote:null,message:'Market data unavailable. Retrying automatically.'}]))}));}
      }
      busy=false;
    }
    refresh();const interval=setInterval(refresh,60000);document.addEventListener('visibilitychange',refresh);
    return()=>{cancelled=true;controller.abort();clearInterval(interval);document.removeEventListener('visibilitychange',refresh);};
  },[keyString,active]);
  return Object.fromEntries(keys.map(k=>[k,state[k]||empty]));
}
export function useMarketChart(symbol,timeframe,active=true,pollMs=60000,{view}={}){
  const key=`${symbol}:${timeframe}:${view||''}`;
  const [state,setState]=useState({key:null,status:'loading'}),manualRefresh=useRef(null);
  useEffect(()=>{
    if(!active){setState({key:null,status:'loading'});return;}
    if(!symbol)return;
    let cancelled=false,busy=false;const controller=new AbortController();
    async function refresh(manual=false){
      if(busy||document.hidden)return;
      busy=true;
      if(manual)setState(previous=>({...previous,refreshing:true}));
      try{
        const response=await apiFetch(`/api/market/chart?${new URLSearchParams({symbol,interval:timeframe,...(view?{view}:{})})}`,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(35000)])});
        if(!response.ok)throw new Error();
        const body=await response.json();
        if(!cancelled)setState({...body,key});
      }catch{
        if(!cancelled)setState(previous=>previous.key===key&&(previous.candles?.length||previous.points?.length)
          ?{...previous,status:'stale',refreshing:false,message:'History refresh unavailable. Showing cached history.'}
          :{key,status:'unavailable',message:'Chart history unavailable. Retrying automatically.'});
      }finally{busy=false;}
    }
    const automatic=()=>refresh();
    manualRefresh.current=()=>refresh(true);
    automatic();const interval=setInterval(automatic,pollMs);document.addEventListener('visibilitychange',automatic);
    return()=>{cancelled=true;manualRefresh.current=null;controller.abort();clearInterval(interval);document.removeEventListener('visibilitychange',automatic);};
  },[key,active,pollMs]);
  return useMemo(()=>{
    const result=!symbol?{status:'unavailable',message:'Choose an instrument to open its chart.'}:state.key===key?state:{status:'loading'};
    return {...result,refresh:()=>manualRefresh.current?.()};
  },[state,key,symbol]);
}
