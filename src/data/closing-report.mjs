import {marketDay} from './calendar.mjs';
import {recapDate,journalAccounts} from './day-recap.mjs';
import {tradingDay} from './market-session.mjs';
import {journalStats,REVIEW_ITEMS} from './journal.mjs';

// Keep the latest report on Overview through the next pre-market.
export function reportDay(now){
  if(tradingDay(marketDay(now)).kind==='unknown')return null;
  const day=recapDate(now);
  return Date.parse(tradingDay(day).optionsClose)<=now?day:null;
}

export function closingReport(day,workspace,synced,strategy){
  const entered=t=>marketDay(t.entryAt)===day;
  const closed=t=>t.exitAt&&marketDay(t.exitAt)===day;
  const accounts=journalAccounts(workspace,synced,t=>entered(t)||closed(t)).map(({trades,...account})=>{
    const entries=trades.filter(entered);
    const stats=journalStats(trades.filter(closed));
    const carried=entries.filter(t=>!t.exitAt||marketDay(t.exitAt)>day).length;
    const failures=REVIEW_ITEMS.map(([key,label])=>({label,count:entries.filter(t=>t.review?.[key]===false).length}))
      .filter(r=>r.count).sort((a,b)=>b.count-a.count);
    const passed=entries.filter(t=>REVIEW_ITEMS.every(([k])=>t.review?.[k]===true)).length;
    const failed=entries.filter(t=>REVIEW_ITEMS.some(([k])=>t.review?.[k]===false)).length;
    return {...account,stats,carried,passed,failed,incomplete:entries.length-passed-failed,failures};
  });
  const setups=strategy?.rows?.filter(r=>r.day===day&&r.qualified)||[];
  const skipped=setups.filter(r=>r.decision==='skip');
  const undecided=setups.filter(r=>!r.decision);
  const waiting=setups.filter(r=>r.decision==='wait');
  const coverage=strategy?.coverage?.find(c=>c.day===day);
  const actions=[];
  if(accounts.some(a=>a.incomplete))actions.push('Complete missing entry checks in the journal.');
  if(accounts.some(a=>a.stats.missingFees))actions.push('Reconcile missing fees before comparing net results.');
  if(undecided.length||waiting.length)actions.push('Review pending setups and record the final decisions in Strategy.');
  if(skipped.length)actions.push('Compare skipped setups with your playbook and note why you passed.');
  if(!strategy)actions.push('Check access to strategy history.');
  else if(!coverage?.scans||coverage.gaps||strategy?.truncated)actions.push('Check setup monitoring and level dates. Scan coverage is incomplete.');
  return {accounts,coverage,confirmed:setups.length,skipped,undecided,waiting,actions};
}
