import {validDay,marketDay} from './calendar.mjs';
import {tradingDay,clockTime} from './market-session.mjs';
import {barSeconds} from './anchored-vwap.mjs';
import {stockEntry} from './instruments.mjs';
import {reportWindow} from './earnings.mjs';

export function chartEvents(rows,frame,symbol,{briefing,entry,journal,broker,prints,listing}){
  const step=barSeconds[frame];
  if(!step&&frame!=='D')return [];
  const results=[],days=new Map();
  rows.forEach((row,i)=>{
    if(!validDay(row.date))return;
    if(!days.has(row.date))days.set(row.date,[]);
    days.get(row.date).push(i);
  });
  const through=briefing.now instanceof Date?briefing.now.getTime():Number(briefing.now);
  function timed(label,instant,text){
    const time=typeof instant==='number'?instant:typeof instant==='string'?Date.parse(instant):NaN;
    if(!Number.isFinite(time)||time>through||!Number.isFinite(through))return;
    const day=marketDay(time),indices=days.get(day);
    if(!indices)return;
    const session=tradingDay(day);
    const index=frame==='D'?indices[0]:session.kind==='session'&&time<Date.parse(session.close)
      ?indices.find(i=>time>=rows[i].timestamp*1000&&time<(rows[i].timestamp+step)*1000):undefined;
    if(index!==undefined)results.push({index,label,description:clockTime(time,true)+' Skopje · '+text});
  }
  for(const row of prints||[]){
    if(row.key===listing&&row.symbol===symbol&&row.premium>=45000){
      timed('P',row.at,'Unusual Whales · '+row.expiry+' '+row.strike+' '+row.right+' · $'+row.premium.toLocaleString('en-US')+' reported premium');
    }
  }
  const source=feed=>[feed.source?.name,feed.status==='stale'&&'Cached'].filter(Boolean).join(' · ');
  const {calendar,news,earnings}=briefing;
  for(const e of calendar.data?.events||[])if(e.date&&e.status!=='cancelled'){
    timed('C',e.date,[e.title,'Scheduled release',e.status==='estimated'&&'Estimated',source(calendar)].filter(Boolean).join(' · '));
  }
  for(const article of news.data?.articles||[])timed('N',article.publishedAt,
    ['Market headline',article.title,article.publisher,source(news)].filter(Boolean).join(' · '));
  if(frame==='D'&&stockEntry(entry)&&entry.symbol===symbol){
    for(const e of earnings.data?.events||[]){
      if(e.symbol!==symbol.replaceAll('.','-')||!days.has(e.date))continue;
      results.push({index:days.get(e.date)[0],label:'E',description:['Estimated earnings',reportWindow(e.window),source(earnings)].filter(Boolean).join(' · ')});
    }
  }
  for(const [book,name] of [[journal,'Journal'],[broker,'IBKR journal snapshot']]){
    for(const trade of book?.trades||[]){
      if(trade.symbol!==symbol||trade.sample)continue;
      timed('T',trade.entryAt,name+' · Recorded entry');
      timed('T',trade.exitAt,name+' · Recorded exit');
    }
  }
  return results.sort((a,b)=>a.index-b.index);
}

export function mergeMarkers(notes,events){
  const groups=new Map(notes.map(n=>[n.index,n]));
  for(const event of events){
    const previous=groups.get(event.index);
    groups.set(event.index,previous?{index:event.index,label:previous.label===event.label?event.label:'+',
      description:previous.description+' / '+event.description}:event);
  }
  return [...groups.values()].sort((a,b)=>a.index-b.index);
}
