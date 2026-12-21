import {quoteState,spread} from './option-chain.mjs';

export function healthReading(leg,stock,clock,now){
  if(quoteState(leg,clock,now)!=='Live')return null;
  const fresh=t=>Number.isFinite(t)&&t>=now-15000&&t<=now+1000;
  const size=field=>fresh(leg[field+'At'])&&Number.isFinite(leg[field])&&leg[field]>=0?leg[field]:null;
  const price=stock?.mode===1&&!stock.issue&&!stock.cached&&fresh(stock.tradeTime)&&Number.isFinite(stock.last)&&stock.last>0?stock.last:null;
  return {key:leg.key,right:leg.right,at:now,bidAt:leg.bidAt,askAt:leg.askAt,day:clock.today,...spread(leg),
    bid:size('bidSize'),ask:size('askSize'),price,tradeTime:stock?.tradeTime};
}

export function healthWindow(samples,next){
  if(!next)return [];
  const last=samples.at(-1);
  if(!last||last.key!==next.key||last.day!==next.day||next.at<last.at||next.at-last.at>15000||
    next.bidAt<last.bidAt||next.askAt<last.askAt)return [next];
  const keep=samples.filter(s=>s.at>=next.at-60000);
  if(last.at===next.at)keep.pop();
  return [...keep,next].slice(-125);
}

export function deterioration(samples){
  const first=samples[0],current=samples.at(-1),flags=[];
  if(!first||first===current)return flags;
  const pct=v=>Number(v.toFixed(2))+'%';
  if(current.width>first.width&&current.percent-first.percent>=2)
    flags.push('Spread widened '+pct(first.percent)+' → '+pct(current.percent));
  for(const side of ['bid','ask']){
    if(first[side]>=5&&current[side]!=null&&current[side]<5&&current[side]<=first[side]/2)
      flags.push((side==='bid'?'Bid':'Ask')+' size fell '+first[side]+' → '+current[side]);
  }
  if(first.price&&current.price&&current.tradeTime>first.tradeTime&&
      (current.askAt>first.askAt||current.bidAt>first.bidAt)){
    const move=100*(current.price/first.price-1),premium=100*(current.mid/first.mid-1);
    if((current.right==='C'?move:-move)>=.05&&premium<=-2)
      flags.push('Underlying '+(move>0?'+':'')+pct(move)+' · mid '+pct(premium));
  }
  return flags;
}
