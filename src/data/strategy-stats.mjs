import {journalEntryEvidence} from './journal-coach.mjs';
import {tradeResult} from './journal.mjs';
import {journalBroker} from './journal-brokers.mjs';

export function strategyStats(rows){
  const measured=rows.filter(row=>Number.isFinite(row.outcome?.move));
  const paper=rows.map(row=>row.outcome?.simulation).filter(sim=>sim?.status==='closed');
  return {count:rows.length,confirmed:rows.filter(row=>row.qualified).length,measured:measured.length,
    mean:measured.length?measured.reduce((sum,row)=>sum+row.outcome.move,0)/measured.length:null,
    favorable:measured.filter(row=>row.outcome.move>0).length,simulated:paper.length,
    net:paper.length?paper.reduce((sum,row)=>sum+row.net,0):null};
}

const dimensions={
  listing:row=>row.listing, timeframe:row=>row.frame, direction:row=>row.direction,
  source:row=>row.source, event:row=>row.event,
  decision:row=>({take:'Take',skip:'Skip',wait:'Wait'})[row.decision]||'Unrecorded',
  checks:row=>row.qualified?'Aligned':row.checks.filter(check=>!check.passed).map(check=>check.name).join(' + ')+' conflict',
  session:row=>row.day,
};
export function compareStrategies(rows,dimension){
  const groups=Map.groupBy(rows,dimensions[dimension]);
  return Array.from(groups,([name,items])=>({name,...strategyStats(items)}))
    .sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name));
}

export function executionStats(trades){
  const groups=new Map();
  for(const trade of trades){
    if(!trade.exitAt)continue;
    const {early,chased,group,failures}=journalEntryEvidence(trade);
    const discretionary=trade.tags.some(tag=>tag.toLowerCase()==='discretionary');
    const name=discretionary?(['followed','mixed'].includes(group)?'Conflicting records':'Discretionary'):
      ({followed:'Followed rules',early:'Early or chased',mixed:'Conflicting records',other:'Unclassified'})[group];
    const broker=journalBroker(trade);
    const add=label=>{
      const key=broker+'|'+label;
      const item=groups.get(key)||{broker,label,count:0,gross:0,early:0};
      item.count++;
      item.gross+=tradeResult(trade).gross;
      if(early||failures.includes('retest'))item.early++;
      groups.set(key,item);
    };
    add(name);
    if(early)add('Tag · Early entry');
    if(chased)add('Tag · Chased entry');
    for(const tag of ['Late exit','Oversized'])if(trade.tags.includes(tag))add('Tag · '+tag);
    for(const rule of failures)add('Missed · '+rule);
  }
  return [...groups.values()].sort((a,b)=>a.gross-b.gross);
}
