import {stockEntry} from './instruments.mjs';
import {listingQuote,isExtendedQuote,quoteKey} from './quotes.mjs';
import {lastSession} from './session-conditions.mjs';

export function watchBreadth(watchlist,quotes,scan,now){
  const session=lastSession(now),day=session?.day;
  const open=Date.parse(session?.open),close=Date.parse(session?.close);
  const entries=watchlist.filter(stockEntry);
  const hits={vwap:[],ema9:[],ema21:[]};
  const sources=new Set();
  const counts={up:0,down:0,flat:0,total:entries.length};
  let first=Infinity,last=0;
  if(day)for(const entry of entries){
    const result=listingQuote(entry,quotes);
    const q=result?.quote;
    const stamp=Date.parse(q?.observedAt);
    if(result?.status==='ok'&&q?.sessionDate===day&&!isExtendedQuote(q)&&Number.isFinite(q.change)&&
       stamp>=open&&stamp<=close&&stamp<=now+1000&&(!q.live||stamp>=now-30000)){
      counts[q.change>0?'up':q.change<0?'down':'flat']++;
      first=Math.min(first,stamp);last=Math.max(last,stamp);
      if(q.provider)sources.add(q.provider);
    }
    const setup=scan.byKey[entry.id]??scan.byKey[quoteKey(entry)];
    if(setup?.sessionDate!==day||!Number.isFinite(setup.lastClosedPrice)||!(setup.through*1000>open&&setup.through*1000<=Math.min(now,close)))continue;
    if(setup.provider)sources.add(setup.provider);
    for(const key in hits){
      const level=setup.indicators?.[key];
      if(Number.isFinite(level))hits[key].push(setup.lastClosedPrice>level);
    }
  }
  return {...counts,used:counts.up+counts.down+counts.flat,day,first,last,sources:[...sources],
    indicators:Object.entries(hits).map(([name,values])=>({name,above:values.filter(Boolean).length,count:values.length}))};
}
