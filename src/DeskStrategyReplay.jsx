import {useEffect,useRef,useState} from 'react';
import {apiFetch} from './auth-client';
import {GridChart} from './Charts';
import {DeskReplayJournal} from './DeskReplayJournal';
import {useDisplayTime} from './DisplayTime';
import {priorReplaySession,replayHistory,replayRetest,reviewZone} from './data/desk-review.mjs';
import {formatPrice,zoneText} from './data/market';
import {stageLabel} from './data/retests.mjs';
import {explainSetup} from './data/setup-explanation.mjs';
import {tradingDay} from './data/market-session.mjs';
import {marketDay,validDay} from './data/calendar.mjs';

export function DeskStrategyReplay({listing,symbol,initialDay,initialZone}) {
  const {clockStamp,zoneLabel}=useDisplayTime();
  const [date,setDate] = useState(initialDay);
  const [input,setInput] = useState(initialZone || {type:'S',low:'',high:''});
  const [run,setRun] = useState(null);
  const [cursor,setCursor] = useState(0);
  const [playing,setPlaying] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const running = useRef(null);
  useEffect(()=>()=>running.current?.abort(),[]);
  const advance=run && cursor<run.history.bars.length-1;
  useEffect(()=>{
    if (!playing || !advance) return;
    const timer=setTimeout(()=>setCursor(cursor+1),650);
    return ()=>clearTimeout(timer);
  },[playing,advance,cursor]);

  const zone=reviewZone(input);
  async function load(event) {
    event.preventDefault();
    if (busy || !zone || zone.type==='G') return;
    if (!validDay(date) || date>marketDay(Date.now()) || tradingDay(date).kind!=='session') {
      setError('Choose a date with a regular U.S. stock-market session.');
      return;
    }
    const day=date;
    const controller=new AbortController();
    running.current=controller;
    setRun(null);setBusy(true);setPlaying(false);setCursor(0);setError('');
    try {
      const query=new URLSearchParams({symbol:listing,interval:'2m',from:priorReplaySession(day) || day,to:day});
      const response=await apiFetch('/api/market/trade-history?'+query,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(35000)])});
      if (!response.ok) throw Error('Replay history could not be loaded.');
      const data=await response.json();
      const history=replayHistory(data,listing,day);
      if (!history?.bars.length) throw Error(history?.gapAt ? 'Replay is missing the opening candle for this session.'
        : data.message || 'There are no completed regular-session candles for this date.');
      setRun({day,zone,history,provider:data.provider,cached:data.status==='stale'});
    } catch (err) {
      if(!controller.signal.aborted) setError(err.message || 'Replay history could not be loaded.');
    } finally {
      if(!controller.signal.aborted) setBusy(false);
    }
  }

  const result=run && replayRetest(run.zone,run.day,run.history,cursor);
  const explanation=result && explainSetup(result);
  const bars=run?.history.bars.slice(0,cursor+1);
  const indicators=bars && {series:Object.fromEntries(['ema9','ema21','vwap'].map(name=>[name,bars.map(bar=>bar.indicators[name])]))};
  const seek=index=>{setPlaying(false);setCursor(index);};

  return <section className="desk-review-body" aria-label="Break and retest replay">
    <form onSubmit={load}>
      <h3>Break and retest · 2-minute regular session</h3>
      <p className="desk-ai-muted">Set a practice zone before playback. For a historical test, use prices you knew before that session. Replay uses each closed candle’s price for the scan.</p>
      <div className="desk-review-toolbar">
        <label>Session <input type="date" max={marketDay(Date.now())} value={date} required onChange={event=>setDate(event.target.value)}/></label>
        <label>Zone <select value={input.type} onChange={event=>setInput({...input,type:event.target.value})}><option value="S">Supply</option><option value="D">Demand</option></select></label>
        <label>Low <input type="number" min="0" step="any" required value={input.low} onChange={event=>setInput({...input,low:event.target.value})}/></label>
        <label>High <input type="number" min="0" step="any" required value={input.high} onChange={event=>setInput({...input,high:event.target.value})}/></label>
        <button type="submit" className="button primary" disabled={!zone || busy}>{busy?'Loading replay…':'Load replay'}</button>
      </div>
    </form>
    {error && <p role="alert" className="desk-ai-warning">{error}</p>}
    {run && result && <>
      <p className="desk-ai-muted">{run.day} · {run.provider || 'Market history'}{run.cached?' · Cached history':''} · Test zone {zoneText(run.zone)}.
        {run.history.gapAt ? ` Replay stops at the gap at ${clockStamp(run.history.gapAt*1000)} ${zoneLabel}.`
          : run.history.unfinished ? ' Source coverage ends before the session close.' : ''}</p>
      <GridChart symbol={symbol} timeframe="2m" candles={bars} indicators={indicators} instrument={{zones:[run.zone]}} fitLevels={true} provider={run.provider || 'Market history'}/>
      <div className="desk-review-toolbar">
        <button type="button" className="button secondary" onClick={()=>seek(0)} disabled={cursor===0}>Restart</button>
        <button type="button" className="button secondary" onClick={()=>seek(cursor-1)} disabled={cursor===0}>Previous candle</button>
        <button type="button" className="button secondary" onClick={()=>seek(cursor+1)} disabled={!advance}>Next candle</button>
        <button type="button" className="button secondary" onClick={()=>setPlaying(!playing)} disabled={!advance}>{playing&&advance?'Pause':'Play'}</button>
        <label>Candle {cursor+1} of {run.history.bars.length} <input type="range" min="0" max={run.history.bars.length-1}
          value={cursor} onChange={event=>seek(Number(event.target.value))}/></label>
      </div>
      <p><strong>{stageLabel(result.stage)}</strong> · {clockStamp(result.through*1000)} {zoneLabel} · Close {formatPrice(result.quote.price)}</p>
      <p>{explanation.summary}</p>
      <details className="desk-replay-checks"><summary>Rule checks at this candle</summary>
        <ul>{explanation.checks.map(check=><li key={check.id}><strong>{check.label} · {check.state}</strong><span>{check.detail}</span></li>)}</ul>
      </details>
    </>}
    <DeskReplayJournal listing={listing} run={run} result={result}/>
  </section>;
}
