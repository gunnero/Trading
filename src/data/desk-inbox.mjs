import {chainClock} from './option-chain.mjs';
import {validDay} from './calendar.mjs';
import {portfolioEventLabel} from './portfolio-activity.mjs';

export function inboxRows({setup,portfolio,contracts,local,events=[],now}){
  const rows=[];
  function add(kind,when,title,detail,route,alert){
    const at=typeof when==='number'?when:Date.parse(when);
    if(Number.isFinite(at))rows.push({kind,at,title,detail,route,alert});
  }
  for(const s of setup?.alerts||[])add('Setup',s.lostAt||s.confirmedAt,s.symbol+' · '+s.direction+(s.lostAt?' setup invalidated':' retest'),(s.lostAt?s.reason+' · ':'')+s.timeframe+' · '+s.source+(s.unread?' · New':''),'ask/alerts');
  for(const r of setup?.ranges||[])if(r.hit)add('Setup',r.hit.at,r.listing+' · '+r.minutes+'m opening range','Closed '+r.hit.side+' at '+r.hit.close,'options');
  for(const [list,source] of [[local,'Browser'],[contracts?.history||contracts?.rules,'Background']]){
    if(!Array.isArray(list))continue;
    for(const a of list)if(typeof a?.label==='string'&&Number.isFinite(a.hit?.value))
      add('Contract',a.hit.at,a.label,source+' · '+a.field+' '+a.hit.value.toFixed(2)+(a.field==='spread'?'%':' USD'),'options',a);
  }
  for(const item of portfolio?.items||[])if(item.kind==='price')
    add('Price',item.at,item.ticker||item.name,portfolioEventLabel(item)+(item.environment==='demo'?' · Demo':'')+(item.read?'':' · New'),'portfolio/activity');
  for(const event of events)if(event.impact==='High'&&event.status!=='cancelled'&&event.date)
    add('Economic',event.date,event.title,(event.sourceName||'U.S. calendar')+(event.status==='estimated'?' · Estimated':'')+' · Scheduled time','markets/calendar');
  return {upcoming:rows.filter(r=>r.at>now).sort((a,b)=>a.at-b.at),recent:rows.filter(r=>r.at<=now).sort((a,b)=>b.at-a.at)};
}

// Legacy rules have the verified contract key but carry the strike in the label.
export function alertTarget(alert,listings,now){
  const symbol=alert.symbol,expiry=alert.expiry,selected=alert.key;
  const old=alert.label?.match(/^([A-Z0-9.]+) ([0-9.]+) (Call|Put) · (\d{4}-\d{2}-\d{2})(?: · |$)/);
  const center=alert.strike??(old&&old[1]===symbol&&old[4]===expiry?Number(old[2]):null);
  if(typeof selected!=='string'||!selected||selected.length>128||!validDay(expiry)||!Number.isFinite(center)||center<=0||center>=100000)
    return {reason:'Contract details unavailable'};
  if(expiry<chainClock(now,symbol).first)return {reason:'Expired'};
  const matches=[...listings].filter(([,e])=>e.symbol===symbol);
  const marketKey=alert.listing||(matches.length===1?matches[0][0]:null);
  if(!marketKey||listings.get(marketKey)?.symbol!==symbol)return {reason:'Listing unavailable'};
  return {marketKey,expiry,center,selected};
}
