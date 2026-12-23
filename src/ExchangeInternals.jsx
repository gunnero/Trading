import {useEffect,useRef,useState} from 'react';
import {apiFetch} from './auth-client';
import {visiblePoll} from './visiblePoll';
import {useDisplayTime} from './DisplayTime';
import {normalizeSeries,maxSeriesBytes} from './data/market-internals.mjs';
import {ParticipationChart} from './ParticipationChart';

const labels={recent:'Recent observation',stale:'Old reading',delayed:'Delayed observation',closed:'Closed session',receiving:'Live feed · receipt times'};
const metrics={tick:'Up ticks minus down ticks',add:'Advancing minus declining',trin:'Arms index'};
const brokerStates={unconfigured:'TWS access is not configured.',connecting:'Connecting to TWS…',
  closed:'Outside regular market hours. No TWS request was started.',
  unavailable:'TWS connection unavailable. Check the bridge and available data lines.',
  waiting:'Waiting for fresh live-mode readings. Delayed or frozen data stays unavailable.',
  denied:'Market data unavailable. Requests stopped for this session.'};
const permissionCodes=new Set([354,10089,10090,10091,10167,10168,10186,10187]);
function issueText(value){
  if(permissionCodes.has(value))return 'Missing market data permission ('+value+')';
  if(value==='non-live')return 'Delayed or frozen mode';
  return Number.isInteger(value)?'TWS error '+value:'No reading';
}

function Snapshot({data,issues={}}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const {breadth,issuesCount,received}=data;
  return <>
    <p>{data.exchange} · {data.source} · {labels[data.status]} · {data.sessionDate} · {clockTime(data.observedAt,true)} {zoneLabel}
      {received?' · Exchange timestamps unavailable':data.delaySeconds>0?' · Reported delay '+data.delaySeconds+'s':' · May be delayed'}</p>
    <div className="cross-list">{Object.entries(metrics).map(([key,label])=><div key={key}>
      <b>{key.toUpperCase()}</b><strong>{data[key]??'—'}</strong>
      <small>{label}{received?.[key]?' · '+clockTime(received[key],true):''}{issues[key]?' · '+issueText(issues[key]):''}</small>
    </div>)}</div>
    {breadth?<><p>{breadth.total.toLocaleString()} issues · <span className="green">{breadth.advancing} advancing</span> · <span className="red">{breadth.declining} declining</span> · {breadth.unchanged} unchanged</p>
      <div className="cross-list">{['vwap','ema9','ema21'].map(name=>{
        const reading=breadth[name];
        return <div key={name}>
          <b>Above {name.toUpperCase()} {name!=='vwap'&&breadth.frame}</b>
          <strong>{reading?reading.above+'/'+reading.covered:'—'}</strong>
          <small>{reading?Math.round(100*reading.above/reading.covered)+'% of covered issues':'Coverage unavailable'}</small>
        </div>;
      })}</div></>:issuesCount?<p>{issuesCount.advancing} advancing · {issuesCount.declining} declining · Unchanged count, total universe and indicator coverage unavailable.</p>:<p>Exchange breadth unavailable.</p>}
  </>;
}

function History({samples,title}){
  const {clockTime,zoneLabel}=useDisplayTime();
  if(!samples?.length)return null;
  return <>
    <ParticipationChart samples={samples} title={title}/>
    <details><summary>{samples.length} captured readings · {samples[0].sessionDate} · {zoneLabel}</summary>
      <div className="exchange-history">{samples.slice().reverse().map(row=>{
        const counts=row.breadth||row.issuesCount;
        return <p key={row.observedAt}>{clockTime(row.observedAt,true)} · TICK {row.tick??'—'} · ADD {row.add??'—'} · TRIN {row.trin??'—'}
          {counts&&<> · {counts.advancing} up · {counts.declining} down · {counts.unchanged??'—'} flat</>}</p>;
      })}</div>
    </details>
  </>;
}

