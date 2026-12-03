import {useDisplayTime} from './DisplayTime';
import {lazy,Suspense,useState} from 'react';
import {ChartLine,Clock} from '@phosphor-icons/react';
import {TRADE_CHART_FRAMES} from './data/journal-chart.mjs';
import JournalOptionChart from './JournalOptionChart';
import JournalOptionFills from './JournalOptionFills';

const Canvas=lazy(()=>import('./JournalTradeCanvas'));
export default function JournalTradeChart({trade,replay,journal}){
  const {zoneLabel,formatLabel}=useDisplayTime();
  const {listings,symbol,frame,setFrame,history,candles,markers,levels,extended,setExtended,regularFallback}=replay;
  const [view,setView]=useState('chart');
  const {day:from,to}=replay.dates;
  return <section className="journal-execution-chart" aria-label="Trade entry and exit chart">
    <div className="review-chart-views" role="group" aria-label="Chart view">
      <button type="button" aria-pressed={view==='chart'} onClick={()=>setView('chart')}>Underlying chart</button>
      <button type="button" aria-pressed={view==='option'} onClick={()=>setView('option')}>Option chart</button>
    </div>
    {view==='option'?<JournalOptionChart trade={trade} journal={journal}/>:<>
    <div className="journal-execution-heading"><div><h3>Underlying price replay <small>· {trade.symbol}</small></h3><p>{from===to?from:`${from} – ${to}`} · {history.provider||'Yahoo Finance'} · {zoneLabel} / {formatLabel}</p></div><div role="group" aria-label="Trade chart timeframe">{TRADE_CHART_FRAMES.map(value=><button type="button" key={value} aria-pressed={frame===value} onClick={()=>setFrame(value)}>{value}</button>)}</div></div>
    {symbol&&<label className="review-session-toggle"><input type="checkbox" checked={extended} onChange={event=>setExtended(event.target.checked)}/>Extended hours</label>}
    {!symbol?<div className="journal-chart-empty"><ChartLine size={30}/><strong>{listings.length?'Choose a listing to load its history.':'Underlying listing unavailable'}</strong><span>{!listings.length&&'Add the exact U.S. stock or fund to your watchlist to enable its chart.'}</span></div>:
      candles.length?<Suspense fallback={<div className="journal-chart-empty">Loading chart…</div>}><Canvas key={JSON.stringify([history.key,trade.entryAt,trade.exitAt])} trade={trade} candles={candles} markers={markers} timeframe={frame} levels={levels} observedThrough={history.observedThrough} journal={journal} provider={history.provider||'Yahoo Finance'}/></Suspense>:
      <div className="journal-chart-empty" role="status"><Clock size={28}/><strong>{history.status==='loading'?'Loading trade history…':'Historical chart unavailable'}</strong><span>{history.status==='loading'?'Loading candles for the saved execution dates.':history.message}</span></div>}
    {regularFallback&&<p className="journal-chart-warning" role="status">Extended-hours history is unavailable. Showing regular-session candles.</p>}
    {!candles.length&&(!symbol||history.status!=='loading')&&<JournalOptionFills trade={trade}/>}
    {history.status==='stale'&&<p className="journal-chart-warning" role="status">{history.message||'The source refresh failed. Showing cached history.'}</p>}
    <p className="journal-help">Buy arrows point up and sell arrows point down on the underlying candles. The labels show your option fill premiums.</p>
    </>}
  </section>;
}
