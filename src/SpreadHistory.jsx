import {useEffect,useRef,useState} from 'react';
import {quoteState,spread} from './data/option-chain.mjs';
import {useDisplayTime} from './DisplayTime';

const usd=n=>'$'+n.toFixed(n===+n.toFixed(2)?2:4);
export function SpreadHistory({leg,clock,now}){
  const [points,set]=useState([]);
  const gap=useRef(true);
  const {clockTime,zoneLabel}=useDisplayTime();
  const live=quoteState(leg,clock,now)==='Live';
  const at=Math.max(leg.bidAt,leg.askAt);
  useEffect(()=>{
    const pause=()=>{if(document.hidden)gap.current=true;};
    document.addEventListener('visibilitychange',pause);
    return ()=>document.removeEventListener('visibilitychange',pause);
  },[]);
  useEffect(()=>{
    if(!live||document.hidden){gap.current=true;return;}
    const last=points.at(-1);
    if(last&&last.at>=at)return;
    const point={at,width:+spread(leg).width.toFixed(4),start:gap.current||!last||at-last.at>15000};
    gap.current=false;
    set([...points.filter(p=>at-p.at<=300000),point].slice(-300));
  },[live,at,leg,points]);
  const rows=points.filter(p=>now-p.at<=300000);
  const latest=rows.at(-1),widths=rows.map(p=>p.width);
  const min=Math.min(...widths),max=Math.max(...widths);
  const x=p=>4+392*(p.at-rows[0].at)/Math.max(1,latest.at-rows[0].at);
  const y=p=>max===min?23:41-36*(p.width-min)/(max-min);
  const first=rows.findLast(p=>p.start)||rows[0];
  const trend=!live?'Paused':first===latest?'Collecting':latest.width>first.width?'Widening':latest.width<first.width?'Tightening':'Unchanged';
  return <div className="oc-spread-history">
    <div className="oc-line"><strong>Bid–ask spread · 5 min</strong>
      <span className={trend==='Widening'?'amber':trend==='Tightening'?'green':''}>{trend}{live&&latest?' · '+usd(latest.width):''}</span>
    </div>
    {rows.length>1&&<>
      <svg viewBox="0 0 400 46" preserveAspectRatio="none" role="img" aria-label={'Observed spread from '+usd(min)+' to '+usd(max)}>
        <path d={rows.map((p,i)=>(p.start||!i?'M':'L')+x(p)+' '+y(p)).join(' ')} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
        {rows.map((p,i)=>p.start||i===0||i===rows.length-1||rows[i+1]?.start?<circle key={p.at} cx={x(p)} cy={y(p)} r="2.5" fill="currentColor"/>:null)}
      </svg>
      <div className="oc-line"><small>Low {usd(min)} · High {usd(max)}</small>
        <small>{clockTime(rows[0].at,true)} – {clockTime(latest.at,true)} {zoneLabel}</small></div>
    </>}
    <small>IBKR · {rows.length} live updates since selection, up to five minutes. Change uses the first and last quotes since the latest gap.</small>
  </div>;
}
