import {useState} from 'react';
import {useRecords} from './useRecapRecords';
import {useDisplayTime} from './DisplayTime';
import {tradeDebrief} from './data/trade-debrief.mjs';
import {money,optionPremium} from './data/journal.mjs';

const hasChat=data=>Array.isArray(data.chat?.turns);
function Review({trade,plan}){
  const {journalStamp,zoneLabel}=useDisplayTime();
  const data=useRecords('/api/desk/chat?id='+encodeURIComponent(plan.discussion.id),hasChat);
  const review=tradeDebrief(trade,plan,data?.chat);
  if(!review)return <p>{data===null?'Checking original discussion…':'Original message unavailable or not matched to this execution.'}</p>;
  const {asked,question,reply,mid,captured,entryCost,exit,gross}=review;
  return <section className="trade-debrief">
    <small>{journalStamp(asked)} {zoneLabel} · Original question</small>
    <strong>{question}</strong>
    {reply&&<p>{reply}</p>}
    <p>Snapshot mid {mid==null?'unavailable':optionPremium(mid)+' · '+journalStamp(captured)+' '+zoneLabel}</p>
    <h4>Recorded outcome</h4>
    <p>{entryCost===0?'Entry matched the plan':money(Math.abs(entryCost))+(entryCost>0?' worse':' better')+' than planned entry'} for {trade.quantity} recorded. {exit}. Gross result {money(gross)}.</p>
    <small>Private review of this matched quantity before fees. A closing fill alone cannot show which level was reached first.</small>
  </section>;
}

export function TradeDebrief({trade,plan}){
  const [open,show]=useState(false);
  if(!trade.exitAt||!plan.discussion)return null;
  return <details className="debrief-panel" onToggle={e=>show(e.currentTarget.open)}>
    <summary>Ask DESK trade debrief</summary>
    {open&&<Review trade={trade} plan={plan}/>}
  </details>;
}
