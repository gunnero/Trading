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

// The fill prices are observations. Extremes from a candle straddling either
// fill could be outside the holding period, so exclude the entire candle.
export function excursions(trade,history){
  const from=Date.parse(trade.entryAt)/1000,to=Date.parse(trade.exitAt)/1000;
  const {entryPrice,exitPrice,position,quantity,multiplier}=trade;
  if(!(from<to)||![entryPrice,quantity,multiplier].every(n=>Number.isFinite(n)&&n>0)||
    !Number.isFinite(exitPrice)||exitPrice<0||!['long','short'].includes(position))return null;
  const sign=position==='short'?-1:1;
  function point(price,source,at){
    const move=(price-entryPrice)*sign;
    return {price,source,at,amount:move*quantity*multiplier,percent:100*move/entryPrice};
  }
  let best=point(entryPrice,'Entry',from),worst=best;
  function observe(p){
    if(p.amount>best.amount)best=p;
    if(p.amount<worst.amount)worst=p;
  }
  const minutes=new Set();
  for(const bar of history?.candles||[]){
    const {timestamp,end,date,ohlc}=bar;
    if(timestamp%60!==0||end!==timestamp+60||timestamp<from||end>to||bar.partial||
      !(end<=Math.min(history.observedThrough??0,bar.observedThrough??Infinity))||
      date!==marketDay(timestamp*1000)||minutes.has(timestamp)||!ohlc||
      ![ohlc[2],ohlc[3]].every(p=>Number.isFinite(p)&&p>0)||ohlc[2]>ohlc[3])continue;
    minutes.add(timestamp);
    observe(point(ohlc[2],'Minute low',timestamp));
    observe(point(ohlc[3],'Minute high',timestamp));
  }
  if(!minutes.size)return null;
  observe(point(exitPrice,'Exit',to));
  return {best,worst,minutes:minutes.size,partial:minutes.size*60<to-from};
}
