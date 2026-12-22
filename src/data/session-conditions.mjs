import {tradingDay,marketSession} from './market-session.mjs';
import {addDays} from './calendar.mjs';

const step=300000;
export function lastSession(now){
  const {today}=marketSession(now);
  for(let i=0;i<=10;i++){
    const day=tradingDay(addDays(today.day,-i));
    if(day.kind==='unknown')return null;
    if(day.kind==='session'&&Date.parse(day.open)<=now)return day;
  }
  return null;
}

// Only compare a continuous run of completed regular-session bars from the
// same opening time. A later device clock cannot finish a stale snapshot.
function history(chart,symbol,day,now){
  if(!day||chart?.status!=='ok'||chart.symbol!==symbol||chart.timeframe!=='5m'||
    !Array.isArray(chart.candles)||chart.quote?.sessionDate!==day.day)return [];
  const start=Date.parse(day.open);
  const delay=Math.max(0,chart.quote.delayMinutes||0)*60000;
  const cutoff=Math.min(now,Date.parse(day.close),Date.parse(chart.fetchedAt)-delay,Date.parse(chart.quote.observedAt));
  const expected=Math.floor((Math.min(now-delay,Date.parse(day.close))-start)/step);
  const bars=chart.candles.filter(c=>c.timestamp*1000>=start&&c.timestamp*1000+step<=cutoff);
  if(bars.length<expected-1||bars.some((bar,i)=>bar.partial||bar.complete===false||
    bar.timestamp*1000!==start+i*step||!bar.ohlc.every(p=>Number.isFinite(p)&&p>0)))return [];
  return bars;
}

export function describeConditions(bars){
  const rows=bars.slice(-12);
  const start=rows[0].ohlc[0];
  const closes=rows.map(row=>row.ohlc[1]);
  const travel=closes.reduce((sum,p,i)=>sum+Math.abs(p-(i?closes[i-1]:start)),0);
  const net=closes.at(-1)-start;
  const efficiency=travel?Math.abs(net)/travel:0;
  const range=100*(Math.max(...rows.map(r=>r.ohlc[3]))-Math.min(...rows.map(r=>r.ohlc[2])))/start;
  const change=100*net/start;
  const state=range>=1?'Volatile':efficiency>=.65&&Math.abs(change)>=.2?
    (change>0?'Trending up':'Trending down'):efficiency<=.3?'Ranging':'Mixed';
  return {state,range,efficiency,change};
}

export function sessionConditions(spy,qqq,now){
  const day=lastSession(now);
  const a=history(spy,'SPY',day,now),b=history(qqq,'QQQ',day,now);
  const count=Math.min(a.length,b.length);
  if(count<6)return null;
  const rows=[a,b].map((bars,i)=>({
    symbol:i?'QQQ':'SPY',provider:(i?qqq:spy).quote.provider,
    bars:bars.slice(0,count),...describeConditions(bars.slice(0,count))
  }));
  return {rows,through:Date.parse(day.open)+step*count,minutes:Math.min(12,count)*5,
    state:rows[0].state===rows[1].state?rows[0].state:'Mixed'};
}

export function relativeSeries({rows}){
  return rows.map(({bars})=>[0,...bars.map(bar=>100*(bar.ohlc[1]/bars[0].ohlc[0]-1))]);
}
