import {tradingDay} from './market-session.mjs';
import {evaluateRetest} from './retests.mjs';
import {ema,sessionVwap} from './indicators.mjs';

// One hypothetical share. The trigger sees only the completed history prefix.
export function testSession(history,day,instrument,rules,terms){
  const invalid=reason=>({day,reason});
  if(instrument?.sourceDate!==day||!instrument.zones?.some(z=>z.type!=='G'))return invalid('No same-day levels');
  if(!['ok','stale'].includes(history?.status)||history.timeframe!=='2m'||!history.candles?.length)return invalid('No matching 2m history');
  const schedule=tradingDay(day),start=Date.parse(schedule.open)/1000,end=Date.parse(schedule.close)/1000;
  if(schedule.kind!=='session'||!(history.observedThrough>=end))return invalid('Session incomplete');
  if(![terms.fee,terms.spread,terms.slip].every(n=>Number.isFinite(n)&&n>=0&&n<=100))return invalid('Check costs');
  const rows=history.candles.filter(r=>r.complete===true&&!r.partial&&r.end<=end&&r.ohlc?.length===4&&r.ohlc.every(Number.isFinite))
    .sort((a,b)=>a.end-b.end);
  const today=rows.filter(r=>r.sessionDate===day);
  if(today.length!==(end-start)/120||today.some((r,i)=>r.start!==start||r.timestamp!==start+120*i||r.end!==r.timestamp+120))return invalid('Missing or repeated candles');
  const closes=rows.map(r=>r.ohlc[1]),short=ema(closes,9),long=ema(closes,21),vw=sessionVwap(rows);
  const bars=rows.map(({timestamp,end,sessionDate,ohlc:[open,close,low,high]},i)=>({
    timestamp,end,sessionDate,open,close,low,high,closed:true,indicators:{ema9:short[i],ema21:long[i],vwap:vw[i]}
  }));
  const offset=bars.length-today.length;
  if(rules.ema&&offset<20||rules.vwap&&vw.slice(offset).some(v=>!Number.isFinite(v)))return invalid('Missing indicator history');
  for(let i=offset;i<bars.length-1;i++){
    const bar=bars[i];
    const result=evaluateRetest(instrument,day,{status:'ok',timeframe:'2m',through:bar.end,
      quote:{price:bar.close,sessionDate:day},bars:bars.slice(Math.max(0,offset-1),i+1)},bar.end*1000,{rules});
    if(result.stage!=='confirmed')continue;
    const entry=bars[i+1].open,exit=bars.at(-1).close;
    const costs=terms.spread+2*(terms.fee+terms.slip);
    return {day,direction:result.direction,at:bar.end,entry,exit,costs,net:(exit-entry)*(result.direction==='bullish'?1:-1)-costs};
  }
  return invalid('No eligible confirmation');
}
