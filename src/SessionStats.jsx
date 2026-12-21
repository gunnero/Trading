import {PracticeReplay} from './PracticeReplay';
import {useEffect,useMemo,useState} from 'react';
import {apiFetch} from './auth-client';
import {visiblePoll} from './visiblePoll';
import {useDisplayTime} from './DisplayTime';
import {relativeVolume,sessionRows} from './data/intraday.mjs';

const pending={status:'loading',days:[]};
export function useIntraday(symbol){
  const [data,set]=useState(pending);
  useEffect(()=>{
    if(!symbol)return;
    const controller=new AbortController();
    let busy=false;
    const stop=visiblePoll(async()=>{
      if(busy)return;
      busy=true;
      try{
        const response=await apiFetch('/api/market/intraday?'+new URLSearchParams({symbol}),{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(35000)])});
        const result=await response.json();
        if(!response.ok||result.symbol!==symbol||result.timeframe!=='5m')throw Error();
        if(!controller.signal.aborted)set({...result,days:sessionRows(result.candles)});
      }catch{if(!controller.signal.aborted)set({symbol,days:[],status:'unavailable'});}
      finally{busy=false;}
    },60000);
    return ()=>{stop();controller.abort();};
  },[symbol]);
  return data.symbol===symbol?data:pending;
}

const shares=n=>Math.round(n).toLocaleString('en-US');
export function SessionStats({data,now,symbol}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const minute=Math.floor(now/60000);
  const v=useMemo(()=>relativeVolume(data.days,minute*60000),[data,minute]);
  return <section className="session-stats" aria-label={symbol+' session statistics'}>
    <strong>{symbol} RVOL · {v.ratio!=null?v.ratio.toFixed(2)+'×':'—'}</strong>
    <span>{data.status==='loading'?'Loading…':data.status==='unavailable'?'History unavailable':v.reason||
      shares(v.total)+' shares vs '+shares(v.mean)+' average · '+v.sessions+' prior sessions from open through '+clockTime(v.through)+' '+zoneLabel}</span>
    <small>Yahoo Finance · {data.status==='stale'?'Cached · ':''}5m · May be delayed</small>
    <PracticeReplay data={data} symbol={symbol}/>
  </section>;
}
