import {marketDay,validDay} from './calendar.mjs';
import {chartableEntry,isEquityKey} from './instruments.mjs';
import {LEVEL_LISTINGS} from './level-listings.mjs';
import {tradingDay} from './market-session.mjs';

export const TRADE_CHART_FRAMES=['2m','5m','15m'];
export function tradeListings(symbol,watchlist){
  const matches=watchlist.filter(row=>row.symbol===symbol&&chartableEntry(row));
  return matches.length?matches:LEVEL_LISTINGS[symbol]?[LEVEL_LISTINGS[symbol]]:[];
}
export function tradeDates(trade){return {from:marketDay(trade.entryAt),to:marketDay(trade.exitAt||trade.entryAt)};}
export function tradeUsesExtendedHours(trade){
  return [trade?.entryAt,trade?.exitAt].filter(Boolean).some(value=>{
    const time=Date.parse(value),day=tradingDay(marketDay(time));
    return day.kind==='session'&&(time>=Date.parse(day.pre)&&time<Date.parse(day.open)||time>Date.parse(day.close)&&time<=Date.parse(day.post));
  });
}
export function validTradeHistory(symbol,frame,from,to){
  return isEquityKey(symbol)&&TRADE_CHART_FRAMES.includes(frame)&&validDay(from)&&validDay(to)&&from<=to&&(Date.parse(to)-Date.parse(from))/86400000<=30;
}
// A covering bar is optional. The execution time is always the saved instant.
export function executionMarkers(trade,candles,observedThrough){
  return [['entry',trade.entryAt],['exit',trade.exitAt]].filter(([,at])=>at).map(([kind,at])=>{
    const time=Date.parse(at)/1000;
    const bar=candles.find(c=>c.timestamp<=time&&time<c.end)||candles.find(c=>c.end===time&&c.end===c.sessionEnd);
    const available=!!bar&&time<=Math.min(observedThrough,bar.observedThrough??observedThrough);
    return {kind,time,available,bar:available?bar:null};
  });
}
export function tradeAxisRange(trade,candles,frame){
  const padding=Number.parseInt(frame)*60000*6;
  const first=candles[0].timestamp*1000,last=candles.at(-1).end*1000;
  const entry=Date.parse(trade.entryAt),exit=Date.parse(trade.exitAt||trade.entryAt);
  return [entry<first?entry-padding:first,exit>last?exit+padding:last];
}
export function tradeViewport(trade,candles,frame){
  const padding=Number.parseInt(frame)*60000*6;
  const [first,last]=tradeAxisRange(trade,candles,frame);
  const start=Math.max(first,Date.parse(trade.entryAt)-padding),end=Math.min(last,Date.parse(trade.exitAt||trade.entryAt)+padding);
  // Include the nearest market context when the whole trade falls outside the source history.
  return [Math.min(start,Math.max(first,candles.at(-1).timestamp*1000-padding)),
    Math.max(end,Math.min(last,candles[0].end*1000+padding))];
}
