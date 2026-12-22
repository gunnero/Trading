import {validDay,eventDay} from './calendar.mjs';

export function dailyChanges(candles=[]){
  const bars=candles.filter(row=>row.complete&&!row.partial&&validDay(row.sessionDate)&&row.ohlc?.[1]>0).slice(-130);
  const changes=new Map();
  for(let i=1;i<bars.length;i++){
    const previous=bars[i-1],current=bars[i];
    changes.set(current.sessionDate,{prior:previous.sessionDate,close:current.ohlc[1],pct:100*(current.ohlc[1]/previous.ohlc[1]-1)});
  }
  return changes;
}
export function correlation(first,second,window){
  const pairs=[...first].filter(([day,x])=>second.get(day)?.prior===x.prior).slice(-window)
    .map(([day,x])=>[x.pct,second.get(day).pct]);
  if(pairs.length!==window||window<2)return null;
  const mean=i=>pairs.reduce((total,pair)=>total+pair[i],0)/window;
  const x=mean(0),y=mean(1);
  let xx=0,xy=0,yy=0;
  for(const [a,b] of pairs){xx+=(a-x)**2;yy+=(b-y)**2;xy+=(a-x)*(b-y);}
  return xx*yy?xy/Math.sqrt(xx*yy):null;
}
export function realizedVol(data,window){
  const sample=[...data.values()].slice(-window).map(row=>Math.log1p(row.pct/100));
  if(sample.length!==window||window<2)return null;
  const mean=sample.reduce((s,v)=>s+v,0)/window;
  return 100*Math.sqrt(sample.reduce((s,v)=>s+(v-mean)**2,0)*252/(window-1));
}
export function cumulativeChange(data,n){
  const rows=[...data.values()].slice(-n);
  return rows.length===n?100*(rows.reduce((v,r)=>v*(1+r.pct/100),1)-1):null;
}

const escapeIcal=text=>String(text).replaceAll('\\','\\\\').replace(/[\r\n]+/g,'\\n').replace(/[,;]/g,'\\$&');
const instant=t=>new Date(t).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
const fold=line=>{
  let width=0,result='';
  const encoder=new TextEncoder();
  for(const c of line){
    const size=encoder.encode(c).length;
    if(width+size>74){result+='\r\n ';width=1;}
    width+=size;result+=c;
  }
  return result;
};
export function calendarFile(items,now){
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Trading Desk//Scheduled events//EN'];
  for(const item of items){
    if(!validDay(item.day)||item.cancelled)continue;
    const start=Number.isFinite(item.at)?'DTSTART:'+instant(item.at):'DTSTART;VALUE=DATE:'+item.day.replaceAll('-','');
    lines.push('BEGIN:VEVENT','UID:'+encodeURIComponent(item.id)+'@trading-desk.local','DTSTAMP:'+instant(now),
      start,'SUMMARY:'+escapeIcal(item.title),'DESCRIPTION:'+escapeIcal(item.note),'END:VEVENT');
  }
  return [...lines,'END:VCALENDAR',''].map(fold).join('\r\n');
}
export function releaseItem(e){
  const day=eventDay(e);
  return {id:'macro-'+day+'-'+e.title+'-'+e.id,day,at:e.date?Date.parse(e.date):null,title:e.title,
    note:[e.impact,e.status,e.source?.name||e.provider].filter(Boolean).join(' · '),cancelled:e.status==='cancelled'};
}
