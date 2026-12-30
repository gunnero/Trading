import {marketDay,validDay} from './calendar.mjs';
import {closest,daysToExpiry,positive} from './option-chain.mjs';
import {fresh} from './chain-study.mjs';
import {liveWindow} from './desk-activity.mjs';
import {pairs,ratio,split} from './flow-review.mjs';
import {MAX_OI_AGE} from './option-walls.mjs';

const count=n=>Number.isSafeInteger(n)&&n>=0;
const sync=times=>Math.max(...times)-Math.min(...times)<=10000;
const pct=(a,b)=>b>0?100*a/b:null;
const minute=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit'});

export function concentration(frame,metric,delta){
  const rows=frame.rows.map(r=>({...r,value:metric==='added'?delta?.changes.get(r.key)?.volume:r[metric]}));
  const list=pairs(rows,'value');
  const totals=split(list,'value');
  if(!totals)return null;
  const total=totals.calls+totals.puts;
  const ranked=list.map(({C,P})=>({
    C,P,strike:C.strike,amount:C.value+P.value,share:pct(C.value+P.value,total)
  })).sort((a,b)=>b.amount-a.amount||a.strike-b.strike);
  const top=ranked.slice(0,3);
  return {top,total,count:list.length,share:pct(top.reduce((n,r)=>n+r.amount,0),total)};
}

// The comparison legs are read-only. Their IDs never become chain keys.
export function expiryMatch(chain,now,metric){
  if(!liveWindow(chain,now)||!['volume','oi'].includes(metric))return null;
  const {symbol,expiry,clock,dates,window}=chain;
  const other=chain.comparisons?.pair;
  if(other?.length!==2)return null;
  const {strike,expiry:alt}=other[0];
  if(!positive(strike)||!window.includes(strike)||!validDay(alt)||!dates.includes(alt)||
     alt===expiry||![expiry,alt].includes(clock.today)||alt<clock.today)return null;
  const legs=chain.contracts.filter(c=>c.strike===strike&&c.listing===chain.listing&&c.expiry===expiry);
  const times=[];
  function summary(rows,day){
    if(rows.length!==2||rows.some(r=>r.strike!==strike||r.symbol!==symbol||r.expiry!==day||
       r.mode!==1||r.cached||r.issue||!count(r[metric])||!fresh(r[metric+'At'],now,metric==='oi'?MAX_OI_AGE:60000)))return null;
    const calls=rows.find(r=>r.right==='C')?.[metric],puts=rows.find(r=>r.right==='P')?.[metric];
    if(!count(calls+puts))return null;
    times.push(...rows.map(r=>r[metric+'At']));
    return {expiry:day,calls,puts,pc:ratio(puts,calls),total:calls+puts};
  }
  const a=summary(legs,expiry),b=summary(other,alt);
  if(!a||!b||metric==='volume'&&!sync(times))return null;
  const [today,later]=expiry===clock.today?[a,b]:[b,a];
  return {strike,today,later,oldest:Math.min(...times),share:pct(today.total,today.total+later.total)};
}

// Ticker totals span expirations. Require contemporaneous volume observations.
// Direction of the underlying is independent and needs fresh trades on both.
export function alignment(chain,now){
  const peer=chain.comparisons?.peer;
  if(!liveWindow(chain,now)||!['SPY','QQQ'].includes(chain.symbol)||
      peer?.symbol!==(chain.symbol==='SPY'?'QQQ':'SPY'))return null;
  const stocks=chain.symbol==='SPY'?[chain.stock,peer]:[peer,chain.stock];
  if(stocks.some(s=>s?.mode!==1||s.cached||s.issue))return null;
  const receipts=stocks.flatMap(s=>[s.callVolumeAt,s.putVolumeAt]);
  const volume=receipts.every(t=>fresh(t,now))&&sync(receipts)&&stocks.every(s=>
    count(s.callVolume)&&count(s.putVolume)&&count(s.callVolume+s.putVolume)&&s.callVolume+s.putVolume>0);
  const prices=stocks.every(s=>fresh(s.tradeTime,now)&&positive(s.last)&&positive(s.close)&&
    marketDay(s.tradeTime)===chain.clock.today)&&sync(stocks.map(s=>s.tradeTime));
  if(!volume&&!prices)return null;
  const rows=stocks.map((s,i)=>({
    symbol:i?'QQQ':'SPY',move:prices?(s.last/s.close-1)*100:null,
    calls:volume?s.callVolume:null,puts:volume?s.putVolume:null,
    share:volume?pct(s.callVolume,s.callVolume+s.putVolume):null
  }));
  const match=(a,b)=>!a||!b?'Even':Math.sign(a)===Math.sign(b)?'Aligned':'Split';
  return {rows,volume:volume?match(...rows.map(r=>r.calls-r.puts)):null,
    prices:prices?match(...rows.map(r=>r.move)):null,
    spread:prices?rows[1].move-rows[0].move:null,
    volumeAt:volume?Math.min(...receipts):null,tradeAt:prices?Math.min(...stocks.map(s=>s.tradeTime)):null};
}

// Compare equal-width three-strike baskets around each session's own price.
// Do not substitute edge strikes when the centre or its neighbours are missing.
export function basket(frame){
  if(!frame||!positive(frame.spot)||!validDay(frame.day)||!validDay(frame.expiry)||
     frame.expiry<frame.day||marketDay(frame.at)!==frame.day)return null;
  const strikes=[...new Set(frame.rows.map(r=>r.strike).filter(positive))].sort((a,b)=>a-b);
  const middle=closest(strikes,frame.spot),i=strikes.indexOf(middle);
  if(i<1||i>=strikes.length-1)return null;
  const step=+(middle-strikes[i-1]).toFixed(6);
  if(step<=0||Math.abs(strikes[i+1]-middle-step)>1e-6||Math.abs(frame.spot-middle)>step/2+1e-6)return null;
  const chosen=strikes.slice(i-1,i+2);
  const values=split(pairs(frame.rows.filter(r=>chosen.includes(r.strike))));
  if(values?.count!==3)return null;
  return {day:frame.day,at:frame.at,minute:minute.format(frame.at),step,expiry:frame.expiry,
    dte:daysToExpiry(frame.day,frame.expiry),strike:middle,...values,total:values.calls+values.puts};
}
const bucket=r=>[r.minute,r.dte,r.step].join('|');
export function baselineIndex(prior){
  const index=new Map();
  for(const frames of prior)for(const frame of frames){
    const row=basket(frame);
    if(!row)continue;
    const key=bucket(row);
    if(!index.has(key))index.set(key,new Map());
    const sessions=index.get(key);
    if(!sessions.has(row.day)||sessions.get(row.day).at<row.at)sessions.set(row.day,row);
  }
  return index;
}
export function historyMatch(frame,index){
  const current=basket(frame);
  if(!current)return null;
  const days=Array.from(index.get(bucket(current))?.values()||[]).filter(r=>r.day<current.day)
    .sort((a,b)=>b.at-a.at).slice(0,3);
  const median=days.length===3?days.map(r=>r.total).sort((a,b)=>a-b)[1]:null;
  return {current,days,median,multiple:median>0?current.total/median:null};
}
