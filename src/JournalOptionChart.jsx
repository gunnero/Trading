import {lazy,Suspense,useEffect,useMemo,useState} from 'react';
import {ArrowClockwise} from '@phosphor-icons/react';
import {apiFetch} from './auth-client';
import {useDisplayTime} from './DisplayTime';
import {executionMarkers} from './data/journal-chart.mjs';
import JournalOptionFills from './JournalOptionFills';

const Canvas=lazy(()=>import('./JournalTradeCanvas'));
const frames=['1m','2m','5m','15m'];

export default function JournalOptionChart({trade,journal}){
  const [frame,setFrame]=useState('2m'),[retry,setRetry]=useState(0),[state,setState]=useState(null);
  const {journalStamp,zoneLabel}=useDisplayTime(),key=JSON.stringify([trade.id,journal,frame]);
  useEffect(()=>{
    const controller=new AbortController();
    const query=new URLSearchParams({trade:trade.id,journal,interval:frame});
    apiFetch('/api/market/option-history?'+query,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(80_000)])})
      .then(async response=>{
        const data=await response.json();
        if(!response.ok)throw Error(data.message||'Option history unavailable.');
        if(!controller.signal.aborted)setState({...data,key,retry});
      }).catch(error=>{
        if(!controller.signal.aborted)setState({key,retry,status:'unavailable',message:error.name==='TimeoutError'?'The IBKR request timed out. Try again.':error.message});
      });
    return()=>controller.abort();
  },[key,trade.id,journal,frame,retry]);
  const history=state?.key===key?state:null,candles=history?.candles;
  const loading=!history||history.retry!==retry;
  const markers=useMemo(()=>candles?.length?executionMarkers(trade,candles,history.observedThrough):[],[candles,history?.observedThrough,trade]);
  const contract=`${trade.symbol} ${trade.strike} ${trade.optionType==='CALL'?'Call':'Put'}`;
  const provider=history?.provider||'IBKR';
  return <section aria-label="Option premium chart">
    <div className="journal-execution-heading">
      <div><h3>Option premium <small>· {contract}</small></h3><p>Expires {trade.expiration} · {provider} trades · USD per share</p></div>
      <div role="group" aria-label="Option chart timeframe">{frames.map(value=>
        <button type="button" key={value} aria-pressed={frame===value} onClick={()=>setFrame(value)}>{value}</button>)}</div>
    </div>
    {candles?.length?<Suspense fallback={<div className="journal-chart-empty">Loading option chart…</div>}>
      <Canvas key={frame} option trade={trade} candles={candles} markers={markers} timeframe={frame} observedThrough={history.observedThrough}/>
    </Suspense>:<JournalOptionFills trade={trade}/>}
    <div className="review-option-status">
      <span role="status">{loading?'Loading option history…':history.message||
        `${history.status==='archived'?'Saved ':''}${provider} history · Fetched ${journalStamp(history.fetchedAt)} ${zoneLabel}`}</span>
      {history&&history.reason!=='expired'&&history.status!=='archived'&&<button type="button" className="text-button" disabled={loading} onClick={()=>setRetry(n=>n+1)}>
        <ArrowClockwise size={14}/>Refresh option history
      </button>}
      {history?.reason==='archive-disconnected'&&<a className="text-button" href="#settings/connections">Open Connections</a>}
    </div>
    {candles?.length>0&&markers.some(marker=>!marker.available)&&<p className="journal-chart-warning" role="status">
      {markers.filter(marker=>!marker.available).map(marker=>marker.kind==='entry'?'Entry':'Exit').join(' and ')} time has no covering {provider} candle. The chart shows the saved fill at its exact time and price. {journal==='ibkr'&&<a href="#settings/connections">Check the IBKR report timezone</a>}
    </p>}
  </section>;
}
