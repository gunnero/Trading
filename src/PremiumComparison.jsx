import {useState} from 'react';
import {useDisplayTime} from './DisplayTime';
import {contractLabel} from './data/option-chain.mjs';
import {pairedCloses} from './data/premium-comparison.mjs';
import {useOptions} from './useOptionChain';

const percent=n=>(n>0?'+':'')+n.toFixed(2)+'%';
const colors=['var(--primary)','var(--amber)'];
function Plot({points,frame,legs}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const [cursor,move]=useState(null);
  const start=points[0],end=points.at(-1),step=parseInt(frame,10)*60;
  const current=points.find(p=>p.t===cursor)||end;
  const time=p=>clockTime((p.t+step)*1000);
  const scale=Math.max(.1,...points.flatMap(p=>p.changes.map(Math.abs)));
  const x=p=>10+460*(p.t-start.t)/(end.t-start.t);
  const y=n=>95-86*n/scale;
  return <>
    <div className="oc-line">{legs.map((leg,i)=><b key={leg.key} style={{color:colors[i]}}>
      {contractLabel(leg)} · {leg.expiry} · ${current.prices[i].toFixed(2)} · {percent(current.changes[i])}
    </b>)}</div>
    <svg viewBox="0 0 552 190" role="img" aria-label="Contract premium changes at matching candle closes">
      {[scale,0,-scale].map(n=><g key={n}>
        <path d={'M10 '+y(n)+'H470'} stroke="var(--border)"/>
        <text x="480" y={y(n)+5} fill="var(--muted)" fontSize="13">{percent(n)}</text>
      </g>)}
      <path d={'M'+x(current)+' 5V185'} stroke="var(--muted)" strokeDasharray="4 4"/>
      {colors.map((color,i)=><g key={color} fill={color}>
        <path stroke={color} strokeWidth="2" strokeDasharray={i?'6 3':undefined} fill="none"
          d={points.map((p,j)=>(j&&p.t-points[j-1].t===step?'L':'M')+x(p)+' '+y(p.changes[i])).join(' ')}/>
        {points.map(p=><circle key={p.t} cx={x(p)} cy={y(p.changes[i])} r={current===p?4:1.6}/>)}
      </g>)}
    </svg>
    <input type="range" aria-label="Compare candle closes" aria-valuetext={time(current)} min="0" max={points.length-1}
      value={points.indexOf(current)} onChange={e=>move(points[+e.target.value].t)}/>
    <div className="oc-line"><span>{time(start)}</span><strong>{time(current)} {zoneLabel}</strong><span>{time(end)}</span></div>
    <small>Change from {time(start)} close · {points.length} shared closes · Gaps omit unmatched intervals.</small>
  </>;
}

export function PremiumComparison({legs}){
  const [frame,set]=useState('2m');
  const [refresh,retry]=useState(0);
  const path=leg=>'history?'+new URLSearchParams({key:leg.key,frame});
  const [left,right]=legs;
  // The IBKR history worker handles one contract at a time.
  const a=useOptions(left&&right?path(left):null,refresh,60000);
  const b=useOptions(left&&right&&a.key===left.key&&a.frame===frame&&a.candles?.length?path(right):null,refresh,61000);
  const points=left&&right&&left.key===a.key&&right.key===b.key?pairedCloses(a,b,frame):[];
  const loading=a.status==='loading'||(a.candles?.length&&b.status==='loading');
  return <section className="oc-overlay" aria-label="Premium comparison">
    <div className="oc-line">
      <div className="oc-switch">{['1m','2m','5m','15m'].map(f=><button key={f} aria-pressed={f===frame}
        onClick={()=>set(f)}>{f}</button>)}</div>
      <button className="text-button" onClick={()=>retry(n=>n+1)}>Refresh comparison</button>
    </div>
    {!left||!right?<p>Both contracts must be in the current window.</p>:points.length>=2?
      <><small>IBKR · {a.day} · {a.status==='stale'||b.status==='stale'?'Cached history':'Traded premiums'}</small>
        <Plot key={left.key+right.key+frame+a.day} legs={legs} points={points} frame={frame}/></>:
      <p role="status">{loading?'Loading premium history…':a.message||b.message||'Two matching completed candles are needed.'}</p>}
  </section>;
}
