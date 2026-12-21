import {tradingDay} from './market-session.mjs';
import {marketDay} from './calendar.mjs';

const step={'2m':120,'5m':300,'15m':900,'30m':1800,'1h':3600,'4h':14400};
export function linkedClose(candle,frame,history,key,now){
  if(!candle||!step[frame]||!Number.isInteger(candle.timestamp))return null;
  const date=marketDay(candle.timestamp*1000),session=tradingDay(date);
  if(session.kind!=='session'||candle.timestamp<Date.parse(session.open)/1000||candle.timestamp>=Date.parse(session.close)/1000)return null;
  const end=Math.min(candle.timestamp+step[frame],Date.parse(session.close)/1000);
  if(candle.partial||end*1000>now)return {end,reason:'Candle still forming'};
  const unavailable={end,reason:'No matching premium close'};
  if(history?.key!==key||history.day!==date)return unavailable;
  const seconds=parseInt(history.frame,10)*60;
  const bar=history.candles?.find(b=>b.timestamp===end-seconds);
  if(!bar||bar.partial||bar.date!==date||bar.end!==end||
     !(end<=Math.min(history.observedThrough??0,bar.observedThrough??Infinity))||
     !Number.isFinite(bar.ohlc?.[1])||bar.ohlc[1]<=0)return unavailable;
  return {end,price:bar.ohlc[1],underlying:candle.ohlc[1]};
}
