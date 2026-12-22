import {addDays,marketDay} from './calendar.mjs';
import {tradingDay} from './market-session.mjs';

export function morningSession(now){
  const today=marketDay(now);
  for(let i=0;i<10;i++){
    const day=tradingDay(addDays(today,i));
    if(day.kind==='session'&&now<Date.parse(day.close))return day;
  }
  return null;
}

export function premarketChange(reading,day,now){
  const q=reading?.quote,prior=q?.regularReference;
  if(!day||now<Date.parse(day.pre)||now>=Date.parse(day.open))return null;
  const time=Date.parse(q?.observedAt);
  if(reading?.status!=='ok'||q?.sessionType!=='pre'||q.sessionDate!==day.day||
    !(time>=Date.parse(day.pre)&&time<=now+1000&&now-time<=120000)||!(q.price>0&&prior?.price>0))return null;
  for(let i=1;i<=10;i++){
    const previous=tradingDay(addDays(day.day,-i));
    if(previous.kind==='unknown')break;
    if(previous.kind!=='session')continue;
    if(previous.day!==prior.sessionDate||!(Math.abs(Date.parse(prior.observedAt)-Date.parse(previous.close))<=120000))break;
    return {percent:100*(q.price/prior.price-1),prior};
  }
  return null;
}

// The overnight window starts at the preceding regular close, including
// early closes and intervening weekends. Never include post-open developments.
export function overnightNews(articles,day,now){
  if(!day)return null;
  for(let i=1;i<=10;i++){
    const prior=tradingDay(addDays(day.day,-i));
    if(prior.kind==='unknown')break;
    if(prior.kind!=='session')continue;
    const start=Date.parse(prior.close),end=Math.min(now,Date.parse(day.open));
    if(end<start)return null;
    const items=articles.filter(article=>{
      const time=Date.parse(article.publishedAt);
      return time>=start&&time<=end&&time<Date.parse(day.open)&&article.title&&/^https:\/\//i.test(article.url);
    }).sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
    return {start,end,items};
  }
  return null;
}
