import {marketDay} from './calendar.mjs';

// A minute candle is identified by its start. Require the exact scheduled
// closing boundary after the horizon, even when the next trade came later.
export function exitCheckpoints(trade,history){
  const exit=Date.parse(trade.exitAt),price=trade.exitPrice;
  if(!Number.isFinite(exit)||!Number.isFinite(price)||price<=0)return [];
  const day=marketDay(exit);
  const byEnd=new Map(history?.candles?.map(b=>[b.end,b]));
  return [1,5,15].map(minutes=>{
    const end=Math.ceil(exit/60000)*60+minutes*60;
    const bar=byEnd.get(end),close=bar?.ohlc?.[1];
    const through=Math.min(history?.observedThrough??0,bar?.observedThrough??Infinity);
    const valid=bar&&bar.timestamp===end-60&&bar.date===day&&marketDay((end-1)*1000)===day&&
      !bar.partial&&end<=through&&Number.isFinite(close)&&close>0;
    if(!valid)return {minutes,end};
    return {minutes,end,close,change:100*(close-price)/price};
  });
}
