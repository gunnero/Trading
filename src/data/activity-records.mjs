import {marketDay,validDay} from './calendar.mjs';

// Browser-local leaders from verified unusual matches only. Never retain quotes,
// account balances, notes or fills, and never use this history for live screens.
const prefix='trading-desk.observed.v1.';
export function activityLeaders(stored,day,incoming=[],at){
  const best=new Map();
  function keep(row){
    if(!row||typeof row.key!=='string'||!row.key||typeof row.symbol!=='string'||!validDay(row.expiry)||
      !['C','P'].includes(row.right)||!Number.isFinite(row.strike)||row.strike<=0||
      !Number.isSafeInteger(row.oi)||row.oi<0||!Number.isSafeInteger(row.volume)||row.volume<=row.oi||
      !Number.isFinite(row.at)||!Number.isFinite(new Date(row.at).getTime())||marketDay(row.at)!==day)return;
    if(!best.has(row.key)||row.volume>best.get(row.key).volume)best.set(row.key,row);
  }
  if(Array.isArray(stored))stored.forEach(keep);
  for(const {key,symbol,expiry,strike,right,oi,volume} of incoming)keep({key,symbol,expiry,strike,right,oi,volume,at});
  return [...best.values()].sort((a,b)=>b.volume-a.volume).slice(0,60);
}

let pruned;
export function observedActivity(day,incoming=[],at){
  try{
    const key=prefix+day,raw=localStorage.getItem(key);
    const rows=activityLeaders(JSON.parse(raw),day,incoming,at);
    if(incoming.length){
      const next=JSON.stringify(rows);
      if(next!==raw)localStorage.setItem(key,next);
      if(pruned!==day){
        const dates=Object.keys(localStorage).filter(k=>k.startsWith(prefix)&&validDay(k.slice(prefix.length)));
        for(const old of dates.sort().reverse().slice(20))localStorage.removeItem(old);
        pruned=day;
      }
    }
    return rows;
  }catch{return null;}
}
