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
export function fillSide(position,kind){
  return (position==='long')===(kind==='entry')?'buy':'sell';
}
// Bars are drawn at their opening timestamp. Keep marker.time for the exact fill clock.
export function replayFillPoint(trade,marker,option,cfd=false){
  if(cfd)return [marker.time*1000,marker.kind==='entry'?trade.entryPrice:trade.exitPrice];
  const time=(marker.bar?.timestamp??marker.time)*1000;
  if(option)return [time,marker.kind==='entry'?trade.entryPrice:trade.exitPrice];
  const wick=fillSide(trade.position,marker.kind)==='buy'?2:3;
  return [time,marker.bar?.ohlc[wick]??null];
}
export const replayFrameMs=frame=>frame==='D'?86_400_000:frame==='1h'?3_600_000:Number.parseInt(frame)*60_000;
export function tradeAxisRange(trade,candles,frame){
  const padding=replayFrameMs(frame)*6;
  const first=candles[0].timestamp*1000,last=candles.at(-1).end*1000;
  const entry=Date.parse(trade.entryAt),exit=Date.parse(trade.exitAt||trade.entryAt);
  return [entry<first?entry-padding:first,exit>last?exit+padding:last];
}
export function tradeReplayRanges(trade,candles,frame){
  const barMs=replayFrameMs(frame);
  const padding=barMs*6;
  const entry=Date.parse(trade.entryAt),exit=Date.parse(trade.exitAt||trade.entryAt);
  const start=entry-padding,end=exit+padding;
  const nearby=candles.filter(c=>c.end*1000>start&&c.timestamp*1000<end);
  if(nearby.length){
    const [min,max]=tradeAxisRange(trade,candles,frame);
    const playback=[Math.max(min,start,nearby[0].timestamp*1000-padding),
      Math.min(max,end,nearby.at(-1).end*1000+padding)];
    // Shift the wider view inward at session edges to use the available candles.
    const left=Math.min(candles[0].timestamp*1000,playback[0]);
    const right=Math.max(candles.at(-1).end*1000,playback[1]);
    const width=Math.min(right-left,Math.max(playback[1]-playback[0],42*barMs));
    const from=Math.max(left,Math.min((playback[0]+playback[1]-width)/2,right-width));
    return {viewport:[from,from+width],playback};
  }
  // With no nearby prices, show the closest recorded session. Leave fills at their original instants.
  const distance=c=>Math.max(entry-c.end*1000,c.timestamp*1000-exit,0);
  const closest=candles.reduce((best,c)=>distance(c)<distance(best)?c:best);
  const session=closest.sessionDate||closest.date;
  const rows=candles.filter(c=>(c.sessionDate||c.date)===session);
  const sessionRange=[rows[0].timestamp*1000,rows.at(-1).end*1000];
  return {viewport:sessionRange,playback:sessionRange};
}
export function tradeViewport(trade,candles,frame){
  return tradeReplayRanges(trade,candles,frame).viewport;
}
