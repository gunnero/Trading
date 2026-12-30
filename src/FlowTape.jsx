import {memo,useMemo,useState} from 'react';
import {useDisplayTime} from './DisplayTime';
import {divergence,tapeTotals,timeline} from './data/flow-tape.mjs';

const money=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2});
const count=n=>n.toLocaleString('en-US');
const usd=cents=>money.format(cents/100);
const price=v=>Number.isFinite(v)?'$'+v.toFixed(2):'—';

export function Divergence({delta}){
  const result=divergence(delta);
  if(!result)return null;
  const {falling,added,session}=result;
  const measure=added&&session?'both added and session volume':added?'added volume':'session volume only';
  return <div className="fv-diverge"><b>Price / volume divergence</b>
    <div>Price {falling?'fell':'rose'} {Math.abs(delta.move)<.001?'<0.001':Math.abs(delta.move).toFixed(3)}% while {falling?'calls':'puts'} led {measure} across {delta.count} matched strikes.</div>
    {session&&!added&&<div>{delta.calls===delta.puts?'Added volume was even.':(falling?'Puts':'Calls')+' led during this interval.'}</div>}
  </div>;
}

export function TradePressure({frame,displayed}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const sample=tapeTotals(frame);
  const [metric,set]=useState(1);
  const show=n=>metric?usd(n):count(n);
  const time=t=>clockTime(t,true);
  const share=sample?100*sample.C.total[metric]/(sample.C.total[metric]+sample.P.total[metric]):null;
  return <div className="fv-stack">
    <div className="oc-line"><b>Last 60 seconds</b><small>{sample?.count??0}/{displayed} strikes with paired prints</small></div>
    <small className="fv-sampling">{sample?<>{sample.prints} sampled trades · Latest {time(sample.last)} {zoneLabel}
      {sample.shortest>frame.at-60000?' · Partial window, still collecting':''}
      {sample.clipped?' · Sample capped':''}</>:'Waiting for paired trades. Premium and pressure unavailable.'}</small>
    <div className="oc-switch" role="group" aria-label="Pressure measure">
      {['Gross premium','Contracts'].map((label,i)=><button key={label} type="button" aria-pressed={metric===1-i} onClick={()=>set(1-i)}>{label}</button>)}
    </div>
    <div className="fv-distribution">
      <div className="oc-line"><b>Calls {sample?share.toFixed(1)+'%':'—'}</b><small>{metric?'USD':'Size'}</small><b>Puts {sample?(100-share).toFixed(1)+'%':'—'}</b></div>
      <div className="fv-bar">{sample&&<i style={{width:share+'%'}}/>}</div>
    </div>
    <div className="fv-cards">{['C','P'].map(right=>{
      const row=sample?.[right],total=row?.total[metric];
      return <div key={right} className="fv-split fv-print">
        <div className="oc-line"><h3>{right==='C'?'Calls':'Puts'}</h3><b>{row?show(total):'—'}</b></div>
        <div className="fv-pressure" aria-hidden="true">{row&&['ask','bid','unknown'].map(k=>
          <i key={k} className={'fv-'+k} style={{width:(100*row[k][metric]/total)+'%'}}/>)}</div>
        {[['ask','At ask'],['bid','At bid'],['unknown','Unknown']].map(([k,label])=>
          <div className="fv-amount" key={k}><span><i className={'fv-'+k}/>{label}</span><b>{row?show(row[k][metric]):'—'}</b>
            <small>{row?(100*row[k][metric]/total).toFixed(1)+'%':'—'}</small></div>)}
      </div>;
    })}</div>
    <p>At ask suggests buyer pressure. At bid suggests seller pressure. These are estimates from sampled quotes. Trade intent is unknown.</p>
    <details><summary>How IBKR prints are counted</summary>
      <p>{sample&&<>Sample from {time(sample.start)} to {time(frame.at)} {zoneLabel}. </>}Each leg starts when subscribed. Only strikes with a single-trade report for both call and put count. Gross premium is trade price × contracts × 100 USD. It includes unknown sides and excludes combined reports.</p>
      <p>Desk matches exact prices to the last bid and ask received before the trade, both within two seconds. Inside, outside, locked, crossed or stale quotes stay unknown. Timing differences can affect the match. This sample cannot establish net buying or total turnover.</p>
    </details>
  </div>;
}

export const FlowTimeline=memo(function FlowTimeline({frames,live=false}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const points=useMemo(()=>timeline(frames),[frames]);
  const [chosen,choose]=useState(0);
  if(!points.length)return <small>{live?'Live timeline needs a minute of matching readings.':'No matching one-minute readings for the timeline.'}</small>;
  const point=points.find(p=>p.at===chosen)||points.at(-1);
  const left=frames[0].at,right=frames.at(-1).at;
  const x=t=>600*(t-left)/(right-left);
  const peak=Math.max(...points.flatMap(p=>[p.calls,p.puts]));
  const prices=points.flatMap(p=>[p.startPrice,p.endPrice]).filter(Number.isFinite);
  const high=Math.max(...prices),low=Math.min(...prices);
  const y=p=>high===low?45:78-66*(p-low)/(high-low);
  const time=t=>clockTime(t,true);
  return <div className="fv-timeline">
    <div className="oc-line"><h3>{live?'Live':'Session'} timeline</h3><small>~1m added volume</small></div>
    <div className="oc-line"><small>Underlying {price(low)} – {price(high)}</small><small>Peak {count(peak)}</small></div>
    <svg viewBox="0 0 600 205" role="img" aria-label="Underlying price above paired calls and puts added over time">
      <rect x={x(point.start)} y="0" width={x(point.at)-x(point.start)} height="200" fill="currentColor" opacity=".09"/>
      <path d="M0 93H600" stroke="var(--border)"/>
      {points.map(p=>{
        const a=x(p.start),b=x(p.at),w=(b-a)*.44;
        return <g key={p.at}>
          {p.move!=null&&<line x1={a} x2={b} y1={y(p.startPrice)} y2={y(p.endPrice)} stroke="currentColor" strokeWidth="3"/>}
          {[p.calls,p.puts].map((v,i)=><rect key={i} x={a+w*i} y={200-98*v/(peak||1)} width={w} height={98*v/(peak||1)}
            fill={i?'var(--amber)':'var(--primary)'}/>)}
          <title>{time(p.at)} · {price(p.endPrice)} · {p.calls} calls · {p.puts} puts</title>
        </g>;
      })}
    </svg>
    <div className="oc-line"><small>{time(left)}</small><small>{zoneLabel}</small><small>{time(right)}</small></div>
    <select aria-label={live?'Live timeline interval':'Session timeline interval'} value={point.at===points.at(-1).at?0:point.at} onChange={e=>choose(+e.target.value)}>
      <option value={0}>Latest matched minute</option>
      {points.slice(0,-1).reverse().map(p=><option key={p.at} value={p.at}>{time(p.start)} – {time(p.at)}</option>)}
    </select>
    <small>{time(point.start)} – {time(point.at)} · {point.count} pairs · {price(point.startPrice)} → {price(point.endPrice)}</small>
    <div className="oc-line"><b>Calls +{count(point.calls)}</b><b>Puts +{count(point.puts)}</b></div>
    <p>Each interval uses the strikes present throughout it. Coverage can vary. Gaps indicate missing comparisons or prices.</p>
  </div>;
});
