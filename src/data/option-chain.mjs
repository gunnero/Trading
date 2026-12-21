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
