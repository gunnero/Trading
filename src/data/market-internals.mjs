import {tradingDay} from './market-session.mjs';
import {lastSession} from './session-conditions.mjs';
import {marketDay} from './calendar.mjs';

function check(valid){
  if(!valid)throw Error('Invalid or out-of-session exchange snapshot.');
}
const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000;

// One explicitly mapped universe per file. Never derive missing internals
// from watchlist changes or relabel previous sessions as current readings.
export function normalizeInternals(value,now=Date.now()){
  return normalize(value,now,lastSession(now));
}

function normalize(value,now,session){
  const {source,exchange,observedAt,sessionDate,delaySeconds,authorized,mapped}=value;
  check(authorized===true&&mapped===true&&typeof source==='string'&&/^[A-Za-z0-9][A-Za-z0-9 .&_-]{0,59}$/.test(source));
  check(['NYSE','NASDAQ'].includes(exchange)&&Number.isInteger(delaySeconds)&&delaySeconds>=0&&delaySeconds<=86400);
  const at=Date.parse(observedAt);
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

// Server sources are restricted to the most recent regular session. A file
// explicitly opened for local review may describe an earlier, labelled day.
export const maxSeriesBytes=1024*1024;
export function normalizeSeries(value,now=Date.now(),historical=false){
  const items=Array.isArray(value)?value:[value];
  check(items.length&&items.length<=1600);
  const first=items[0];
  check(typeof first?.sessionDate==='string'&&/^\d{4}-\d\d-\d\d$/.test(first.sessionDate));
  const session=historical?tradingDay(first.sessionDate):lastSession(now);
  check(session?.kind==='session');
  const times=new Set(),frames=new Set();
  const points=items.map(item=>{
    const point=normalize(item,now,session);
    check(point.source===first.source&&point.exchange===first.exchange);
    const at=Date.parse(point.observedAt);
    check(!times.has(at));
    times.add(at);
    if(point.breadth?.frame)frames.add(point.breadth.frame);
    check(frames.size<=1);
    return point;
  });
  return points.sort((a,b)=>Date.parse(a.observedAt)-Date.parse(b.observedAt));
}

export function addObservations(previous,incoming){
  if(!incoming.length)return previous;
  const {source,exchange,sessionDate}=incoming.at(-1);
  const grouped=new Map();
  for(const point of [...previous,...incoming]){
    if(point.source!==source||point.exchange!==exchange||point.sessionDate!==sessionDate)continue;
    const stamp=Date.parse(point.observedAt),minute=Math.floor(stamp/60000);
    const old=grouped.get(minute);
    if(!old||Date.parse(old.observedAt)<=stamp)grouped.set(minute,point);
  }
  return [...grouped.values()].sort((a,b)=>Date.parse(a.observedAt)-Date.parse(b.observedAt)).slice(-391);
}
