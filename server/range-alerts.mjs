import {randomUUID} from 'node:crypto';
import {marketDay} from '../src/data/calendar.mjs';
import {tradingDay} from '../src/data/market-session.mjs';
import {sessionRows} from '../src/data/intraday.mjs';
import {openingBreak,openingRanges} from '../src/data/opening-range.mjs';
import {chartableEntry} from '../src/data/instruments.mjs';
import {readWatchlist} from '../src/data/watchlist.mjs';
import {quoteKey} from '../src/data/quotes.mjs';
import {deskError} from './desk-memory.mjs';

export function rangeAlerts({store,workspace,market,now,background}){
  let running=false,closed=false;
  const states=new Map();
  const eligible=listing=>['QQQ','SPY'].includes(listing)||readWatchlist(workspace().watchText)
    .some(e=>chartableEntry(e)&&quoteKey(e)===listing);
  function read(){
    const at=now();
    return store.read().map(rule=>({...rule,state:rule.hit?'Triggered':at>rule.until?'Expired':states.get(rule.id)||'Checking'}));
  }
  function change(input){
    const at=now(),date=marketDay(at),session=tradingDay(date);
    const active=read().filter(r=>r.state!=='Expired');
    if(input.action==='range-remove'){
      store.save(active.filter(r=>r.id!==input.id));
      states.delete(input.id);
      return;
    }
    const {listing,minutes}=input;
    if(input.action!=='range-watch'||typeof listing!=='string'||![5,15,30].includes(minutes)||!eligible(listing))
      throw deskError(400,'Choose a saved US listing and opening period.');
    if(!(at>=Date.parse(session.open)+minutes*60000&&at<Date.parse(session.close)))
      throw deskError(409,'Watch after the opening range completes during regular hours.');
    if(active.filter(r=>!r.hit).length>=8||active.some(r=>!r.hit&&r.listing===listing&&r.minutes===minutes))
      throw deskError(409,'Already watching or eight active range alerts reached.');
    store.save([{id:randomUUID(),listing,minutes,date,armed:at,until:Date.parse(session.close)+120000},
      ...active.filter(r=>!r.hit),...active.filter(r=>r.hit).slice(0,99)]);
    if(background)void tick();
  }
  async function tick(){
    if(running||closed)return;
    running=true;
    try{
      // Empty range watches cannot fire after the session cutoff. Keep
      // observed hits and allow a day to inspect recently expired rules.
      const records=store.read(),at=now();
      const retained=records.filter(r=>r.hit||!Number.isFinite(r.until)||at-r.until<86400000);
      if(retained.length!==records.length)store.save(retained);
      const rules=read().filter(r=>!r.hit&&r.state!=='Expired');
      for(const id of states.keys())if(!rules.some(r=>r.id===id))states.delete(id);
      for(const listing of new Set(rules.map(r=>r.listing))){
        if(closed)return;
        const batch=rules.filter(r=>r.listing===listing);
        try{
          if(!eligible(listing))throw Error();
          const data=await market.intraday(listing);
          if(closed)return;
          if(data.symbol!==listing||data.status!=='ok')throw Error();
          const at=now(),day=sessionRows(data.candles,at).find(d=>d.date===batch[0].date);
          for(const rule of batch){
            const range=openingRanges(day).find(r=>r.minutes===rule.minutes);
            if(!range||day.gap||at>rule.until||at-day.bars.at(-1).end*1000>=420000){
              states.set(rule.id,'Paused · coverage gap');continue;
            }
            const hit=openingBreak(day,range,rule.armed,at);
            states.set(rule.id,'Watching');
            if(!hit)continue;
            // Re-read after the request so cancellation and other additions win.
            store.save(store.read().map(r=>r.id===rule.id?{...r,hit}:r));
          }
        }catch{for(const r of batch)states.set(r.id,'Paused · data unavailable');}
      }
    }catch{/* A private storage failure cannot interrupt other alert workers. */}
    finally{running=false;}
  }
  const timer=background?setInterval(tick,30000):null;
  timer?.unref();if(background)void tick();
  return {read,change,tick,close(){closed=true;clearInterval(timer);}};
}
