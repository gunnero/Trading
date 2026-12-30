import {memo,useMemo,useState} from 'react';
import {useOptions} from './useOptionChain';
import {useDisplayTime} from './DisplayTime';
import {audit,intervals,records,trend} from './data/flow-review.mjs';
import {Divergence,FlowTimeline} from './FlowTape';
import {marketDay} from './data/calendar.mjs';

export const compact=new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:1}).format;
export const fmt=n=>Number.isFinite(n)?n.toFixed(2):'—';
export const signed=n=>Number.isFinite(n)?(n>0?'+':'')+n.toFixed(2):'—';
export function useRecords(listing,day){
  const response=useOptions(listing&&day?'observations?'+new URLSearchParams({listing,day}):null,0,60000);
  const rows=useMemo(()=>records(response,listing,day),[response,listing,day]);
  return {rows,dates:response.dates||[],loading:response.status==='loading',failed:!response.records&&response.status!=='loading'};
}
export function Switch({options,value,change,label}){
  return <div className="oc-switch" role="group" aria-label={label}>{options.map(([id,name])=>
    <button type="button" key={id} aria-pressed={id===value} onClick={()=>change(id)}>{name}</button>)}</div>;
}
export function Period({value,change}){
  return <Switch label="Comparison interval" value={value} change={change} options={intervals.map(n=>[n,n+'m'])}/>;
}
const Chart=memo(function Chart({frames,hit}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const data=trend(frames),valid=data.filter(r=>Number.isFinite(r.value));
  if(valid.length<2)return <small>Chart needs two readings with paired volume and nonzero calls.</small>;
  const left=data[0].at,right=data.at(-1).at,x=t=>10+580*(t-left)/(right-left||1);
  const prices=frames.map(f=>f.spot).filter(n=>Number.isFinite(n)&&n>0);
  const lo=Math.min(...prices),hi=Math.max(...prices);
  const low=Math.min(1,...valid.map(r=>r.value)),high=Math.max(1,...valid.map(r=>r.value));
  function plot(label,values,min,max,pc){
    const y=v=>max===min?54:96-84*(v-min)/(max-min);
    const path=values.map((v,i)=>!Number.isFinite(v)?'':
      ((i===0||!Number.isFinite(values[i-1])||(pc?data[i].gap:data[i].at-data[i-1].at>95000))?'M':'L')+
      x(data[i].at).toFixed(2)+' '+y(v).toFixed(2)).join(' ');
    return <div className={pc?'fv-ratio':'fv-price'}>
      <div className="oc-line"><b>{label}</b><small>{fmt(min)} – {fmt(max)}</small></div>
      <svg role="img" aria-label={label+' range '+fmt(min)+' to '+fmt(max)} viewBox="0 0 600 108">
        {hit&&<rect x={x(hit.start)} y="0" height="108" width={Math.max(1,x(hit.at)-x(hit.start))} fill="currentColor" opacity=".13"/>}
        {pc&&<path d={'M10 '+y(1)+'h580'} stroke="var(--muted)" strokeDasharray="6 5"/>}
        <path d={path} fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round"/>
        {values.map((v,i)=>Number.isFinite(v)&&<circle key={i} cx={x(data[i].at)} cy={y(v)}
          r={hit?.at===data[i].at?6:2.5} fill="currentColor"><title>{clockTime(data[i].at,true)} · {fmt(v)}</title></circle>)}
      </svg>
    </div>;
  }
  return <figure>
    {prices.length>1&&plot('Underlying · USD',frames.map(f=>f.spot>0?f.spot:null),lo,hi,false)}
    {plot('Session volume P/C',data.map(r=>r.value),low,high,true)}
    <div className="oc-line"><small>{clockTime(left)} {zoneLabel}</small><small>{clockTime(right)}</small></div>
    <small>{hit?'Shading marks your interval. ':''}Dashed line at P/C 1.00. Gaps reflect missing readings, corrections or changing strike coverage.</small>
  </figure>;
});
function Comparison({frames,peer,listing,day}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const other=useRecords(peer,day);
  const latest=new Map();
  for(const [name,rows] of [[listing,frames],[peer,other.rows]])for(const r of rows)
    if(r.volume||r.oi)latest.set(name+r.expiry,{name,...r});
  return <div className="fv-stack">
    <h3>Latest recorded windows · {zoneLabel}</h3>
    <small>IBKR · Compared at their own times and strikes. Counts show volume / OI pairs.</small>
    {peer&&!other.rows.length&&<small>{peer} · {other.loading?'Loading…':'No recorded comparison available'}</small>}
    <div className="fv-grid"><small>Expiry · Time</small><small>Pairs</small><small>Vol P/C</small><small>OI P/C</small></div>
    {[...latest].map(([id,r])=><div key={id} className="fv-grid">
      <span><b>{r.name}</b> {r.expiry}<br/><small>{clockTime(r.at)}</small></span><span>{r.volume?.count||0} / {r.oi?.count||0}</span>
      <strong>{fmt(r.volume?.pc)}</strong><strong>{fmt(r.oi?.pc)}</strong>
    </div>)}
  </div>;
}
export function FlowHistory({listing,now,todayRecords,expiry,minutes,ask,change}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const today=marketDay(now),[date,setDate]=useState(''),[chosen,choose]=useState('');
  const day=date||today;
  const historical=useRecords(date?listing:null,day);
  const {rows,loading,failed}=date?historical:todayRecords;
  const expiries=[...new Set(rows.map(r=>r.expiry))].sort();
  const selected=expiries.includes(chosen)?chosen:expiries.includes(expiry)?expiry:expiries[0];
  const frames=useMemo(()=>rows.filter(r=>r.expiry===selected),[rows,selected]);
  const summary=useMemo(()=>audit(frames,minutes),[frames,minutes]);
  const [mode,setMode]=useState('cumulative');
  const rising=mode==='rising'||mode==='puts';
  const candidates=summary[mode], [focus,seek]=useState(null);
  const hit=candidates.find(r=>r.at===focus)||candidates.reduce((best,r)=>!best||(rising?r.move>best.move:r.move<best.move)?r:best,null);
  const peer=listing==='SPY'?'QQQ':listing==='QQQ'?'SPY':null;
  const time=t=>clockTime(t,true);
  return <div className="fv-stack">
    <div className="oc-line">
      <select aria-label="Review session" value={date} onChange={e=>{setDate(e.target.value);choose('');seek(null);}}>
        <option value="">Today · {today}</option>
        {todayRecords.dates.filter(d=>d<today).map(d=><option key={d}>{d}</option>)}
      </select>
      {selected&&<select aria-label="Review expiry" value={selected} onChange={e=>{choose(e.target.value);seek(null);}}>
        {expiries.map(d=><option key={d} value={d}>Exp {d}</option>)}
      </select>}
    </div>
    <Period value={minutes} change={change}/>
    <small>{listing} · IBKR archive · {frames.length} readings · {minutes}m comparison · {zoneLabel}</small>
    {frames.length?<><Chart frames={frames} hit={hit}/>
      <FlowTimeline frames={frames}/>
      <h3>Did calls lead while price fell?</h3>
      <select aria-label="Review measure" value={mode} onChange={e=>{setMode(e.target.value);seek(null);}}>
        <option value="cumulative">Price fell · calls led session volume</option>
        <option value="recent">Price fell · calls led added volume</option>
        <option value="rising">Price rose · puts led session volume</option>
        <option value="puts">Price rose · puts led added volume</option>
        <option value="falling">All falling windows</option>
        <option value="checks">All matched windows</option>
      </select>
      <p>{summary.checks.length?<>Price fell in {summary.falling.length} of {summary.checks.length} matched intervals. Of those, calls led in {summary.cumulative.length} session totals and {summary.recent.length} interval totals.</>:'Insufficient matched prices and strikes for this interval.'}</p>
      {rising&&<p>Price rose in {summary.checks.filter(r=>r.move>0).length} matched intervals. Puts led in {candidates.length} by the selected measure.</p>}
      {!hit&&!!summary.checks.length&&<small>No interval matches this filter.</small>}
      {hit&&<div className="fv-sample">
        <div className="oc-line"><b>{listing} {signed(hit.move)}%</b><small>{focus===hit.at?'Selected interval':rising?'Largest rise in selection':hit.move<0?'Largest decline in selection':'Lowest change in selection'}</small></div>
        <select aria-label="Review interval" value={hit.at} onChange={e=>seek(+e.target.value)}>
          {candidates.map(r=><option value={r.at} key={r.at}>{time(r.start)} – {time(r.at)} · {signed(r.move)}%</option>)}
        </select>
        <Divergence delta={hit}/>
        <p>Underlying ${fmt(hit.startPrice)} → ${fmt(hit.endPrice)}</p>
        <details><summary>{hit.count} matched pairs · inspect strikes</summary><small>{hit.strikes.join(', ')}</small></details>
        <div className="fv-grid"><small>Volume</small><small>Calls</small><small>Puts</small><small>P/C</small></div>
        {[['Session',hit.after],['Added',hit]].map(([name,r])=><div key={name} className="fv-grid">
          <span>{name}</span><b>{r.calls.toLocaleString('en-US')}</b><b>{r.puts.toLocaleString('en-US')}</b><b>{fmt(r.pc)}</b>
        </div>)}
        <button className="text-button" onClick={()=>ask('Review this recorded IBKR sample. Why can price and call volume diverge? Separate observations from possible explanations. '+listing+' '+day+' '+time(hit.start)+'–'+time(hit.at)+' '+zoneLabel+', expiry '+selected+', '+hit.count+' matched pairs, price '+signed(hit.move)+'%, cumulative calls/puts '+hit.after.calls+'/'+hit.after.puts+', added '+hit.calls+'/'+hit.puts+'. No trade initiator data.')}>Ask DESK about this interval</button>
      </div>}
      <details><summary>How comparisons work</summary><small>Intervals may overlap. Only strikes present throughout count. Gaps over 95s break comparisons. Captures are about a minute apart and counters may lag up to 5 minutes. A change in volume cannot identify the initiator, whether the trade opened or closed a position, or its intent.</small></details>
    </>:<p>{loading?'Reading saved windows…':failed?'Recorded windows unavailable.':'No windows recorded for this session. Desk samples the chain only while viewed and history is enabled.'}</p>}
    <details><summary>Compare expirations{peer?' and '+peer:''}</summary><Comparison frames={rows} peer={peer} listing={listing} day={day}/></details>
  </div>;
}
