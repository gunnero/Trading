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
      candles.length?<Suspense fallback={<div className="journal-chart-empty">Loading chart…</div>}><Canvas key={history.key} trade={trade} candles={candles} markers={markers} timeframe={frame} levels={levels} observedThrough={history.observedThrough}/></Suspense>:
      <div className="journal-chart-empty" role="status"><Clock size={28}/><strong>{history.status==='loading'?'Loading trade history…':'Historical chart unavailable'}</strong><span>{history.status==='loading'?'Loading candles for the saved execution dates.':history.message}</span></div>}
    {regularFallback&&<p className="journal-chart-warning" role="status">Extended-hours history is unavailable. Showing regular-session candles.</p>}
    {!candles.length&&(!symbol||history.status!=='loading')&&<JournalOptionFills trade={trade}/>}
    {candles.length>0&&markers.some(m=>!m.available)&&<p className="journal-chart-warning" role="status">{markers.filter(m=>!m.available).map(m=>m.kind==='entry'?'Entry':'Exit').join(' and ')} time has no covering source candle. Fill labels use the saved times. {!extended&&'Enable extended hours to check for more candles.'} {journal==='ibkr'&&<a href="#settings/connections">Check the IBKR report timezone</a>}</p>}
    {history.status==='stale'&&<p className="journal-chart-warning" role="status">{history.message||'The source refresh failed. Showing cached history.'}</p>}
    <p className="journal-help">Candles use the underlying price scale. Entry and exit labels show the saved option premiums.</p>
    </>}
  </section>;
}
