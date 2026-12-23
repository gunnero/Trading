import {tradingDay} from './market-session.mjs';

export function participationValues(sample){
  const counts=sample.breadth||sample.issuesCount||sample;
  const up=counts.advancing??counts.up,down=counts.declining??counts.down;
  const total=counts.used??counts.total;
  const ratio=(n,d)=>Number.isFinite(n)&&Number.isFinite(d)&&d>0?100*n/d:null;
  const above=name=>ratio(counts[name]?.above,counts[name]?.covered);
  return {up,down,flat:counts.unchanged??counts.flat,add:sample.add,tick:sample.tick,trin:sample.trin,
    rising:ratio(up,total),falling:ratio(down,total),vwap:above('vwap'),ema9:above('ema9'),ema21:above('ema21')};
}

// Keep the horizontal axis at actual session times. An isolated observation
// stays a dot, and gaps remain blank rather than implying continuous data.
export function participationSeries(samples,metric){
  const day=samples.at(-1)?.sessionDate||samples.at(-1)?.day;
  if(!day)return null;
  const session=tradingDay(day);
  if(session.kind!=='session')return null;
  const start=Date.parse(session.open),end=Date.parse(session.close);
  const points=new Map();
  for(const sample of samples){
    if((sample.sessionDate||sample.day)!==day)continue;
    const at=sample.received?.[metric]??sample.last??Date.parse(sample.observedAt);
    const value=participationValues(sample)[metric];
    if(at>=start&&at<=end&&Number.isFinite(value))points.set(at,{at,value});
  }
  const sorted=[...points.values()].sort((a,b)=>a.at-b.at);
  if(!sorted.length)return null;
  const values=sorted.map(p=>p.value);
  const min=Math.min(...values),max=Math.max(...values);
  return {start,end,min,max,points:sorted.map(({at,value})=>({at,value,x:(at-start)/(end-start),y:max===min?.5:(max-value)/(max-min)}))};
}
