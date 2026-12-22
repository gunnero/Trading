import {useEffect,useState} from 'react';
import {visiblePoll} from './visiblePoll';
import {GridChart} from './Charts';
import {apiFetch} from './auth-client';
import {useDisplayTime} from './DisplayTime';
import {marketSession} from './data/market-session.mjs';
import {lastSession} from './data/session-conditions.mjs';
import {chartSnapshot} from './data/market-integrity.mjs';

function History({listing,frame,day,pre,post}){
  const {clockStamp,zoneLabel}=useDisplayTime();
  const [result,show]=useState(null);
  useEffect(()=>{
    const life=new AbortController();
    let busy=false;
    async function read(){
      if(busy)return;
      busy=true;
      try{
        const query=new URLSearchParams({symbol:listing,interval:frame,from:day,to:day,session:'extended'});
        const response=await apiFetch('/api/market/trade-history?'+query,{signal:AbortSignal.any([life.signal,AbortSignal.timeout(25000)])});
        if(!response.ok)throw Error();
        const data=await response.json();
        if(data.from!==day||data.to!==day||data.provider!=='Yahoo Finance'||
           !Number.isFinite(Date.parse(data.fetchedAt))||!Array.isArray(data.candles)||
           data.candles.some(bar=>bar.date!==day||!['pre','regular','post'].includes(bar.sessionType)))throw Error();
        chartSnapshot(listing,frame,data);
        if(!life.signal.aborted)show(data);
      }catch{if(!life.signal.aborted)show({status:'unavailable'});}
      finally{busy=false;}
    }
    const stop=visiblePoll(read,60000);
    return ()=>{life.abort();stop();};
  },[listing,frame,day]);
  if(!result)return <p>Checking Yahoo Finance candles…</p>;
  if(!result.candles?.length)return <p>No verified Yahoo Finance candles for {day}.</p>;
  return <>
    <p>Yahoo Finance · {frame} · {result.status==='stale'?'Cached':'May be delayed'} · Fetched {clockStamp(result.fetchedAt)} {zoneLabel}. The latest bar may be developing.</p>
    {[[pre,'pre','Pre-market'],[post,'post','After-hours']].map(([enabled,type,title])=>{
      if(!enabled)return null;
      const bars=result.candles.filter(row=>row.sessionType===type);
      return <section key={type} aria-label={title+' candles'} className="extended-chart">
        <strong>{title} · {bars.length} bars</strong>
        {bars.length?<GridChart symbol={listing} timeframe={frame} candles={bars} provider={result.provider}/>:<p>No candles reported in this window.</p>}
      </section>;
    })}
  </>;
}

export function ExtendedCandles({listing,timeframe,now}){
  const [open,set]=useState(false),[pre,before]=useState(false),[post,after]=useState(false);
  const {today}=marketSession(now);
  const session=today.kind==='session'&&now>=Date.parse(today.pre)?today:lastSession(now);
  const frame=['2m','5m','15m'].includes(timeframe)?timeframe:'5m';
  return <details className="cross-market" onToggle={e=>set(e.currentTarget.open)}>
    <summary>Extended hours · {frame}</summary>
    <div className="goal-list">
      <label><input type="checkbox" checked={pre} onChange={e=>before(e.target.checked)}/> Pre-market</label>
      <label><input type="checkbox" checked={post} onChange={e=>after(e.target.checked)}/> After-hours</label>
    </div>
    <p>{session?.day||'Schedule unavailable'} · Separate from the regular chart, indicators and setup checks.</p>
    {open&&session&&(pre||post)&&<History key={listing+frame+session.day} listing={listing} frame={frame} day={session.day} pre={pre} post={post}/>}
  </details>;
}
