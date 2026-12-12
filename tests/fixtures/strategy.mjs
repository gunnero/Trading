import {tradingDay} from '../../src/data/market-session.mjs';
export const day='2026-12-10',start=Date.parse(tradingDay(day).open)/1000;
export function scanWorkspace(){
  return {levelText:'LVLS '+day+'\nQQQ|30min|S 101-100\nSPY|4h|S 101-100',watchText:'###FUND,NASDAQ:QQQ,AMEX:SPY'};
}
export function history(symbol,count,{conflict=false,price=101.2}={}){
  const bars=Array.from({length:count},(_,i)=>({
    timestamp:start+i*120,end:start+(i+1)*120,sessionDate:day,open:i<2?100.5:101.2,
    close:i===0?100.5:i>4?101.3:101.2,low:100.5,high:101.5,closed:true,volume:123,
    indicators:{ema9:101,ema21:100.8,vwap:conflict?102:100.7}
  }));
  const through=bars.at(-1)?.end;
  return {status:'ok',symbol,timeframe:'2m',from:day,provider:'Fixture',bars,through,
    coverage:{expected:count,received:count},quote:{price,observedAt:new Date(through*1000).toISOString(),sessionDate:day}};
}
export const paper={enabled:true,capital:1000,risk:20,daily:1,slippage:5,fee:0.5};
