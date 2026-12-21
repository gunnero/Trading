import {portfolioEventLabel} from './portfolio-activity.mjs';

export function inboxRows({setup,portfolio,contracts,local,events=[],now}){
  const rows=[];
  function add(kind,when,title,detail,route){
    const at=typeof when==='number'?when:Date.parse(when);
    if(Number.isFinite(at))rows.push({kind,at,title,detail,route});
  }
  for(const s of setup?.alerts||[])add('Setup',s.confirmedAt,s.symbol+' · '+s.direction+' retest',s.timeframe+' · '+s.source+(s.unread?' · New':''),'ask/alerts');
  for(const r of setup?.ranges||[])if(r.hit)add('Setup',r.hit.at,r.listing+' · '+r.minutes+'m opening range','Closed '+r.hit.side+' at '+r.hit.close,'options');
  for(const [list,source] of [[local,'Browser'],[contracts?.history||contracts?.rules,'Background']]){
    if(!Array.isArray(list))continue;
    for(const a of list)if(typeof a?.label==='string'&&Number.isFinite(a.hit?.value))
      add('Contract',a.hit.at,a.label,source+' · '+a.field+' '+a.hit.value.toFixed(2)+(a.field==='spread'?'%':' USD'),'options');
  }
  for(const item of portfolio?.items||[])if(item.kind==='price')
    add('Price',item.at,item.ticker||item.name,portfolioEventLabel(item)+(item.environment==='demo'?' · Demo':'')+(item.read?'':' · New'),'portfolio/activity');
  for(const event of events)if(event.impact==='High'&&event.status!=='cancelled'&&event.date)
    add('Economic',event.date,event.title,(event.sourceName||'U.S. calendar')+(event.status==='estimated'?' · Estimated':'')+' · Scheduled time','markets/calendar');
  return {upcoming:rows.filter(r=>r.at>now).sort((a,b)=>a.at-b.at),recent:rows.filter(r=>r.at<=now).sort((a,b)=>b.at-a.at)};
}
