import {quoteState,spread} from './option-chain.mjs';

export const filterFields=[
  ['minDelta','Min |delta|',1],['maxDelta','Max |delta|',1],
  ['minAsk','Min ask ($)'],['maxAsk','Max ask ($)'],['width','Max spread (%)'],
  ['volume','Min volume',null,1],['oi','Min open interest',null,1]
];

export function validFilters(input){
  const out={};
  for(const [key,,max,integer] of filterFields){
    const n=input?.[key];
    if(n===undefined||n==='')continue;
    if(!['string','number'].includes(typeof n)||!Number.isFinite(+n)||+n<0||
      (max&&+n>max)||(integer&&!Number.isSafeInteger(+n)))return null;
    out[key]=+n;
  }
  if(out.minDelta>out.maxDelta||out.minAsk>out.maxAsk)return null;
  return out;
}

export function filterContracts(rows,filters,clock,now){
  if(!filters||!Object.keys(filters).length)return rows;
  const fresh=(at,age)=>Number.isFinite(at)&&at>=now-age&&at<=now+1000;
  return rows.filter(row=>{
    if(quoteState(row,clock,now)!=='Live')return false;
    if(filters.minDelta!=null||filters.maxDelta!=null){
      if(!fresh(row.model?.at,15000)||!Number.isFinite(row.model.delta))return false;
      const d=Math.abs(row.model.delta);
      if(d<filters.minDelta||d>filters.maxDelta)return false;
    }
    if(row.ask<filters.minAsk||row.ask>filters.maxAsk||spread(row).percent>filters.width)return false;
    return ['volume','oi'].every(k=>filters[k]==null||
      (fresh(row[k+'At'],300000)&&Number.isSafeInteger(row[k])&&row[k]>=filters[k]));
  });
}
