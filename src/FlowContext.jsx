import {useState,useMemo} from 'react';
import {useDisplayTime} from './DisplayTime';
import {contractLabel,daysToExpiry} from './data/option-chain.mjs';
import {alignment,concentration,expiryMatch,baselineIndex,historyMatch} from './data/flow-context.mjs';
import {compact,fmt,signed,Switch} from './FlowHistory';

const percent=n=>Number.isFinite(n)?n.toFixed(1)+'%':'—';
const size=n=>Number.isFinite(n)?n.toLocaleString('en-US'):'—';

function Concentration({frame,displayed,minutes,delta,inspect}){
  const [metric,set]=useState('volume');
  const result=concentration(frame,metric,delta);
  const label=metric==='oi'?'open interest':metric==='volume'?'session volume':'added volume';
  return <div className="fv-stack">
    <Switch label="Concentration measure" value={metric} change={set}
      options={[['volume','Volume'],['oi','Open interest'],['added','+'+minutes+'m']]}/>
    {result?.total>0?<><div className="oc-line"><b>Top {result.top.length} of {result.count} strikes</b>
      <strong>{percent(result.share)} of {label}</strong></div>
      <small>{size(result.total)} contracts · {result.count}/{displayed} paired strikes · {frame.expiry}
        {frame.spot?' · Spot $'+fmt(frame.spot):''}</small>
      {result.top.length>1&&result.top[0].amount===result.top[1].amount&&<small>The highest total is tied. There is no single leading strike.</small>}
      <div className="fc-strikes">{result.top.map(r=><div key={r.strike}>
        <div className="oc-line"><b>{r.strike}{frame.atm===r.strike?' · ATM':''}</b>
          <small>{frame.spot?signed(100*(r.strike/frame.spot-1))+'% from spot':''}</small>
          <strong>{percent(r.share)}</strong></div>
        <div className="fc-bar" aria-hidden="true">{['C','P'].map(k=>
          <i key={k} style={{width:100*r[k].value/result.total+'%'}}/>)}</div>
        <div className="fc-legs">{['C','P'].map(k=>
          <button type="button" key={k} aria-label={'View '+contractLabel(r[k])+' · '+size(r[k].value)} onClick={()=>inspect(r[k].leg)}>
            {k==='C'?'Calls':'Puts'} {size(r[k].value)}</button>)}</div>
      </div>)}</div>
      <p>Each bar shows a strike’s share of the paired total. Tap a call or put for details. Ties are ordered by strike.</p>
    </>:<p>{metric==='added'&&!delta?'Waiting for a complete matched interval.':'No positive paired total for this measure.'}</p>}
    {metric==='oi'&&<small>Open interest can reflect the previous session.</small>}
  </div>;
}

function Expiry({chain,now}){
  const [metric,set]=useState('volume');
  const {clockTime,zoneLabel}=useDisplayTime();
  const match=expiryMatch(chain,now,metric);
  return <div className="fv-stack">
    <Switch label="Expiry comparison measure" value={metric} change={set} options={[['volume','Volume'],['oi','Open interest']]}/>
    {match?<><div className="oc-line"><b>{chain.symbol} · {match.strike} strike</b>
      <strong>0DTE share {percent(match.share)}</strong></div>
      <div className="fc-pair">{[match.today,match.later].map((r,i)=>
        <div key={r.expiry} className="fv-split">
          <div className="oc-line"><b>{i?daysToExpiry(match.today.expiry,r.expiry)+' DTE':'0DTE'}</b><small>{r.expiry}</small></div>
          <strong>{size(r.total)} contracts</strong>
          <div className="fv-bar">{r.total>0&&<i style={{width:100*r.calls/r.total+'%'}}/>}</div>
          <div className="oc-line"><span>Calls {size(r.calls)}</span><span>Puts {size(r.puts)}</span></div>
          <small>P/C {fmt(r.pc)}</small>
        </div>)}</div>
      <p>Share uses only these two expirations at the same strike. The strike stays fixed while this window is open. Oldest receipt {clockTime(match.oldest,true)} {zoneLabel}.</p>
    </>:<p>{!chain.dates.includes(chain.clock.today)?'No expiration listed today. Later expirations stay separate.':
      !chain.dates.some(d=>d>chain.clock.today)?'No later expiration listed.':'Waiting for both legs at the same strike on both dates. Volume receipts must be within 10 seconds of each other.'}</p>}
    <small>Compares today with the selected later expiry, or the next listed date when viewing today. Open interest can reflect a prior session.</small>
  </div>;
}

