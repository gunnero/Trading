import {useEffect,useState} from 'react';
import {TradeDebrief} from './TradeDebrief';
import {NoteList} from './TradeNotes';
import {apiFetch} from './auth-client';
import {useDisplayTime} from './DisplayTime';
import {money,optionPremium} from './data/journal.mjs';

export function ExecutionReview({trade}){
  const [result,set]=useState(null);
  const {clockTime,zoneLabel}=useDisplayTime();
  useEffect(()=>{
    const life=new AbortController();
    async function read(){
      try{
        const r=await apiFetch('/api/options/execution-review?'+new URLSearchParams({trade:trade.id}),
          {signal:AbortSignal.any([life.signal,AbortSignal.timeout(12000)])});
        if(!r.ok)throw Error();
        const data=await r.json();
        if(data.id!==trade.id||data.entryAt!==trade.entryAt||data.exitAt!==trade.exitAt)throw Error();
        if(!life.signal.aborted)set(data);
      }catch{if(!life.signal.aborted)set(false);}
    }
    void read();
    return ()=>life.abort();
  },[trade.id,trade.entryAt,trade.exitAt]);
  return <section className="fill-review">
    <h3>Execution review</h3>
    {!result?<p>{result===null?'Checking IBKR quotes…':'Quote comparison unavailable.'}</p>:
      ['entry',...(trade.exitAt?['exit']:[])].map(side=>{
        const q=result[side],label=side==='entry'?'Entry':'Exit';
        if(!q)return <p key={side}>{label} · {side==='exit'&&trade.exitPrice===0?'Zero-value expiry excluded':'No matching pre-fill quote'}</p>;
        return <div key={side}>
          <strong>{label} · {q.buy?'Buy':'Sell'} {q.quantity} at {optionPremium(q.fill)}</strong>
          <span>Bid {optionPremium(q.bid)} · Ask {optionPremium(q.ask)} · Mid ${q.mid.toFixed(5)}</span>
          <b>{!q.cost?'At midpoint':money(Math.abs(q.cost))+(q.cost>0?' worse':' better')+' than midpoint'}</b>
          <small>Observed {clockTime(q.observed,true)} {zoneLabel} · Oldest side {((Date.parse(trade[side+'At'])-Math.min(q.bidAt,q.askAt))/1000).toFixed(2)}s before fill</small>
        </div>;
      })}
    <small>Active IBKR chain observations only · Quote recordings last up to 7 days, as set in Workspace. Both sides must be received within 5 seconds before the recorded fill. Difference covers this matched quantity before fees. The midpoint may not have been available to trade.</small>
    {!!result?.notes?.length&&<details><summary>Contract notes during this trade</summary><NoteList notes={result.notes}/></details>}
    {result&&<PlanComparison plans={result.plans} trade={trade}/>}
  </section>;
}

function PlanComparison({plans,trade}){
  const {journalStamp,zoneLabel}=useDisplayTime();
  const [choice,select]=useState('');
  const plan=plans?.length===1?plans[0]:plans?.find(p=>p.id===choice);
  const delta=(actual,reference)=>{
    const n=+(actual-reference).toFixed(4);
    return (n>0?'+':'')+optionPremium(n);
  };
  return <section className="plan-review" aria-label="Plan versus actual">
    <h3>Plan vs. actual</h3>
    {!plans?<p>Contract plans unavailable.</p>:!plans.length?<p>No matching contract plan saved before entry.</p>:
      plans.length>1&&<select aria-label="Plan to compare" value={choice} onChange={e=>select(e.target.value)}>
        <option value="">Choose a matching plan</option>
        {plans.map(p=><option key={p.id} value={p.id}>{journalStamp(p.created)} · {p.side} × {p.quantity} · {optionPremium(p.entry)} · {p.note.slice(0,50)}</option>)}
      </select>}
    {plan&&<>
      <small>Matching contract and side · Plan saved {journalStamp(plan.created)} {zoneLabel}</small>
      {plan.note&&<p>{plan.note}</p>}
      <div><strong>Quantity</strong><span>Planned {plan.quantity} · Recorded {trade.quantity}</span></div>
      <div><strong>Entry</strong><span>Planned {optionPremium(plan.entry)} · Filled {optionPremium(trade.entryPrice)} · {delta(trade.entryPrice,plan.entry)}</span></div>
      <div><strong>Exit</strong>
        <span>Stop {optionPremium(plan.stop)} · Target {optionPremium(plan.target)}</span>
        {trade.exitAt?<span>Recorded {optionPremium(trade.exitPrice)} · {delta(trade.exitPrice,plan.stop)} vs. stop · {delta(trade.exitPrice,plan.target)} vs. target</span>:<span>Open · No recorded exit</span>}
      </div>
      <TradeDebrief key={trade.id+plan.id} trade={trade} plan={plan}/>
      <small>USD per share before fees. Differences are actual minus planned prices. This journal row may cover a partial fill. Matching does not establish which plan you traded.</small>
    </>}
  </section>;
}
