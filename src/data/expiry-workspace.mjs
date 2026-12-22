import {quoteState,spread,closest,positive} from './option-chain.mjs';
import {fresh} from './chain-study.mjs';

export const chainSorts={
  ascending:'Strike ↑',descending:'Strike ↓',
  'C-volume':'Call volume ↓','P-volume':'Put volume ↓',
  'C-oi':'Call open interest ↓','P-oi':'Put open interest ↓',
  'C-width':'Call width % ↑','P-width':'Put width % ↑'
};
export function strikeOrder(strikes,sort,rows,clock,now){
  const [side,field]=sort.split('-');
  const values=new Map();
  if(field)for(const row of rows){
    if(row.right!==side||quoteState(row,clock,now)!=='Live')continue;
    if(field==='width')values.set(row.strike,spread(row).percent);
    else if(fresh(row[field+'At'],now,300000)&&Number.isSafeInteger(row[field])&&row[field]>=0)
      values.set(row.strike,-row[field]);
  }
  return [...strikes].sort((a,b)=>(values.get(a)??Infinity)-(values.get(b)??Infinity)||(sort==='descending'?b-a:a-b));
}

export function latestExpiries(records){
  const result=new Map();
  for(const sample of records)if(!result.has(sample.expiry)||sample.at>result.get(sample.expiry).at)result.set(sample.expiry,sample);
  return result;
}
export function comparison(samples,right,strike){
  return samples.map(sample=>{
    const available=sample.rows.filter(r=>r.right===right&&positive(r.strike));
    const target=strike===''?closest(available.map(r=>r.strike),sample.spot):Number(strike);
    const row=available.find(r=>r.strike===target);
    return {...sample,target,row,quote:row?spread(row):null};
  });
}
