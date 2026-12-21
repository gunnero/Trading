import {BackgroundRange} from './RangeAlerts';
import {useEffect,useState} from 'react';
import {marketDay} from './data/calendar.mjs';
import {openingRanges,openingBreak} from './data/opening-range.mjs';
import {useIntraday} from './SessionStats';
import {useDisplayTime} from './DisplayTime';
import './opening-chart.css';

export function OpeningChart({history,symbol,listing,children}){
  const own=useIntraday(history?null:listing),data=history||own;
  const [choice,choose]=useState('all'),[watch,setWatch]=useState(null);
  const {clockTime,zoneLabel}=useDisplayTime();
  const now=Date.now(),date=marketDay(now),day=data.days.find(d=>d.date===date);
  const ranges=openingRanges(day);
  const selected=ranges.filter(r=>choice==='all'||+choice===r.minutes);
  const armed=watch?.date===date?watch:null;
  const fresh=day&&now<day.close*1000&&data.status==='ok'&&now-day.bars.at(-1).end*1000<420000;
  useEffect(()=>{
    if(!fresh||!armed?.at||armed.hit||document.hidden)return;
    const hit=openingBreak(day,ranges.find(r=>r.minutes===armed.minutes),armed.at,now);
    if(hit)setWatch({...armed,hit});
  },[data,armed,fresh]);
  if(!day)return children([]);
  return <>
    <div className="opening-strip">
      <label>Opening range <select value={choice} onChange={e=>choose(e.target.value)}>
        <option value="all">All</option>{[5,15,30].map(m=><option key={m} value={m}>{m}m</option>)}<option value="off">Off</option>
      </select></label>
      {selected.map(r=><span key={r.minutes} data-period={r.minutes}>{r.minutes}m · H {r.high.toFixed(2)} / L {r.low.toFixed(2)}</span>)}
      {!selected.length&&choice!=='off'&&<small>Waiting for complete bars</small>}
      {choice!=='off'&&<small>Yahoo Finance · {data.status!=='ok'?'Cached · ':''}May be delayed</small>}
      {armed?.hit?<div role="alert">{symbol} · {clockTime(armed.hit.at)} {zoneLabel} · 5m close {armed.hit.close.toFixed(2)} {armed.hit.side} {armed.minutes}m range <button className="text-button" onClick={()=>setWatch(null)}>Dismiss</button></div>:
        armed?<button className="text-button" onClick={()=>setWatch(null)}>{fresh?'Watching':'Paused'} · {armed.minutes}m breakout · Cancel</button>:
        fresh&&choice!=='off'&&<details><summary>Breakout alert</summary>
          <small>One alert on a new 5m close crossing either edge. Keep this chart open and visible. Delays can miss alerts.</small>
          {ranges.map(r=><button key={r.minutes} className="text-button" onClick={()=>setWatch({minutes:r.minutes,date,at:Date.now()})}>Watch {r.minutes}m</button>)}
          <BackgroundRange listing={listing} ranges={ranges}/>
        </details>}
    </div>
    {children(selected)}
  </>;
}
