import {marketDay,validDay} from './calendar.mjs';
import {tradingDay} from './market-session.mjs';

// Returned only for an explicit one-minute comparison request. A concurrent
// edit must never attach another saved trade's prices to the selected contract.
export function optionIdentity(t){
  return JSON.stringify([t.id,t.symbol,t.expiration,t.strike,t.optionType,t.multiplier,t.entryAt,t.exitAt]);
}

export function matchesSession(trade,symbol,day){
  return trade?.symbol===symbol&&validDay(day)&&validDay(trade.expiration)&&day<=trade.expiration&&
    Number.isFinite(Date.parse(trade.entryAt))&&marketDay(trade.entryAt)<=day&&
    (!trade.exitAt||Number.isFinite(Date.parse(trade.exitAt))&&marketDay(trade.exitAt)>=day);
}

// Compare closes at the precise modeled instants. A trade in the minute
// beginning at the entry timestamp was not yet known at that instant.
export function comparePremium(history,trade,symbol,day,fill){
  if(!matchesSession(trade,symbol,day))return {reason:'Choose a contract covering this symbol and session.'};
  if(history?.comparison!==optionIdentity(trade))return {reason:'Trade identity changed. Reload the journal.'};
  if(!['archived','ok','stale'].includes(history.status)||!Array.isArray(history.candles))return {reason:'No premium history.'};
  const session=tradingDay(day);
  const {at,exitAt}=fill;
  if(session.kind!=='session'||![at,exitAt].every(t=>Number.isSafeInteger(t)&&t%60===0)||
     at>=exitAt||at*1000<Date.parse(session.open)||exitAt*1000>Date.parse(session.close))
    return {reason:'Invalid session boundaries.'};
  const available=new Map();
  for(const bar of history.candles){
    if(!Number.isSafeInteger(bar?.end)||bar.end%60!==0||bar.end<at||bar.end>exitAt)continue;
    if(available.has(bar.end))return {reason:'Repeated premium timestamps.'};
    available.set(bar.end,null);
    if(bar.end!==bar.timestamp+60||bar.partial!==false||bar.date!==day||!Number.isFinite(history.observedThrough)||
       !Number.isFinite(bar.observedThrough)||bar.end>Math.min(history.observedThrough,bar.observedThrough)||
       !Number.isFinite(bar.volume)||bar.volume<=0||!Array.isArray(bar.ohlc)||bar.ohlc.length!==4||
       !bar.ohlc.every(value=>Number.isFinite(value)&&value>0))continue;
    const [open,close,low,high]=bar.ohlc;
    if(low<=Math.min(open,close)&&high>=Math.max(open,close))available.set(bar.end,close);
  }
  const entry=available.get(at)??null,exit=available.get(exitAt)??null;
  const missing=(exitAt-at)/60+1-[...available.values()].filter(Number.isFinite).length;
  return {entry,exit,missing,change:missing?null:exit-entry};
}
