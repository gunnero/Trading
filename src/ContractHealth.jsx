import {useEffect,useState} from 'react';
import {healthReading,healthWindow,deterioration} from './data/contract-health.mjs';

export function ContractHealth({leg,stock,clock,now}){
  const [samples,set]=useState([]);
  useEffect(()=>{
    const clear=()=>set([]);
    document.addEventListener('visibilitychange',clear);
    return ()=>document.removeEventListener('visibilitychange',clear);
  },[]);
  useEffect(()=>{
    const next=document.hidden?null:healthReading(leg,stock,clock,now);
    set(previous=>healthWindow(previous,next));
  },[leg,stock,clock.open,clock.today,now]);
  const flags=deterioration(samples);
  const latest=samples.at(-1);
  const period=latest?Math.round((latest.at-samples[0].at)/1000):0;
  return <details className="oc-health">
    <summary><b>Contract health</b> · <span role="status" className={flags.length?'amber':''}>
      {!latest?'Paused · waiting for live quotes':!period?'Collecting quotes':(flags.join(' · ')||'No threshold crossed')+' · '+period+'s'}
    </span></summary>
    <p>Selected contract · Up to 60 seconds of visible IBKR readings. Resets on a gap or tab switch.</p>
    <p>Flags a wider spread up at least 2 percentage points, bid or ask size falling by half from 5 or more to below 5, or a midpoint decline of 2% or more while the underlying rises at least 0.05% for calls or falls that much for puts.</p>
    {latest&&<small>Current readings · Bid size {latest.bid??'—'} · Ask size {latest.ask??'—'} · Underlying {latest.price??'—'}. Missing fields pause their checks. Midpoints are indicative.</small>}
  </details>;
}
