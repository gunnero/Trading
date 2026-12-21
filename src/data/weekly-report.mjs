import {marketDay,addDays} from './calendar.mjs';
import {journalStats,REVIEW_ITEMS} from './journal.mjs';
import {journalEntryEvidence} from './journal-coach.mjs';
import {journalAccounts} from './day-recap.mjs';

const issues=['Early entry','Chased entry','Early exit','Late exit','Oversized'];
const missed=['Missed break','Missed retest','EMA misaligned','VWAP misaligned'];
export function setupKind(trade){
  const tags=trade.tags||[];
  return trade.review?.break===true&&trade.review?.retest===true?'Break and retest':
      tags.includes('Discretionary')?'Discretionary':trade.review?.break===false||trade.review?.retest===false?
        'Break or retest missed':'Other or unclassified';
}
function summarize(rows){
  const stats=journalStats(rows);
  const problems=new Map(),setups=new Map();
  let followed=0,mixed=0,reviewed=0;
  function record(issue){problems.set(issue,(problems.get(issue)||0)+1);}
  for(const trade of rows){
    const tags=trade.tags||[];
    const {group}=journalEntryEvidence({...trade,tags});
    if(group==='followed')followed++;
    if(group==='mixed')mixed++;
    if(group!=='other'||REVIEW_ITEMS.some(([k])=>typeof trade.review?.[k]==='boolean'))reviewed++;
    for(const tag of issues)if(tags.some(t=>t.toLowerCase()===tag.toLowerCase()))record(tag);
    REVIEW_ITEMS.forEach(([k],i)=>{if(trade.review?.[k]===false)record(missed[i]);});
    const kind=setupKind(trade);
    if(!setups.has(kind))setups.set(kind,[]);
    setups.get(kind).push(trade);
  }
  return {stats,followed,mixed,reviewed,problems,setups:[...setups].map(([name,trades])=>({name,stats:journalStats(trades)}))};
}

export function weeklyReport(day,workspace,synced,completed=false){
  const offset=(new Date(day+'T12:00:00Z').getUTCDay()+6)%7;
  const monday=addDays(day,-offset),from=completed?addDays(monday,-7):monday,to=completed?addDays(monday,-1):day;
  const priorFrom=addDays(from,-7),priorTo=addDays(to,-7);
  const accounts=journalAccounts(workspace,synced,t=>{
    if(!t.exitAt)return false;
    const d=marketDay(t.exitAt);
    return d>=from&&d<=to||d>=priorFrom&&d<=priorTo;
  }).map(({trades,...identity})=>{
    const current=summarize(trades.filter(t=>marketDay(t.exitAt)>=from));
    const prior=summarize(trades.filter(t=>marketDay(t.exitAt)<from));
    const basis=current.stats.missingFees||prior.stats.missingFees?'gross':'net';
    return {...identity,current,prior,basis};
  });
  return {accounts,from,to,priorFrom,priorTo};
}
