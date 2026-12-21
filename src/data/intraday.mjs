import {marketDay} from './calendar.mjs';
import {tradingDay} from './market-session.mjs';

// Only contiguous regular-session bars starting at the exchange open are usable.
export function sessionRows(candles=[],now=Date.now()){
  const days=new Map();
  for(const bar of candles){
    if(!bar.complete||bar.partial||bar.end*1000>now||bar.end-bar.timestamp!==300)continue;
    const date=bar.sessionDate;
    if(!days.has(date)){
      const session=tradingDay(date);
      days.set(date,{date,open:Date.parse(session.open)/1000,close:Date.parse(session.close)/1000,bars:[],gap:false});
    }
    const day=days.get(date);
    if(bar.timestamp<day.open||bar.end>day.close)continue;
    if(bar.timestamp===day.open+day.bars.length*300)day.bars.push(bar);
    else day.gap=true;
  }
  return [...days.values()].filter(d=>d.bars.length).reverse();
}

export function relativeVolume(days,now){
  const today=marketDay(now),current=days.find(d=>d.date===today);
  if(!current)return {reason:'Waiting for today’s first complete 5m bar'};
  const count=Math.floor((Math.min(now/1000,current.close)-current.open)/300);
  if(count!==current.bars.length)return {reason:'Waiting for complete 5m coverage'};
  function volume(day){
    if(day.bars.length<count)return null;
    const sample=day.bars.slice(0,count);
    if(sample.some(b=>!Number.isFinite(b.volume)||b.volume<0))return null;
    return sample.reduce((sum,b)=>sum+b.volume,0);
  }
  const total=volume(current);
  if(total===null)return {reason:'Missing volume today'};
  const samples=days.filter(d=>d.date<today).map(volume).filter(Number.isFinite).slice(0,10);
  if(samples.length<3)return {reason:'Need 3 comparable sessions'};
  const mean=samples.reduce((sum,n)=>sum+n,0)/samples.length;
  if(!mean)return {reason:'No baseline volume'};
  return {total,mean,ratio:total/mean,sessions:samples.length,through:current.bars.at(-1).end*1000};
}
