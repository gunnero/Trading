import {validDay} from './calendar.mjs';
import {tradingDay,exchangeInstant} from './market-session.mjs';

export const worldMarkets={
  FTSE:{name:'FTSE 100',symbol:'^FTSE',currency:'GBP',zone:'Europe/London'},
  DAX:{name:'DAX',symbol:'^GDAXI',currency:'EUR',zone:'Europe/Berlin'},
  NIKKEI:{name:'Nikkei 225',symbol:'^N225',currency:'JPY',zone:'Asia/Tokyo'},
  EURUSD:{name:'EUR/USD',symbol:'EURUSD=X',currency:'USD',zone:'UTC',fx:true},
  GBPUSD:{name:'GBP/USD',symbol:'GBPUSD=X',currency:'USD',zone:'UTC',fx:true}
};
export function boardProfile(value,keys,comparisons,panels){
  if(!value||typeof value.name!=='string'||!value.name.trim()||value.name.length>48)return null;
  const valid=(list,options)=>Array.isArray(list)&&new Set(list).size===list.length&&list.every(k=>options.includes(k));
  if(!valid(value.pins,keys)||!valid(value.compare,comparisons)||value.compare.length<2||
     !valid(value.panels,panels)||value.panels.length!==panels.length||![10,20,60].includes(value.period))return null;
  return {name:value.name.trim(),pins:value.pins,compare:value.compare,panels:value.panels,period:value.period};
}

// Explicit release timestamps only. No interpolation, incomplete bars,
// overnight gaps or substitute times for announcements before market open.
export function eventWindow(candles,at,minutes){
  if(!Number.isFinite(at)||![5,15,30].includes(minutes)||!Array.isArray(candles))return null;
  const before=candles.findIndex(r=>r.end*1000===at);
  if(before<0)return null;
  const rows=candles.slice(before,before+minutes/5+1);
  if(rows.length!==minutes/5+1||rows.some((r,i)=>!r.complete||r.partial||r.ohlc?.[1]<=0||
    !Number.isFinite(r.ohlc?.[1])||r.end!==at/1000+300*i||r.timestamp!==r.end-300||r.sessionDate!==rows[0].sessionDate))return null;
  return 100*(rows.at(-1).ohlc[1]/rows[0].ohlc[1]-1);
}

export function matchedSeries(points,daily,keys){
  return points.filter(p=>validDay(p.date)&&Number.isFinite(p.score)&&p.score>=0&&p.score<=100&&
    keys.every(k=>Number.isFinite(daily[k]?.values.get(p.date)?.close))).sort((a,b)=>a.date.localeCompare(b.date)).slice(-30);
}

export function announcementClock(e){
  if(!validDay(e.date))return {};
  const session=tradingDay(e.date);
  // A premarket window has no exact start. Use the first minute of the
  // published New York date as a conservative, explicit planning reference.
  if(session.kind==='session'&&['during','after'].includes(e.window)){
    return e.window==='after'?{reference:Date.parse(session.close),anchor:'market close'}:
      {reference:Date.parse(session.open),anchor:'market open'};
  }
  return {reference:Date.parse(exchangeInstant(e.date,0)),anchor:'report day starts in NY'};
}
export function appendBreadth(rows,item){
  if(!item.used||!item.day||!Number.isFinite(item.last))return rows;
  return [...rows.filter(r=>r.day===item.day&&Math.floor(r.last/60000)!==Math.floor(item.last/60000)),item]
    .sort((a,b)=>a.last-b.last).slice(-420);
}
