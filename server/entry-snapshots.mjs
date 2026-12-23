import {readWatchlist} from '../src/data/watchlist.mjs';
import {tradeListings} from '../src/data/journal-chart.mjs';
import {replayDates,reviewIdentity} from '../src/data/journal-review.mjs';

// Observe both journals without requiring an open browser. Group split fills by
// listing and session, and throttle history requests even during large imports.
export function entryMonitor({store,brokerTrades,market,capture,now=Date.now}){
  let busy=false,closed=false;
  const pending=new Map();
  const read=()=>{
    const data=store.read().data;
    const trades=[...(data.journal?.trades||[]),...brokerTrades()];
    return {watch:readWatchlist(data.watchText),trades};
  };
  const identity=t=>JSON.stringify([reviewIdentity(t,t.symbol),t.exitAt,t.exitPrice,t.exitExecutionId]);
  let known=new Set(read().trades.map(identity));
  async function check(){
    if(closed||busy)return;
    busy=true;
    try{
      const {watch,trades}=read(),current=new Set(),time=now();
      const jobs=new Map();
      for(const trade of trades){
        const id=identity(trade);
        current.add(id);
        if(known.has(id))continue;
        const listings=tradeListings(trade.symbol,watch);
        if(listings.length!==1)continue;
        const listing=listings[0].id;
        for(const side of trade.exitAt?['entry','exit']:['entry']){
          const when=trade[side+'At'],age=time-Date.parse(when);
          if(age<0||age>30*86400000)continue;
          const {day,from}=replayDates({...trade,entryAt:when,exitAt:null});
          const key=listing+'|'+day;
          if(!pending.has(key))pending.set(key,{listing,day,from,tries:0,next:0,ids:new Set()});
          pending.get(key).ids.add(side+':'+reviewIdentity(trade,listing));
        }
      }
      known=current;
      for(const [key,job] of pending){
        if(job.next<=time)jobs.set(key,job);
        if(jobs.size===3)break;
      }
      for(const [key,job] of jobs){
        const {listing,day,from}=job;
        job.next=time+120000;
        if(++job.tries>=3)pending.delete(key);
        const history=await market.tradeHistory(listing,'2m',from,day);
        if(closed)return;
        if(history.status!=='ok')continue;
        const records=capture(history,listing,day,{includeExits:true});
        for(const r of records){
          if(r.snapshot)job.ids.delete('entry:'+r.identity);
          if(r.exitSnapshot)job.ids.delete('exit:'+r.identity);
        }
        if(!job.ids.size)pending.delete(key);
      }
    }finally{busy=false;}
  }
  const timer=setInterval(()=>check().catch(()=>console.warn('Journal snapshot check unavailable.')),30000);
  timer.unref();
  return {check,close(){closed=true;clearInterval(timer);}};
}