function Alignment({chain,now}){
  const data=alignment(chain,now);
  const {clockTime,zoneLabel}=useDisplayTime();
  return data?<div className="fv-stack">
    <div className="oc-line"><b>Price · {data.prices||'Waiting'}</b><b>Volume · {data.volume||'Waiting'}</b></div>
    <div className="fc-pair">{data.rows.map(r=><div key={r.symbol} className="fv-split">
      <div className="oc-line"><b>{r.symbol}</b><strong>{r.move==null?'—':signed(r.move)+'%'}</strong></div>
      <small>Call share {percent(r.share)}</small>
      <div className="fv-bar">{r.share!=null&&<i style={{width:r.share+'%'}}/>}</div>
      <div className="oc-line"><span>Calls {r.calls==null?'—':compact(r.calls)}</span><span>Puts {r.puts==null?'—':compact(r.puts)}</span></div>
    </div>)}</div>
    {data.prices&&<small>QQQ minus SPY {signed(data.spread)} pp · Earlier trade {clockTime(data.tradeAt,true)} {zoneLabel}</small>}
    {data.volume&&<small>Oldest volume receipt {clockTime(data.volumeAt,true)} {zoneLabel}</small>}
    <p>Price compares the direction of change since the previous close. Volume compares which side leads across all expirations for each ticker. Even means at least one tie. Neither measure establishes buying intent.</p>
  </div>:<p>Waiting for synchronized SPY and QQQ data. Each comparison needs live readings within 10 seconds of one another.</p>;
}

function History({index,archive,frame,expiry,day,loading}){
  const {clockTime,zoneLabel}=useDisplayTime();
  const [stamp,set]=useState(0);
  const samples=useMemo(()=>archive.rows.filter(f=>f.expiry===expiry&&f.day===day).reverse()
    .map(f=>historyMatch(f,index)).filter(Boolean),[archive.rows,index,expiry,day]);
  const live=frame&&historyMatch(frame,index);
  const saved=samples.find(r=>r.current.at===stamp);
  const match=saved||(frame?live:samples[0]);
  return <div className="fv-stack">
    <div className="oc-line"><b>Same New York minute</b><small>{expiry} · {daysToExpiry(day,expiry)} DTE</small></div>
    <select aria-label="Historical comparison time" value={saved?.current.at||0} onChange={e=>set(+e.target.value)}>
      <option value={0}>{frame?'Current window':'Latest recorded window'}</option>
      {samples.map(r=><option key={r.current.at} value={r.current.at}>{clockTime(r.current.at,true)} {zoneLabel} · {r.days.length} matches</option>)}
    </select>
    {match?<><div className="oc-line"><strong>{match.current.minute} New York</strong><b>{match.days.length}/3 prior sessions</b></div>
      <small>{saved||!frame?'Recorded':'Live window'} · {clockTime(match.current.at,true)} {zoneLabel}</small>
      <div className="fc-days"><small>Day · Strike</small><small>Calls</small><small>Puts</small><small>P/C</small></div>
      {[match.current,...match.days].map(r=><div key={r.day} className="fc-days">
        <span>{r.day}<br/><small>{r.strike} ± {r.step}</small></span>
        <b>{compact(r.calls)}</b><b>{compact(r.puts)}</b><span>{fmt(r.pc)}</span>
      </div>)}
      <div className="fv-strip"><div className="oc-line"><b>{size(match.current.total)} contracts</b>
        <strong>{match.multiple==null?'—':fmt(match.multiple)+'× median'}</strong></div>
        <small>{match.median==null?'Three matching earlier sessions required for a median.':
          'Prior median '+size(match.median)+(match.median?'':' · No ratio with a zero baseline')}</small></div>
    </>:<p>{loading?'Reading saved windows…':'No comparable window. A price and the nearest three paired strikes are required.'}</p>}
    {archive.failed&&<small>Desk could not load today’s stored windows.</small>}
    <p>Session volume at the nearest strike and one strike on each side. The last three saved sessions must match the New York minute, strike spacing and days to expiry. Only viewed windows with history enabled are recorded. Counters can lag up to five minutes.</p>
  </div>;
}

export function FlowContext({frame,chain,now,minutes,delta,inspect,archive,prior,day}){
  const [tab,set]=useState('strikes');
  const index=useMemo(()=>baselineIndex(prior),[prior]);
  const etf=['SPY','QQQ'].includes(chain.symbol);
  const active=!etf&&tab==='alignment'?'strikes':tab;
  return <div className="fv-stack fc-context">
    <Switch label="Flow comparisons" value={active} change={set} options={[
      ['strikes','Strike concentration'],['expiry','0DTE vs later'],...(etf?[['alignment','SPY vs QQQ']]:[]),['history','History']]}/>
    {active==='history'?chain.expiry&&chain.expiry>=day?
      <History key={day+chain.expiry} {...{frame,archive,index,day,expiry:chain.expiry,loading:archive.loading}}/>:
      <p>Choose a listed expiry for today’s comparison.</p>:
      !frame?<p>Comparisons paused until the chain is live.</p>:
      active==='alignment'?<Alignment {...{chain,now}}/>:
      active==='expiry'?<Expiry {...{chain,now}}/>:
      <Concentration {...{frame,displayed:chain.window.length,minutes,delta,inspect}}/>}
  </div>;
}
