import {quoteState,spread,closest,positive} from './option-chain.mjs';
import {validDay} from './calendar.mjs';

export function contractQuery(text,listings,first){
  const match=/^([A-Z.:0-9]+)\s+(\d{4}-\d\d-\d\d)\s+(\d+(?:\.\d+)?)\s*(C|CALL|P|PUT)$/.exec(text.trim().toUpperCase());
  if(!match||!validDay(match[2])||match[2]<first||!positive(+match[3])||+match[3]>=100000)return null;
  const ids=[...listings].filter(([id,e])=>id===match[1]||e.symbol===match[1]);
  return ids.length===1?{listing:ids[0][0],expiry:match[2],strike:+match[3],right:match[4][0]}:null;
}
export const fresh=(at,now,age=15000)=>Number.isFinite(at)&&at>=now-age&&at<=now+1000;
export const modelOk=(row,now)=>row.mode===1&&!row.cached&&!row.issue&&fresh(row.model?.at,now);
export function rankActivity(rows,clock,now){
  const pool=rows.filter(r=>quoteState(r,clock,now)==='Live'&&fresh(r.volumeAt,now,300000)&&
    fresh(r.bidSizeAt,now)&&fresh(r.askSizeAt,now)&&[r.volume,r.askSize,r.bidSize].every(n=>Number.isSafeInteger(n)&&n>=0));
  const measures=pool.map(r=>[-spread(r).percent,r.volume,Math.min(r.bidSize,r.askSize),fresh(r.tradeTime,now,60000)?1:0]);
  return pool.map((row,i)=>{
    const points=measures[i].reduce((sum,n,j)=>sum+measures.filter(values=>values[j]<n).length,0);
    return {row,points};
  }).sort((a,b)=>b.points-a.points||a.row.strike-b.row.strike);
}
export function expirationRange(chain,clock,now){
  const stock=chain.stock;
  if(!clock.open||stock?.mode!==1||stock.issue||!positive(stock.last)||!fresh(stock.tradeTime,now)||chain.cached||chain.status!=='ready')return null;
  const strike=closest(chain.strikes,stock.last);
  const legs=['C','P'].map(side=>chain.contracts.find(r=>r.right===side&&r.strike===strike&&r.expiry===chain.expiry&&r.symbol===chain.symbol&&r.listing===chain.listing));
  if(!legs.every(leg=>quoteState(leg,clock,now)==='Live'))return null;
  const premium=legs.reduce((total,row)=>total+spread(row).mid,0);
  return {strike,premium,low:Math.max(0,strike-premium),high:strike+premium};
}
export function exposure(rows,spot,now){
  if(!positive(spot))return null;
  const usable=rows.filter(row=>modelOk(row,now)&&Number.isFinite(row.model.gamma)&&row.model.gamma>=0&&
    Number.isSafeInteger(row.oi)&&row.oi>=0&&fresh(row.oiAt,now,300000));
  if(!usable.length)return null;
  const amount=usable.reduce((sum,row)=>sum+row.model.gamma*row.oi*100*spot*spot*.01,0);
  return {count:usable.length,amount};
}
export function changes(rows,previous,field){
  const results=[];
  for(const row of rows){
    const prior=previous?.rows.find(r=>r.key===row.key&&r.right===row.right&&r.strike===row.strike);
    if(Number.isFinite(row[field])&&Number.isFinite(prior?.[field])){
      results.push({row,difference:row[field]-prior[field]});
    }
  }
  return results.sort((a,b)=>b.difference-a.difference);
}
export function exportLegs(legs,now){
  const columns=['symbol','expiry','strike','right','bid','ask','last','volume','oi','bidAt','askAt','tradeTime','volumeAt','oiAt','iv','delta','gamma','vega','theta','at'];
  return [[...columns,'capturedUTC','feedMode','cached','issue'],...legs.map(r=>[
    ...columns.map(k=>{
      const v=r[k]??r.model?.[k];
      if(k==='expiry')return validDay(v)?v:'';
      if(k==='symbol')return /^[A-Z][A-Z.0-9]*$/.test(v)?v:'';
      if(k==='right')return ['P','C'].includes(v)?v:'';
      return Number.isFinite(v)?(/At$|^at$|Time$/.test(k)?new Date(v).toISOString():v):'';
    }),new Date(now).toISOString(),Number.isInteger(r.mode)?r.mode:'',!!r.cached,!!r.issue
  ])].map(row=>row.join(',')).join('\r\n');
}
