import {chainClock} from '../src/data/option-chain.mjs';
import {marketDay} from '../src/data/calendar.mjs';
import {journalStats} from '../src/data/journal.mjs';

const cents=n=>Math.round(n*100)/100;
// Use the same Flex allocations for daily results and open lots. A linked
// allocation consumes part of its plan even after that allocation closes.
export function optionRisk(trades,plans,links,now){
  const day=marketDay(now);
  const pending=new Map(plans.filter(p=>p.expiry>=chainClock(now,p.symbol).first).map(p=>[p.id,{...p,remaining:p.quantity}]));
  const byFill=new Map(links.map(l=>[l.tradeId,l]));
  const accounts=new Map();
  let unmatched=0;
  for(const t of trades){
    const link=byFill.get(t.id);
    const plan=link&&pending.get(link.planId);
    if(plan&&plan.key===link.key&&plan.created<Date.parse(t.entryAt)&&t.multiplier===100&&
       String(t.conId)===String(plan.conId)&&t.symbol===plan.symbol&&t.expiration===plan.expiry&&
       t.strike===plan.strike&&(plan.right==='C'?'CALL':'PUT')===t.optionType&&plan.side===t.position){
      plan.remaining=Math.max(0,plan.remaining-t.quantity);
      byFill.delete(t.id);
    }
    if(t.exitAt&&marketDay(t.exitAt)!==day)continue;
    const group=accounts.get(t.account)||{account:t.account,closed:[],long:0,short:0,premium:0,excluded:0};
    accounts.set(t.account,group);
    if(t.exitAt)group.closed.push(t);
    else if(t.multiplier!==100||t.expiration<chainClock(now,t.symbol).first||!t.conId)group.excluded++;
    else if(t.position==='long'){
      group.long+=t.quantity;
      group.premium+=t.quantity*100*t.entryPrice;
    }else group.short+=t.quantity;
  }
  for(const link of byFill.values())if(pending.has(link.planId))unmatched++;
  return {
    day,unmatched,
    accounts:[...accounts.values()].map(({closed,premium,...g})=>({...g,premium:cents(premium),
      net:closed.length?journalStats(closed).net:0,closes:closed.length})),
    open:[...pending.values()].filter(p=>p.remaining>0).map(p=>({
      id:p.id,symbol:p.symbol,expiry:p.expiry,right:p.right,strike:p.strike,side:p.side,
      quantity:p.remaining,risk:cents(p.risk*p.remaining/p.quantity)
    }))
  };
}
