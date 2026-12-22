import {quoteState,spread} from './option-chain.mjs';

export function liquidityGrid(rows,clock,now){
  const values=rows.map(leg=>{
    if(quoteState(leg,clock,now)!=='Live')return [null,null,null,null];
    const read=(field,age=15000)=>{
      const t=leg[field+'At'],n=leg[field];
      return Number.isFinite(t)&&t>=now-age&&t<=now+1000&&Number.isSafeInteger(n)&&n>=0?n:null;
    };
    return [spread(leg).percent,read('bidSize'),read('askSize'),read('volume',300000)];
  });
  // Ties share the same intensity. Missing fields never enter the scale.
  return values.map((row,i)=>({leg:rows[i],cells:row.map((value,col)=>{
    if(value===null)return {};
    const sample=values.map(r=>r[col]).filter(Number.isFinite);
    const low=Math.min(...sample),high=Math.max(...sample);
    const strength=high===low ? 0.4 : col===0?(high-value)/(high-low):(value-low)/(high-low);
    const caution=col===0?value>5:value<(col===3?100:5);
    return {value,strength,caution};
  })}));
}
