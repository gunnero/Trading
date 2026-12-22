import {lastSession} from './session-conditions.mjs';
import {marketDay} from './calendar.mjs';

function check(valid){
  if(!valid)throw Error('Invalid or out-of-session exchange snapshot.');
}
const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000;

// One explicitly mapped universe per file. Never derive missing internals
// from watchlist changes or relabel previous sessions as current readings.
export function normalizeInternals(value,now=Date.now()){
  const {source,exchange,observedAt,sessionDate,delaySeconds,authorized,mapped}=value;
  check(authorized===true&&mapped===true&&typeof source==='string'&&/^[A-Za-z0-9][A-Za-z0-9 .&_-]{0,59}$/.test(source));
  check(['NYSE','NASDAQ'].includes(exchange)&&Number.isInteger(delaySeconds)&&delaySeconds>=0&&delaySeconds<=86400);
  const at=Date.parse(observedAt),session=lastSession(now);
  check(typeof observedAt==='string'&&/^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(observedAt)&&Number.isFinite(at));
  check(session&&sessionDate===session.day&&sessionDate===marketDay(at)&&observedAt.startsWith(sessionDate));
  const close=Date.parse(session.close);
  check(at>=Date.parse(session.open)&&at<=close&&at<=now);
  const tick=value.tick??null,add=value.add??null,trin=value.trin??null;
  for(const n of [tick,add])check(n===null||count(Math.abs(n))&&Number.isSafeInteger(n));
  check(trin===null||Number.isFinite(trin)&&trin>0);
  let breadth=null;
  if(value.breadth!=null){
    const {advancing,declining,unchanged,total}=value.breadth;
    check([advancing,declining,unchanged,total].every(count)&&total>0&&advancing+declining+unchanged===total);
    check(add===null||add===advancing-declining);
    check(tick===null||Math.abs(tick)<=total);
    breadth={advancing,declining,unchanged,total};
    for(const name of ['vwap','ema9','ema21']){
      const indicator=value.breadth[name];
      if(indicator==null)continue;
      const {above,covered}=indicator;
      check(count(above)&&count(covered)&&covered>0&&covered<=total&&above<=covered);
      breadth[name]={above,covered};
    }
    if(breadth.ema9||breadth.ema21){
      const frame=value.breadth.frame;
      check(['2m','5m','15m','30m','1h','4h','D'].includes(frame));
      breadth.frame=frame;
    }
  }
  check(breadth||[tick,add,trin].some(n=>n!==null));
  const status=now>=close?'closed':now-at>120000?'stale':delaySeconds?'delayed':'recent';
  return {status,source,exchange,observedAt,sessionDate,delaySeconds,tick,add,trin,breadth};
}
