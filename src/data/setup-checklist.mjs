import {liquidityFlags,quoteState} from './option-chain.mjs';
import {tradingDay} from './market-session.mjs';
import {marketDay} from './calendar.mjs';

export function setupChecklist(setup,leg,clock,now){
  const today=marketDay(now),session=tradingDay(today);
  const regular=now>=Date.parse(session.open)&&now<Date.parse(session.close);
  const age=now-Date.parse(setup.fetchedAt);
  const ready=regular&&today===setup.sessionDate&&today===setup.levelDate&&age>=-5000&&age<=120000&&
    Number.isFinite(setup.through)&&setup.through*1000<=now;
  const failed=['expired','invalidated'].includes(setup.stage);
  const result=(name,pass,good='Pass',bad='Fail',pending='Waiting')=>
    ({name,tone:pass==null?'pending':pass?'pass':'fail',label:pass==null?pending:pass?good:bad});
  const state=quoteState(leg,clock,now);
  const flags=liquidityFlags(leg,clock,now);
  const volume=state==='Live'&&Number.isSafeInteger(leg.volume)&&leg.volume>=0&&
    Number.isFinite(leg.volumeAt)&&now-leg.volumeAt<=300000&&now-leg.volumeAt>=-1000?leg.volume:null;
  const indicator=name=>ready&&!failed?setup.checks?.find(c=>c.name===name)?.passed:null;
  const direction=ready&&setup.direction;
  return [
    result('Break',!ready?null:failed?false:setup.breakAt?true:null,
      direction==='bullish'?'Bullish':'Bearish',setup.stage==='expired'?'Expired':'Invalidated'),
    result('Retest',!ready?null:failed?false:setup.confirmedAt&&setup.evidence?.candleStage==='confirmed'&&
      setup.evidence.quoteOnBreakSide?true:null,'Closed','Ended',setup.stage==='retesting'?'Retesting':'Waiting'),
    result('EMA 9 / 21',indicator('9 / 21 EMA')),
    result('VWAP',indicator('Session VWAP')),
    result('Contract vol.',volume===null?null:volume>=100,volume?.toLocaleString('en-US'),volume+' · Low',leg?'Waiting':'Select leg'),
    result('Liquidity',!flags?null:flags.flags.length?false:flags.complete?true:null,
      'Pass',flags?.flags[0],!leg?'Select leg':state==='Live'?'Partial':state)
  ];
}

const frames={'2m':120,'5m':300,'15m':900,'30m':1800,'1h':3600,'4h':14400,D:86400};
export function candleClock(frame,now){
  const session=tradingDay(marketDay(now)),step=frames[frame]*1000;
  if(session.kind==='unknown'||!step)return {label:'Schedule unavailable'};
  if(session.kind!=='session')return {label:'Market closed'};
  const open=Date.parse(session.open),close=Date.parse(session.close);
  if(now<open)return {label:'Before regular session'};
  if(now>=close)return {label:'Regular session closed'};
  const start=open+Math.floor((now-open)/step)*step;
  const end=Math.min(start+step,close),s=Math.ceil((end-now)/1000);
  const label=[...(s>=3600?[Math.floor(s/3600)]:[]),Math.floor(s/60)%60,s%60]
    .map(n=>String(n).padStart(2,'0')).join(':');
  return {end,start,open,label};
}

export function levelDistances(roles,stock,now,prior){
  const day=marketDay(now),s=tradingDay(day);
  if(!roles.instrument)return {reason:'No levels for this symbol'};
  if(roles.date!==day)return {reason:'Levels dated '+roles.date+' · comparison paused'};
  if(roles.status!=='ok')return {reason:'Waiting for confirmed zone roles'};
  const price=stock?.last,at=stock?.tradeTime;
  if(!(now>=Date.parse(s.open)&&now<Date.parse(s.close)))return {reason:'Outside regular session'};
  if(stock?.mode!==1||stock.issue||!Number.isFinite(price)||price<=0||!Number.isFinite(at)||
    at<Math.max(Date.parse(s.open),now-30000)||at>now+1000)return {reason:'Waiting for a fresh IBKR underlying trade'};
  const distance=(z,p)=>Math.max(0,z.low-p,p-z.high);
  const items=['S','D'].map(type=>{
    const zone=roles.instrument.zones.filter(z=>z.type===type).sort((a,b)=>distance(a,price)-distance(b,price))[0];
    if(!zone)return {type};
    const gap=distance(zone,price);
    const previous=prior&&prior.at<at&&at-prior.at<=30000?distance(zone,prior.price):null;
    const trend=gap===0?'Inside':previous===null?'':previous>gap?'Approaching':previous<gap?'Moving away':'Unchanged';
    return {type,zone,gap,percent:gap/price*100,trend};
  });
  return {items,at,price};
}

export function pairMove(quotes,now,threshold){
  const day=marketDay(now),session=tradingDay(day);
  if(!(now>=Date.parse(session.open)&&now<Date.parse(session.close)))return {reason:'Outside regular session'};
  const [q,s]=['QQQ','SPY'].map(k=>quotes[k]?.status==='ok'?quotes[k].quote:null);
  const fresh=r=>r?.live&&r.provider==='IBKR'&&r.sessionType==='regular'&&r.sessionDate===day&&
    Number.isFinite(r.changePercent)&&r.previousClose>0&&Date.parse(r.observedAt)>=now-30000&&Date.parse(r.observedAt)<=now+1000;
  if(!fresh(q)||!fresh(s))return {reason:'Waiting for both live IBKR quotes and previous closes'};
  const times=[q,s].map(r=>Date.parse(r.observedAt));
  if(Math.abs(times[1]-times[0])>10000)return {reason:'Quotes over 10 seconds apart'};
  const diff=q.changePercent-s.changePercent;
  return {qqq:q.changePercent,spy:s.changePercent,gap:Math.abs(diff),leader:diff===0?null:diff>0?'QQQ':'SPY',
    opposite:q.changePercent*s.changePercent<0,wide:Math.abs(diff)>=threshold-1e-10,at:Math.min(...times)};
}
