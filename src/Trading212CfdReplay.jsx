import {lazy,Suspense,useEffect,useMemo,useState} from 'react';
import {apiFetch} from './auth-client';
import {useDisplayTime} from './DisplayTime';
import {executionMarkers} from './data/journal-chart.mjs';
import {cfdReplayTrade} from './data/trading212-cfd.mjs';
import JournalOptionFills from './JournalOptionFills';

const Canvas=lazy(()=>import('./JournalTradeCanvas'));
const frameNames={'2m':'2-minute','1h':'Hourly',D:'Daily'};

export default function Trading212CfdReplay({record,fields}){
  const {zoneLabel}=useDisplayTime();
  const trade=useMemo(()=>cfdReplayTrade(fields),[fields]);
  const [history,setHistory]=useState(null),[retry,setRetry]=useState(0);
  useEffect(()=>{
    if(!trade)return;
    const controller=new AbortController();
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(35000)]);
    const params=new URLSearchParams({view:'replay',record});
    apiFetch('/api/journal/trading212-cfd?'+params,{signal}).then(async response=>{
      const data=await response.json();
      if(!response.ok)throw Error(data.message||'The saved stock history could not be loaded.');
      if(!controller.signal.aborted)setHistory(data);
    }).catch(error=>{
      if(!controller.signal.aborted)setHistory({status:'unavailable',message:error.name==='TimeoutError'?'Stock history timed out.':error.message,retryable:true});
    });
    return ()=>controller.abort();
  },[record,retry,trade]);
  const markers=useMemo(()=>trade&&history?.candles?.length?executionMarkers(trade,history.candles,history.observedThrough):[],[trade,history]);
  return <section className="cfd-execution-chart" aria-label="CFD entry and exit chart">
    <div className="journal-execution-heading">
      <div><h3>{fields.Symbol} trade chart</h3>
        {history?.candles?.length>0&&<p>{frameNames[history.timeframe]} stock candles · {history.provider} · {zoneLabel}{history.status==='stale'?' · Cached history':''}</p>}
      </div>
    </div>
    {!trade?<p className="journal-help">The saved record is missing the information needed to plot entry and exit.</p>:
      !history?<p role="status" className="journal-help">Loading stock history…</p>:
      history.candles?.length>0?<Suspense fallback={<p role="status" className="journal-help">Loading trade chart…</p>}>
        <Canvas trade={trade} candles={history.candles} markers={markers} timeframe={history.timeframe} observedThrough={history.observedThrough} cfd/>
        <p className="journal-help">Arrows show the saved CFD average entry and close at their recorded times. Candles show the underlying stock.</p>
      </Suspense>:<>
        <p className="journal-help" role="status">{history.message}{history.retryable&&<>{' '}<button className="text-button" type="button" onClick={()=>{setHistory(null);setRetry(value=>value+1);}}>Retry</button></>}</p>
        <JournalOptionFills trade={trade} cfd/>
      </>}
  </section>;
}
