import {marketDay,addDays} from './calendar.mjs';
import {tradingDay} from './market-session.mjs';

export function chainClock(now,symbol='SPY'){
  const today=marketDay(now),day=tradingDay(today);
  // Apply the regular stock close to watchlist options, including early closes.
  const cutoff=Date.parse(['SPY','QQQ'].includes(symbol)?day.optionsClose:day.close);
  const session=day.kind==='session',open=session&&now>=Date.parse(day.open)&&now<cutoff;
  return {today,open,first:session&&now>=cutoff?addDays(today,1):today};
}
export const daysToExpiry=(today,expiry)=>Math.round((Date.parse(expiry)-Date.parse(today))/86400000);
export const contractLabel=c=>c.symbol+' '+c.strike+' '+(c.right==='C'?'Call':'Put');
export const positive=v=>Number.isFinite(v)&&v>0;
export function spread(row){
  if(!positive(row.bid)||!positive(row.ask)||row.bid>row.ask)return null;
  const mid=(row.bid+row.ask)/2;
  return {mid,width:row.ask-row.bid,percent:(row.ask-row.bid)/mid*100};
}
const fresh=(t,now)=>Number.isFinite(t)&&now>=t-1000&&now-t<=15000;
export function fillable(row,side,quantity,clock,now){
  return quoteState(row,clock,now)==='Live'&&fresh(row[side+'SizeAt'],now)&&row[side+'Size']>=quantity;
}
export function moneyness(c,spot){
  if(!positive(spot))return 'Moneyness unknown';
  if(spot===c.strike)return 'At the money';
  return (c.right==='C'?c.strike<spot:c.strike>spot)?'In the money':'Out of the money';
}
export function quoteState(row,clock,now){
  if(!row)return 'Unavailable';
  if(row.cached)return 'Cached';
  if(row.issue)return 'Restricted';
  if(row.mode===3||row.mode===4)return 'Delayed';
  if(row.mode===2)return 'Frozen';
  if(row.mode!==1||!spread(row))return 'Incomplete';
  if(!clock.open)return 'Closed';
  return [row.bidAt,row.askAt].every(t=>fresh(t,now))?'Live':'Stale';
}
export function closest(strikes,price){
  return positive(price)?strikes.reduce((best,s)=>best===null||Math.abs(s-price)<Math.abs(best-price)?s:best,null):null;
}

// Display-only thresholds. Missing fields are not evidence of low liquidity.
export function liquidityFlags(row,clock,now){
  if(quoteState(row,clock,now)!=='Live')return null;
  const flags=[];
  if(spread(row).percent>5)flags.push('Wide spread');
  const available=(field,age)=>Number.isSafeInteger(row[field])&&row[field]>=0&&
    Number.isFinite(row[field+'At'])&&row[field+'At']>=now-age&&row[field+'At']<=now+1000;
  const sizes=['bidSize','askSize'];
  if(sizes.some(field=>available(field,15000)&&row[field]<5))flags.push('Thin size');
  const volume=available('volume',300000),oi=available('oi',300000);
  if(volume&&row.volume<100)flags.push('Low volume');
  if(oi&&row.oi<100)flags.push('Low OI');
  return {flags,complete:volume&&oi&&sizes.every(field=>available(field,15000))};
}
