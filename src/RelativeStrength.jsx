import {useState} from 'react';
import {relativeSeries} from './data/session-conditions.mjs';
import {useDisplayTime} from './DisplayTime';

const signed=value=>(value>0?'+':'')+value.toFixed(2);
export function RelativeStrength({data}){
  const [cursor,set]=useState(null);
  const {clockTime,zoneLabel}=useDisplayTime();
  const [spy,qqq]=relativeSeries(data);
  const length=spy.length-1;
  const at=Math.min(length,cursor??length);
  const floor=Math.min(-.05,...spy,...qqq),top=Math.max(.05,...spy,...qqq);
  const x=i=>1000*i/length,y=p=>8+144*(top-p)/(top-floor);
  const stamp=i=>clockTime(data.through-(length-i)*300000);
  const reading=stamp(at)+' '+zoneLabel+' · SPY '+signed(spy[at])+'% · QQQ '+signed(qqq[at])+'% · QQQ minus SPY '+signed(qqq[at]-spy[at])+' pp';
  return <section className="relative-chart" aria-label="Intraday relative strength">
    <strong>Since the regular open</strong>
    <div className="relative-legend"><b>SPY {signed(spy[at])}%</b><b>QQQ {signed(qqq[at])}%</b>
      <span>QQQ − SPY {signed(qqq[at]-spy[at])} pp</span></div>
    <div className="relative-plot">
      <div><small>{signed(top)}%</small><small>{signed(floor)}%</small></div>
      <svg viewBox="0 0 1000 160" preserveAspectRatio="none" role="img" aria-label={reading}
        onPointerMove={e=>{
          const rect=e.currentTarget.getBoundingClientRect();
          set(Math.max(0,Math.round(length*(e.clientX-rect.left)/rect.width)));
        }} onPointerLeave={()=>set(null)}>
        <path d={'M0 '+y(0)+'h1000'} stroke="var(--muted)" strokeDasharray="3 5"/>
        {[spy,qqq].map((series,i)=><polyline key={i} points={series.map((p,j)=>x(j)+','+y(p)).join(' ')}
          fill="none" stroke={i?'var(--green)':'var(--primary)'} strokeWidth="2" vectorEffect="non-scaling-stroke"
          strokeDasharray={i?'7 3':undefined}/>)}
        <path d={'M'+x(at)+' 0v160'} stroke="var(--text)" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
      </svg>
    </div>
    <input type="range" min="0" max={length} value={at} aria-label="Compare at time" aria-valuetext={reading}
      onChange={e=>set(Number(e.target.value))}/>
    <div className="relative-times"><span>{stamp(0)} open</span><strong>{stamp(at)} {zoneLabel}</strong>
      <button type="button" className="text-button" onClick={()=>set(null)}>Latest {stamp(length)}</button></div>
    <p>Five-minute closes relative to each opening price. The dashed line follows QQQ. The gap is in percentage points (pp).</p>
  </section>;
}
