import {quoteState} from './option-chain.mjs';

export function feedHealth(rows,clock,now){
  const states=new Map(),ages=[];
  let volume=0,interest=0,models=0;
  const usable=(value,at,limit)=>Number.isFinite(value)&&Number.isFinite(at)&&now-at<=limit&&now-at>=-1000;
  for(const r of rows){
    const state=quoteState(r,clock,now);
    states.set(state,(states.get(state)||0)+1);
    if(state!=='Live')continue;
    ages.push(Math.max(0,now-Math.min(r.bidAt,r.askAt)));
    if(usable(r.volume,r.volumeAt,300000))volume++;
    if(usable(r.oi,r.oiAt,300000))interest++;
    if(usable(r.model?.delta,r.model?.at,15000))models++;
  }
  return {states:[...states],live:ages.length,volume,interest,models,oldest:ages.length?Math.max(...ages):null};
}
