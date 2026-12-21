import {addDays,marketDay,validDay} from './calendar.mjs';
import {journalAccounts} from './day-recap.mjs';
import {journalStats} from './journal.mjs';
import {daysToExpiry} from './option-chain.mjs';
import {setupKind} from './weekly-report.mjs';

const hour=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',hourCycle:'h23'});
const unknown='Unavailable';
function direction(day,at){
  if(!day||at<day.open+300||at>=day.close)return null;
  // Require the latest elapsed 5m interval, even when source history has gaps.
  const n=Math.floor((at-day.open)/300);
  const bar=day.bars[n-1],first=day.bars[0];
  const open=first?.ohlc?.[0],close=bar?.ohlc?.[1];
  if(bar?.end!==day.open+n*300||![open,close].every(n=>Number.isFinite(n)&&n>0))return null;
  return Math.sign(close-open);
}

export function analyzeTrades({day,days,workspace,synced,group,spreads=[],qqq=[],spy=[]}){
  const start=days?addDays(day,1-days):'';
  const accounts=journalAccounts(workspace,synced,t=>{
    if(!t.exitAt)return false;
    const exit=marketDay(t.exitAt);
    return exit>=start&&exit<=day;
  });
  const widths=new Map(spreads.map(x=>[x.id,x.percent]));
  const sessions=rows=>new Map(rows.map(d=>[d.date,d]));
  const q=sessions(qqq),s=sessions(spy);
  function label(t,source){
    if(group==='setup')return setupKind(t);
    if(group==='spread'){
      const v=source==='IBKR sync'&&t.id?widths.get(t.id):undefined;
      if(!Number.isFinite(v)||v<0)return unknown;
      return v<=2+1e-9?'≤ 2%':v<=5+1e-9?'Over 2% to 5%':'Over 5%';
    }
    const at=Date.parse(t.entryAt);
    if(!Number.isFinite(at))return unknown;
    if(group==='time')return hour.format(at)+':00 NY';
    const date=marketDay(at);
    if(group==='expiry'){
      if(!validDay(t.expiration))return unknown;
      const dte=daysToExpiry(date,t.expiration);
      return dte<0?unknown:dte===0?'0 DTE':dte===1?'1 DTE':dte<=7?'2–7 DTE':'8+ DTE';
    }
    const a=direction(q.get(date),at/1000),b=direction(s.get(date),at/1000);
    if(a===null||b===null)return unknown;
    return a===1&&b===1?'Both above open':a===-1&&b===-1?'Both below open':'Mixed or flat';
  }
  return accounts.map(({trades,...account})=>{
    const basis=trades.some(t=>t.fees===null)?'gross':'net';
    const buckets=new Map();
    for(const trade of trades){
      const key=label(trade,account.source);
      if(!buckets.has(key))buckets.set(key,[]);
      buckets.get(key).push(trade);
    }
    const rows=[...buckets].map(([name,items])=>{
      const stats=journalStats(items);
      return {name,count:stats.closed,wins:stats.wins,winRate:stats.winRate,total:stats[basis],average:stats[basis]/stats.closed};
    }).sort((a,b)=>Number(a.name===unknown)-Number(b.name===unknown)||a.name.localeCompare(b.name,'en'));
    return {...account,count:trades.length,basis,rows};
  });
}
