import {defaultRules} from '../src/data/scan-rules.mjs';
import {setupSource} from '../src/data/retests.mjs';
import {isExtendedQuote} from '../src/data/quotes.mjs';

// Follow only the original breakout and the rest of its confirmation window.
// An outage, a replacement level sheet or an expired window is not a failed rule.
export function setupLoss(alert,history,at){
  if(!history||history.status!=='ok'||history.symbol!==alert.listing||history.timeframe!==alert.timeframe||
    history.from!==alert.day||history.quote?.sessionDate!==alert.day||isExtendedQuote(history.quote)||
    !alert.source||setupSource(history)!==alert.source||!Number.isFinite(history.through)||
    history.through*1000>at||!Array.isArray(history.bars))return null;
  const rules=alert.ruleVersion?.rules||defaultRules;
  const start=Date.parse(alert.confirmedAt)/1000;
  const bars=history.bars.filter(b=>b.closed===true&&b.sessionDate===alert.day&&b.end>=start&&b.end<=history.through);
  if(bars[0]?.end!==start||bars.at(-1)?.end!==history.through||bars.length>rules.fresh||
    bars.some((bar,i)=>i&&bars[i-1].end!==bar.timestamp))return null;
  const bull=alert.direction==='bullish',edge=bull?alert.zone.high:alert.zone.low;
  const holds=(price,level)=>bull?price>level:price<level;
  function check(price,bar,quote){
    const {ema9,ema21,vwap}=bar.indicators||{};
    if(![price,edge,...(rules.ema?[ema9,ema21]:[]),...(rules.vwap?[vwap]:[])].every(v=>Number.isFinite(v)&&v>0))return null;
    const lost=[];
    if(!holds(price,edge))lost.push('lost breakout edge '+edge);
    if(rules.ema&&!holds(ema9,ema21))lost.push('9 / 21 EMA alignment reversed or flat');
    if(rules.ema&&!holds(price,ema21))lost.push('lost EMA 21');
    if(rules.vwap&&!holds(price,vwap))lost.push('lost session VWAP');
    if(quote&&Math.abs(price-edge)>Math.max(alert.zone.high-alert.zone.low,price*rules.floorPct/100)*rules.widths)lost.push('outside the setup distance');
    if(!lost.length)return null;
    return {price,reason:(quote?'Quote ':'Closed candle ')+price+' · '+lost.join(' · ')};
  }
  const last=bars.at(-1);
  const observed=Date.parse(history.quote.observedAt);
  if(last.end>start&&last.end*1000>=(alert.captured||start*1000)){
    const loss=check(last.close,last,false);
    if(loss)return {...loss,lostAt:new Date(last.end*1000).toISOString()};
  }
  if(!Number.isFinite(observed)||observed<=Math.max(Date.parse(alert.observedAt)||0,start*1000)||
    observed<last.end*1000||observed>at||at-observed>90000)return null;
  const loss=check(history.quote.price,last,true);
  return loss&&{...loss,lostAt:new Date(observed).toISOString()};
}
