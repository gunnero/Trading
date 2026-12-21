import {marketDay} from './calendar.mjs';
import {tradingDay} from './market-session.mjs';

export const marketKeys=['QQQ','SPY','NQ','ES','VIX'];
export function crossMarket(quotes,now){
  const today=marketDay(now),session=tradingDay(today);
  const open=now>=Date.parse(session.open)&&now<Date.parse(session.close);
  const rows=marketKeys.map(key=>{
    const item=quotes[key],q=item?.quote;
    const stamp=typeof q?.observedAt==='number'?q.observedAt:Date.parse(q?.observedAt);
    const change=q?.changePercent;
    const state=!q||!Number.isFinite(change)||!Number.isFinite(stamp)?'Unavailable':
      item.status!=='ok'||q.sessionDate!==today||marketDay(stamp)!==today||stamp>now+5000||now-stamp>90000?'Stale':
      !q.live?'Delayed':!open||stamp<Date.parse(session.open)||['pre','post'].includes(q.sessionType)?'Outside session':'Live';
    return {key,state,change,stamp,provider:q?.provider,contract:q?.providerSymbol};
  });
  const eligible=rows.filter(r=>r.state==='Live');
  const votes=eligible.map(r=>Math.sign(r.change)*(r.key==='VIX'?-1:1));
  const mixed=votes.includes(1)&&votes.includes(-1);
  const summary=!open?'Regular session closed':mixed?'Conflicting directions':
    votes.length<5?'Incomplete coverage':votes.includes(0)?'Flat reading':votes[0]===1?'Aligned up · VIX down':'Aligned down · VIX up';
  return {rows,summary,count:votes.length};
}
