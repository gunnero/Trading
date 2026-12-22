import {useEffect,useState} from 'react';
import {apiFetch} from './auth-client';
import {visiblePoll} from './visiblePoll';
import {useDisplayTime} from './DisplayTime';
import {normalizeInternals} from './data/market-internals.mjs';

const labels={recent:'Recent observation',stale:'Old reading',delayed:'Delayed observation',closed:'Last regular session'};
const metrics={tick:'Up ticks minus down ticks',add:'Advancing minus declining',trin:'Arms index'};
function Snapshot({data}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const {breadth}=data;
  return <>
    <p>{data.exchange} · {data.source} · {labels[data.status]} · {data.sessionDate} · {clockTime(data.observedAt,true)} {zoneLabel}
      {data.delaySeconds>0?' · Reported delay '+data.delaySeconds+'s':' · May be delayed'}</p>
    <div className="cross-list">{Object.entries(metrics).map(([key,label])=><div key={key}>
      <b>{key.toUpperCase()}</b><strong>{data[key]??'—'}</strong><small>{label}</small>
    </div>)}</div>
    {breadth?<><p>{breadth.total.toLocaleString()} issues · <span className="green">{breadth.advancing} advancing</span> · <span className="red">{breadth.declining} declining</span> · {breadth.unchanged} unchanged</p>
      <div className="cross-list">{['vwap','ema9','ema21'].map(name=>{
        const reading=breadth[name];
        return <div key={name}>
          <b>Above {name.toUpperCase()} {name!=='vwap'&&breadth.frame}</b>
          <strong>{reading?reading.above+'/'+reading.covered:'—'}</strong>
          <small>{reading?Math.round(100*reading.above/reading.covered)+'% of covered issues':'Coverage unavailable'}</small>
        </div>;
      })}</div></>:<p>Exchange breadth unavailable.</p>}
  </>;
}

export function ExchangeInternals(){
  const [remote,setRemote]=useState(null),[local,setLocal]=useState(null);
  useEffect(()=>{
    const controller=new AbortController();
    async function load(){
      let data;
      try{
        const reply=await apiFetch('/api/market/internals',{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)])});
        if(!reply.ok)throw Error();
        data=await reply.json();
      }catch{data={status:'unavailable'};}
      if(!controller.signal.aborted)setRemote(data);
    }
    const reset=()=>{if(document.hidden)setRemote(null);};
    document.addEventListener('visibilitychange',reset);
    const stop=visiblePoll(load,15000);
    return ()=>{controller.abort();stop();document.removeEventListener('visibilitychange',reset);};
  },[]);
  async function inspect(event){
    const file=event.target.files?.[0];
    if(!file)return;
    event.target.value='';
    try{
      if(file.size>8192)throw Error();
      setLocal(normalizeInternals(JSON.parse(await file.text())));
    }catch{setLocal({status:'invalid'});}
  }
  return <section aria-label="Exchange breadth and internals">
    <strong>Exchange breadth and market internals</strong>
    {labels[remote?.status]?<Snapshot data={remote}/>:<p>{!remote?'Checking source…':remote.status==='unconfigured'?'No exchange feed configured. Watchlist counts exclude market-wide TICK, ADD and TRIN.':'No valid exchange reading for the current or last regular session.'}</p>}
    <details>
      <summary>Review a local exchange snapshot</summary>
      <p>Choose an authorized JSON snapshot for the latest regular session. This copy stays in this view. Source, mapping and permissions are declared by the file.</p>
      <label>Exchange snapshot <input type="file" accept=".json,application/json" onChange={inspect}/></label>
      {local&&<>{local.status==='invalid'?<p role="alert">Check exchange, authorization, date, readings and file size (8 KB maximum).</p>:<><p>Local file · One-time reading at import. No automatic updates.</p><Snapshot data={local}/></>}
        <button type="button" className="text-button" onClick={()=>setLocal(null)}>Clear file</button></>}
    </details>
  </section>;
}