function useObservations(exchange){
  const [result,set]=useState(null);
  useEffect(()=>{
    if(exchange==='')return;
    const broker=!!exchange;
    const controller=new AbortController();
    let busy=false,halted=false;
    async function load(){
      if(busy||halted)return;
      busy=true;
      let data;
      try{
        const reply=await apiFetch('/api/market/internals'+(broker?'/ibkr?exchange='+exchange:''),{
          ...(broker&&{method:'POST',headers:{'X-Desk-Internals':'stream'}}),
          signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)])});
        if(!reply.ok)throw Error();
        data=await reply.json();
      }catch{data={status:'unavailable'};}
      busy=false;
      if(controller.signal.aborted)return;
      halted=broker&&['denied','closed','unconfigured'].includes(data.status);
      if(!document.hidden||halted)set({exchange,data});
    }
    const reset=()=>{if(document.hidden&&!halted)set(null);};
    document.addEventListener('visibilitychange',reset);
    const stop=visiblePoll(load,broker?8000:15000);
    return ()=>{controller.abort();stop();document.removeEventListener('visibilitychange',reset);};
  },[exchange]);
  return result?.exchange===exchange?result?.data:null;
}

function Broker({exchange}){
  const data=useObservations(exchange);
  const problem=data?.status==='denied';
  return <div aria-label="IBKR exchange monitoring">
    {data?.point?<Snapshot data={data.point} issues={data.issues}/>:<>
      <p role="status">{!data?'Requesting '+exchange+' data…':brokerStates[data.status]||'No current reading.'}</p>
      {!!data?.issues&&<p>{Object.entries(data.issues).map(([name,code])=>name.toUpperCase()+' · '+issueText(code)).join(' / ')}</p>}
    </>}
    {problem&&<p>Use an authorized exchange file below if available. No subscription changes were made.</p>}
    <History samples={data?.history} title={exchange+' · TWS history'}/>
  </div>;
}

export function ExchangeInternals(){
  const remote=useObservations(null);
  const [local,setLocal]=useState(null),[exchange,select]=useState('NYSE'),[monitor,start]=useState(false);
  const fileId=useRef(0);
  async function inspect(event){
    const file=event.target.files?.[0];
    if(!file)return;
    const token=++fileId.current;
    event.target.value='';
    setLocal(null);
    try{
      if(!file.size||file.size>maxSeriesBytes)throw Error();
      const raw=JSON.parse(await file.text());
      if(!Array.isArray(raw)&&file.size>8192)throw Error();
      const points=normalizeSeries(raw,Date.now(),true);
      if(token===fileId.current)setLocal({points});
    }catch{if(token===fileId.current)setLocal({invalid:true});}
  }
  return <section className="exchange-panel" aria-label="Exchange breadth and internals">
    <strong>Exchange breadth and market internals</strong>
    {labels[remote?.status]?<>
      <Snapshot data={remote}/>
      <History samples={remote.history} title="Provider file history"/>
    </>:<p>{!remote?'Checking source…':remote.status==='unconfigured'?'No exchange file configured. Watchlist counts exclude market-wide TICK, ADD and TRIN.':'No valid exchange reading for the current or last regular session.'}</p>}
    <div className="exchange-controls">
      <label>IBKR exchange <select disabled={monitor} value={exchange} onChange={e=>select(e.target.value)}>
        <option>NYSE</option><option>NASDAQ</option></select></label>
      <button type="button" className="text-button" onClick={()=>start(!monitor)}>{monitor?'Stop monitoring':'Monitor with IBKR'}</button>
    </div>
    <p>Read-only during regular hours with existing permissions. Uses up to three data lines. Rechecks every 8 seconds while visible. Inactive streams close within 25 seconds. History keeps the last observed sample per minute for this server session.</p>
    {monitor&&<Broker exchange={exchange}/>}
    <details>
      <summary>Review a local exchange snapshot</summary>
      <p>Choose an authorized JSON snapshot or an array for one regular session. Source, mapping and permissions are declared by the file. This review stays in this view.</p>
      <label>Exchange snapshot <input type="file" accept=".json,application/json" onChange={inspect}/></label>
      {local&&<>{local.invalid?<p role="alert">Check source, exchange, authorization, session, unique timestamps and counts. One file supports a single 8 KB object or up to 1,600 observations in 1 MB.</p>:<>
        <p>Local file · Historical review at import · No automatic updates.</p>
        <Snapshot data={local.points.at(-1)}/>
        <History samples={local.points} title="Imported history"/>
      </>}
        <button type="button" className="text-button" onClick={()=>setLocal(null)}>Clear file</button></>}
    </details>
  </section>;
}
