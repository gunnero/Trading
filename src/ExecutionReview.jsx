import {useEffect,useState} from 'react';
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
    <small>Active IBKR chain observations only · 7-day cache. Both sides must be received within 5 seconds before the recorded fill. Difference covers this matched quantity before fees. The midpoint may not have been available to trade.</small>
  </section>;
}
