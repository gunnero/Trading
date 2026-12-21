import {chainClock,contractLabel,quoteState,spread} from './option-chain.mjs';
const fmt=n=>Number(n.toFixed(3));
const delta=n=>(n>0?'+':'')+fmt(n);
export function changesSnapshot(quotes,sheet,pins,at){
  const entries=['QQQ','SPY'].map(symbol=>{
    const item=quotes[symbol],q=item?.quote,instrument=sheet?.instruments[symbol];
    const time=typeof q?.observedAt==='number'?q.observedAt:Date.parse(q?.observedAt);
    const price=(!q?.live||time>=at-90000&&time<=at+1000)&&item?.status==='ok'&&Number.isFinite(q?.price)&&Number.isFinite(time)?q.price:null;
    return {key:symbol,label:symbol,price,time,provider:q?.provider,day:q?.sessionDate,mode:q?.live?'Live':'Delayed / last session',
      levels:instrument?.zones,date:instrument?.sourceDate};
  });
  for(const leg of pins){
    const state=quoteState(leg,chainClock(at,leg.symbol),at);
    entries.push({key:leg.key,label:contractLabel(leg)+' · '+leg.expiry+' mid',provider:'IBKR',mode:leg.reason||state,
      time:Math.min(leg.bidAt,leg.askAt),day:chainClock(at,leg.symbol).today,
      price:state==='Live'?spread(leg).mid:null});
  }
  return {entries,at};
}
export function changesSince(before,current){
  return current.entries.map(row=>{
    const old=before?.entries.find(e=>e.key===row.key);
    const notes=[];
    if(row.price==null)notes.push(row.provider?(row.mode==='Live'?'No fresh reading':row.mode+' · no usable price'):'Price unavailable');
    else if(old?.price==null)notes.push('First reading '+fmt(row.price));
    else if(!old.day||old.day!==row.day||old.mode!==row.mode||old.provider!==row.provider||row.time<old.time)
      notes.push('No matching session or feed · '+fmt(row.price));
    else notes.push(fmt(old.price)+' → '+fmt(row.price)+' ('+delta(row.price-old.price)+')');
    if(row.levels){
      if(!old?.levels||old.date!==row.date||JSON.stringify(old.levels)!==JSON.stringify(row.levels))
        notes.push((old?.levels?'Levels updated · ':'Saved levels · ')+row.date);
      else if(row.day!==row.date)notes.push('Levels dated '+row.date);
      else if(row.price!=null&&old.price!=null&&old.day===row.day&&old.provider===row.provider&&old.mode===row.mode&&row.time>=old.time){
        const side=(p,z)=>p>z.high?'above':p<z.low?'below':'inside';
        const moved=row.levels.filter(z=>side(old.price,z)!==side(row.price,z));
        notes.push(moved.length?moved.map(z=>z.low+'–'+z.high+' · '+side(old.price,z)+' → '+side(row.price,z)).join(', '):'Same side of saved zones');
      }
    }else if(old?.levels)notes.push('No saved levels now');
    return {...row,detail:notes.join(' · ')};
  });
}
