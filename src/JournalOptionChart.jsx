import {excursions,exitCheckpoints} from './data/exit-analysis.mjs';
import {optionPremium} from './data/journal.mjs';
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
  const {journalStamp,zoneLabel}=useDisplayTime(),key=JSON.stringify([trade.id,trade.entryAt,trade.exitAt,journal,frame]);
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
  const moves=frame==='1m'&&!loading?excursions(trade,history):null;
  const points=exitCheckpoints(trade,frame==='1m'?history:null);
  const contract=`${trade.symbol} ${trade.strike} ${trade.optionType==='CALL'?'Call':'Put'}`;
  const provider=history?.provider||'IBKR';
  return <section aria-label="Option premium chart">
    <div className="journal-execution-heading">
      <div><h3>Option premium <small>· {contract}</small></h3><p>Expires {trade.expiration} · {provider} trades · USD per share</p></div>
      <div role="group" aria-label="Option chart timeframe">{frames.map(value=>
        <button type="button" key={value} aria-pressed={frame===value} onClick={()=>setFrame(value)}>{value}</button>)}</div>
    </div>
    {candles?.length?<Suspense fallback={<div className="journal-chart-empty">Loading option chart…</div>}>
      <Canvas key={key} option trade={trade} candles={candles} markers={markers} timeframe={frame} observedThrough={history.observedThrough} journal={journal} provider={provider}/>
    </Suspense>:<JournalOptionFills trade={trade}/>}
    {points.length>0&&frame==='1m'&&<section className="exit-checkpoints" aria-label="While held">
      <h3>While held · {trade.quantity} × {trade.multiplier}</h3>
      {moves?<>
        <div className="exit-values">{[['Best',moves.best],['Worst',moves.worst]].map(([label,p])=><div key={label}>
          <strong>{label} · {optionPremium(p.price)}</strong>
          <small>{p.source} · {journalStamp(p.at*1000)} {zoneLabel}</small>
          <span className={p.amount>0?'green':p.amount<0?'red':''}>{p.amount.toFixed(2)} USD · {p.percent.toFixed(2)}%</span>
        </div>)}</div>
        <small>{moves.partial?'Partial coverage · ':''}{moves.minutes} full minutes plus entry and exit fills.
          Gross change vs entry premium, before fees. Incomplete minutes and gaps can hide extremes. Historical prices may not have been executable.</small>
      </>:<small>{loading?'Loading…':'No complete one-minute candles within the holding period.'}</small>}
    </section>}
    {points.length>0&&<section className="exit-checkpoints" aria-label="After exit">
      <div className="journal-execution-heading">
        <h3>After exit · {optionPremium(trade.exitPrice)}</h3>
        {frame!=='1m'&&<button className="text-button" onClick={()=>setFrame('1m')}>Analyze exit · 1m chart</button>}
      </div>
      {frame==='1m'&&<>
        <div className="exit-values">{points.map(p=><div key={p.minutes}>
          <strong>+{p.minutes} min</strong>
          <small>{journalStamp(p.end*1000)} {zoneLabel}</small>
          {p.close===undefined?<span>{loading?'Loading…':'—'}</span>:
            <span>{optionPremium(p.close)} · {p.change>0?'+':''}{p.change.toFixed(2)}%</span>}
        </div>)}</div>
        <small>Premium change from the recorded exit. First scheduled minute close at or after each mark.
          Dashes mean no completed bar was available. Historical trades may differ from available bid and ask prices.</small>
      </>}
    </section>}
    <div className="review-option-status">
      <span role="status">{loading?'Loading option history…':history.message||
        `${history.status==='archived'?'Saved ':''}${provider} history · Fetched ${journalStamp(history.fetchedAt)} ${zoneLabel}`}</span>
      {history&&history.reason!=='expired'&&history.status!=='archived'&&<button type="button" className="text-button" disabled={loading} onClick={()=>setRetry(n=>n+1)}>
        <ArrowClockwise size={14}/>Refresh option history
      </button>}
      {history?.reason==='archive-disconnected'&&<a className="text-button" href="#settings/connections">Open Connections</a>}
    </div>
  </section>;
}
