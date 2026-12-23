import {useState} from 'react';
import {participationSeries} from './data/participation.mjs';
import {useDisplayTime} from './DisplayTime';
import './participation.css';

const names={rising:'Advancing %',falling:'Declining %',up:'Advancing',down:'Declining',flat:'Unchanged',
  tick:'TICK',add:'ADD',trin:'TRIN',vwap:'Above VWAP %',ema9:'Above EMA 9 %',ema21:'Above EMA 21 %'};
const display=n=>n.toLocaleString('en-US',{maximumFractionDigits:3});

export function ParticipationChart({samples,title}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const [metric,choose]=useState(null),[inspect,highlight]=useState(null);
  if(!samples?.length)return null;
  const keys=Object.keys(names).filter(key=>participationSeries(samples,key));
  const key=keys.includes(metric)?metric:keys[0];
  if(!key)return null;
  const {start,end,min,max,points}=participationSeries(samples,key);
  const index=points.findIndex(p=>p.at===inspect);
  const current=points[index<0?points.length-1:index];
  return <div className="participation" role="group" aria-label={title}>
    <label>{title} <select value={key} onChange={e=>{choose(e.target.value);highlight(null);}}>
      {keys.map(k=><option key={k} value={k}>{names[k]}</option>)}</select></label>
    <span>{points.length} readings · {clockTime(current.at,true)} {zoneLabel} · <b>{display(current.value)}{names[key].endsWith('%')?'%':''}</b></span>
    <div className="participation-plot">
      <svg viewBox="0 0 600 94" preserveAspectRatio="none" aria-hidden="true">
        {points.map(({at,x,y},i)=>{
          const prior=points[i-1];
          return <g key={at}>
            {prior&&at-prior.at<=120000&&<line x1={prior.x*590+5} x2={x*590+5} y1={prior.y*80+7} y2={y*80+7} vectorEffect="non-scaling-stroke"/>}
            <circle cx={x*590+5} cy={y*80+7} r={at===current.at?4:1.8}/>
          </g>;
        })}
      </svg>
      <small>{display(max)}</small><small>{display(min)}</small>
    </div>
    <span>{clockTime(start)} · Regular hours · {clockTime(end)} {zoneLabel} · Gaps over 2 min stay blank.</span>
    {points.length>1&&<input type="range" aria-label={'Inspect '+names[key]} min={0} max={points.length-1}
      value={index<0?points.length-1:index} onChange={e=>highlight(points[+e.target.value].at)}
      aria-valuetext={clockTime(current.at,true)+' · '+display(current.value)}/>}
  </div>;
}
