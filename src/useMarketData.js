import {chartSnapshot,quoteSnapshot} from './data/market-integrity.mjs';
import {onReconnect} from './reconnect.js';
import {visiblePoll} from './visiblePoll';
import {marketRead} from './market-read';
import {useEffect, useMemo, useRef, useState} from 'react';
import {PRIMARY_QUOTES, quoteKey} from './data/quotes.mjs';
import {overviewWatchlist} from './data/watchlist.mjs';
const empty={status:'loading',quote:null};
export function useMarketQuotes(watchlist,full=false,extra=[],active=true,includePrimary=true,{view}={}){
  const extraKey=extra.filter(Boolean).join(',');
  const keys=useMemo(()=>[...new Set([...(includePrimary?PRIMARY_QUOTES:[]),...extraKey.split(',').filter(Boolean),
    ...(full?watchlist:overviewWatchlist(watchlist)).flatMap(entry=>[entry.id,quoteKey(entry)])])],[watchlist,full,extraKey,includePrimary]);
  const keyString=keys.join(',');
  const [state,setState]=useState({}),lastFallback=useRef(new Map());
  useEffect(()=>{
    // A long session may visit hundreds of charts. Retain only the current
    // subscriptions, even when the list is cleared or polling is paused.
    const subscribed=new Set(keyString?keyString.split(','):[]);
    setState(previous=>Object.keys(previous).some(key=>!subscribed.has(key))
      ?Object.fromEntries(Object.entries(previous).filter(([key])=>subscribed.has(key)))
      :previous);
    for(const key of lastFallback.current.keys())if(!subscribed.has(key))lastFallback.current.delete(key);
    if(!active||!keyString)return;
    const controller=new AbortController(),pending=new Set(),cache=lastFallback.current;
    const requested=keyString.split(','),batches=[];
    for(let offset=0;offset<requested.length;offset+=8)batches.push(requested.slice(offset,offset+8));
    const unavailable={status:'unavailable',quote:null,message:'Market data unavailable. Retrying automatically.'};
    function stale(reading,liveFallback){
      return reading?.quote&&Date.now()-Date.parse(reading.fetchedAt)<86_400_000?{...reading,status:'stale',liveFallback:liveFallback||reading.liveFallback,message:'Showing the previous source reading.'}:unavailable;
    }
    async function refreshBatch(batch){
      if(pending.has(batch))return;
      pending.add(batch);
      try{
        const body=await marketRead(`/api/market/quotes?${new URLSearchParams({symbols:batch.join(','),...(view?{view}:{})})}`,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(35000)])});
        if(controller.signal.aborted)return;
        if(!body?.quotes)throw Error('Missing quotes.');
        const readings=batch.map(key=>{
          const value=quoteSnapshot(key,body.quotes[key]);
          if(value.quote&&!value.quote.live)cache.set(key,value);
          if(cache.size>256)cache.delete(cache.keys().next().value);
          return [key,value];
        });
        setState(previous=>({...previous,...Object.fromEntries(readings)}));
      }catch{
        if(!controller.signal.aborted)setState(previous=>({...previous,...Object.fromEntries(batch.map(key=>[key,stale(cache.get(key),previous[key]?.quote?.live?'Live quote refresh unavailable.':null)]))}));
      }finally{pending.delete(batch);}
    }
    function refresh(){
      const now=Date.now();
      setState(previous=>{
        const expired=requested.filter(key=>previous[key]?.quote?.live&&now-Date.parse(previous[key].quote.observedAt)>30_000);
        return expired.length?{...previous,...Object.fromEntries(expired.map(key=>[key,stale(cache.get(key),'Live trade is stale.')]))}:previous;
      });
      if(!document.hidden)batches.forEach(refreshBatch);
    }
    const disconnect=onReconnect(refresh);
    refresh();const interval=setInterval(refresh,5000);document.addEventListener('visibilitychange',refresh);
    return()=>{disconnect();controller.abort();clearInterval(interval);document.removeEventListener('visibilitychange',refresh);};
  },[keyString,active,view]);
  return Object.fromEntries(keys.map(key=>[key,state[key]||empty]));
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
        const body=await marketRead(`/api/market/chart?${new URLSearchParams({symbol,interval:timeframe,...(view?{view}:{})})}`,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(35000)])});
        if(!cancelled)setState({...chartSnapshot(symbol,timeframe,body),key});
      }catch{
        if(!cancelled)setState(previous=>previous.key===key&&(previous.candles?.length||previous.points?.length)
          ?{...previous,status:'stale',refreshing:false,message:'History refresh unavailable. Showing cached history.'}
          :{key,status:'unavailable',message:'Chart history unavailable. Retrying automatically.'});
      }finally{busy=false;}
    }
    const automatic=()=>refresh();
    manualRefresh.current=()=>refresh(true);
    const stop=visiblePoll(automatic,pollMs);
    return()=>{cancelled=true;manualRefresh.current=null;controller.abort();stop();};
  },[key,active,pollMs]);
  return useMemo(()=>{
    const result=!symbol?{status:'unavailable',message:'Choose an instrument to open its chart.'}:state.key===key?state:{status:'loading'};
    return {...result,refresh:()=>manualRefresh.current?.()};
  },[state,key,symbol]);
}
