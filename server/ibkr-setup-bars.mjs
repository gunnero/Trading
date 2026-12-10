import {marketDay} from '../src/data/calendar.mjs';
import {tradingDay} from '../src/data/market-session.mjs';

export const ibkrSetupSteps=Object.freeze({'2m':120,'5m':300,'15m':900,'30m':1800});

export function ibkrSession(date){
  const day=tradingDay(date);
  return day.kind==='session'?{open:Date.parse(day.open)/1000,close:Date.parse(day.close)/1000}:null;
}

export function ibkrBar(values,step,sessionFor,now){
  if(!Array.isArray(values)||values.length!==6)return null;
  const [timestamp,open,close,low,high,volume]=values;
  if(!Number.isSafeInteger(timestamp)||timestamp<1_500_000_000||timestamp*1000>now)return null;
  if(![open,close,low,high].every(v=>Number.isFinite(v)&&v>0&&v<1_000_000)||low>Math.min(open,close)||high<Math.max(open,close))return null;
  const date=marketDay(timestamp*1000),session=sessionFor(date);
  if(!session||timestamp<session.open||timestamp>=session.close||(timestamp-session.open)%step!==0)return null;
  return {timestamp,date,sessionDate:date,start:session.open,sessionEnd:session.close,end:Math.min(timestamp+step,session.close),
    ohlc:[open,close,low,high],volume:Number.isFinite(volume)&&volume>=0?volume:null,complete:false};
}

function snapshotRows(values,step,now){
  const sessions=new Map(),bars=new Map();
  const sessionFor=date=>{
    if(!sessions.has(date))sessions.set(date,ibkrSession(date));
    return sessions.get(date);
  };
  for(const value of values){
    const row=ibkrBar(value,step,sessionFor,now);
    if(row)bars.set(row.timestamp,row);
  }
  const ordered=[...bars.values()].sort((a,b)=>a.timestamp-b.timestamp);
  for(const row of ordered)row.complete=row.end<=ordered.at(-1).timestamp;
  return ordered;
}

// The quote bridge owns the socket. Coalesce callers, bound broker requests and
// discard every snapshot (and pending response) when the connection changes.
export function createIbkrSetupRequests(now){
  const pending=new Map(),cache=new Map();
  let token=0,blockedUntil=0;
  function finish(ticket,values){
    clearTimeout(ticket.timer);
    pending.delete(ticket.token);
    const at=now(),rows=snapshotRows(values,ibkrSetupSteps[ticket.frame],at);
    const snapshot=rows.length?{rows,observedAt:at}:null;
    cache.delete(ticket.key);
    const step=ibkrSetupSteps[ticket.frame],last=rows.at(-1);
    // Recheck after a candle boundary even if the response arrived just before it.
    const nextClose=last?(last.start+(Math.floor((at/1000-last.start)/step)+1)*step)*1000:Infinity;
    const expires=snapshot?Math.min(at+20_000,nextClose):at+60_000;
    cache.set(ticket.key,{snapshot,expires});
    if(cache.size>96)cache.delete(cache.keys().next().value);
    ticket.resolve(snapshot);
  }
  function read(symbol,frame,send){
    if(!Object.hasOwn(ibkrSetupSteps,frame))return null;
    const key=symbol+'|'+frame,cached=cache.get(key);
    if(cached&&cached.expires>now())return cached.snapshot;
    for(const ticket of pending.values())if(ticket.key===key)return ticket.promise;
    if(now()<blockedUntil||pending.size>=3)return null;
    const {promise,resolve}=Promise.withResolvers();
    const ticket={key,symbol,frame,promise,resolve,token:++token};
    pending.set(ticket.token,ticket);
    ticket.timer=setTimeout(()=>finish(ticket,[]),8000);
    ticket.timer.unref();
    try{send({key:symbol,frame,token:ticket.token});}catch{finish(ticket,[]);}
    return promise;
  }
  function ingest(message){
    const ticket=pending.get(message.token);
    if(ticket&&ticket.symbol===message.symbol&&ticket.frame===message.frame){
      if(message.paced===true)blockedUntil=now()+60_000;
      finish(ticket,Array.isArray(message.rows)&&message.rows.length<=1500?message.rows:[]);
    }
  }
  function reset(){
    for(const ticket of pending.values()){clearTimeout(ticket.timer);ticket.resolve(null);}
    pending.clear();
    cache.clear();
  }
  return {read,ingest,reset};
}
