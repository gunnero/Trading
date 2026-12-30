import {liveWindow} from './desk-activity.mjs';
import {positive,closest,spread,quoteState} from './option-chain.mjs';
import {fresh,modelOk} from './chain-study.mjs';
import {MAX_OI_AGE} from './option-walls.mjs';
import {marketDay} from './calendar.mjs';

export const intervals=[1,5,15,30];
const count=n=>Number.isSafeInteger(n)&&n>=0;
export const ratio=(puts,calls)=>count(puts)&&count(calls)&&calls>0?puts/calls:null;
export const lead=split=>!split?'Unavailable':split.calls===split.puts?'Even':split.calls>split.puts?'Calls':'Puts';

// Each metric needs two distinct sides. Duplicate legs and missing counters
// invalidate the pair for that metric, independently of the other strikes.
export function pairs(rows,field='volume'){
  const map=new Map();
  for(const row of rows){
    if(!positive(row.strike)||!['C','P'].includes(row.right))continue;
    const group=map.get(row.strike)||{};
    group[row.right]=row.right in group?null:row;
    map.set(row.strike,group);
  }
  return [...map.values()].filter(p=>p.C?.key&&p.P?.key&&p.C.key!==p.P.key&&
    count(p.C[field])&&count(p.P[field])).sort((a,b)=>a.C.strike-b.C.strike);
}
export function split(paired,field='volume'){
  if(!paired.length)return null;
  const calls=paired.reduce((s,p)=>s+p.C[field],0);
  const puts=paired.reduce((s,p)=>s+p.P[field],0);
  return count(calls+puts)?{calls,puts,pc:ratio(puts,calls),count:paired.length}:null;
}
export function liveFrame(chain,now){
  const scope=liveWindow(chain,now);
  if(!scope)return null;
  const {stock,window,expiry,at,clock}=chain;
  const spot=stock?.mode===1&&!stock.issue&&positive(stock.last)&&fresh(stock.tradeTime,now)?stock.last:null;
  const rows=(chain.contracts||[]).filter(c=>c.key&&c.expiry===expiry&&c.symbol===chain.symbol&&
    c.listing===chain.listing&&window.includes(c.strike)&&['C','P'].includes(c.right)&&
    c.mode===1&&!c.cached&&!c.issue).map(c=>({
      key:c.key,symbol:c.symbol,strike:c.strike,right:c.right,leg:c,
      volume:fresh(c.volumeAt,now,MAX_OI_AGE)&&count(c.volume)?c.volume:null,
      oi:fresh(c.oiAt,now,MAX_OI_AGE)&&count(c.oi)?c.oi:null,
      iv:modelOk(c,now)&&positive(c.model.iv)?c.model.iv:null,
      width:quoteState(c,clock,now)==='Live'?spread(c).percent:null
    }));
  return {scope,at,spot,rows,expiry,day:clock.today,atm:closest(chain.strikes||window,spot)};
}
export function describe(frame){
  const volumePairs=pairs(frame.rows);
  return {...frame,volumePairs,volume:split(volumePairs),oi:split(pairs(frame.rows,'oi'),'oi')};
}
export function records(result,listing,day){
  if(result?.selected!==day||result.listing!==listing)return [];
  return (result.records||[]).filter(r=>r.expiry>=day&&Number.isSafeInteger(r.at)&&marketDay(r.at)===day&&Array.isArray(r.rows))
    .map(r=>describe({...r,day})).sort((a,b)=>a.at-b.at);
}
const signature=p=>JSON.stringify([p.C.key,p.P.key,p.C.strike]);
// Intersect exact contracts. A counter correction or a coverage gap cannot be
// interpreted as flow. The archive is sampled about once per minute.
export function compare(frames,index,minutes){
  const end=frames[index];
  if(!end?.volume||!intervals.includes(minutes))return null;
  const target=end.at-minutes*60000;
  let start=index-1;
  while(start>=0&&frames[start].at>target)start--;
  if(start<0||target-frames[start].at>Math.min(35000,minutes*15000))return null;
  const base=frames[start];
  let matched=new Map(base.volumePairs.map(p=>[signature(p),{first:p,last:p}]));
  for(let i=start+1;i<=index;i++){
    const frame=frames[i];
    if(frame.day!==end.day||frame.expiry!==end.expiry||frame.scope!==end.scope||
       frame.at-frames[i-1].at>95000||frame.at<=frames[i-1].at)return null;
    const next=new Map();
    for(const pair of frame.volumePairs){
      const key=signature(pair),prev=matched.get(key);
      if(prev&&pair.C.volume>=prev.last.C.volume&&pair.P.volume>=prev.last.P.volume)
        next.set(key,{first:prev.first,last:pair});
    }
    matched=next;
  }
  if(!matched.size)return null;
  const changes=new Map(),initial=[],final=[];
  for(const {first,last} of matched.values()){
    initial.push(first);final.push(last);
    for(const side of ['C','P']){
      const a=first[side],b=last[side];
      changes.set(b.key,{strike:b.strike,volume:b.volume-a.volume,iv:positive(a.iv)&&positive(b.iv)?100*(b.iv-a.iv):null});
    }
  }
  const before=split(initial),after=split(final);
  if(!before||!after)return null;
  const calls=after.calls-before.calls,puts=after.puts-before.puts;
  const move=positive(end.spot)&&positive(base.spot)?100*(end.spot/base.spot-1):null;
  return {start:base.at,at:end.at,startPrice:base.spot,endPrice:end.spot,minutes,move,count:matched.size,changes,before,after,
    strikes:final.map(p=>p.C.strike),calls,puts,pc:ratio(puts,calls),
    shift:before.pc!=null&&after.pc!=null?after.pc-before.pc:null};
}

export function audit(frames,minutes){
  const checks=frames.map((_,i)=>compare(frames,i,minutes)).filter(r=>r&&r.move!=null);
  const falling=checks.filter(r=>r.move<0);
  const cumulative=falling.filter(r=>r.after.calls>r.after.puts);
  const recent=falling.filter(r=>r.calls>r.puts);
  const rising=checks.filter(r=>r.move>0&&r.after.puts>r.after.calls);
  const puts=checks.filter(r=>r.move>0&&r.puts>r.calls);
  return {checks,falling,cumulative,recent,rising,puts};
}

export function trend(frames){
  return frames.map((f,i)=>{
    const keys=f.volumePairs.map(signature).join('/');
    const prior=frames[i-1];
    const gap=!prior||f.at-prior.at>95000||prior.volumePairs.map(signature).join('/')!==keys||
      f.volumePairs.some((p,j)=>['C','P'].some(s=>p[s].volume<prior.volumePairs[j][s].volume));
    return {at:f.at,value:f.volume?.pc,gap};
  });
}

export function addSample(previous,frame){
  if(!frame)return [];
  // Cumulative readouts can use older readings. Short-window pace requires
  // much fresher observations on both legs at the sample boundaries.
  const rows=frame.rows.filter(c=>fresh(c.leg.volumeAt,frame.at))
    .map(({key,strike,right,iv,volume})=>({key,strike,right,iv,volume}));
  const sample=describe({...frame,rows});
  const last=previous.at(-1);
  if(!last||last.scope!==sample.scope||sample.at<last.at||sample.at-last.at>15000)return [sample];
  if(last.at===sample.at)return previous;
  return [...previous.filter(f=>sample.at-f.at<1840000),sample];
}

export function buckets(frame,field){
  if(!frame.atm)return [];
  const groups={ITM:{C:0,P:0},ATM:{C:0,P:0},OTM:{C:0,P:0}};
  const list=pairs(frame.rows,field);
  if(!list.length)return [];
  for(const p of list)for(const side of ['C','P']){
    const r=p[side];
    const bucket=r.strike===frame.atm?'ATM':(r.strike<frame.atm)===(side==='C')?'ITM':'OTM';
    groups[bucket][side]+=r[field];
  }
  return Object.entries(groups);
}
export function printsAt(flow,chain,now){
  const premiums=new Map(),listing=chain.listing||chain.symbol;
  if(flow.status!=='ready'||!fresh(flow.at,now,120000))return premiums;
  for(const r of flow.rows||[]){
    if(r.key!==listing||r.expiry!==chain.expiry||!positive(r.premium)||
       !Number.isFinite(r.at)||r.at>now+1000||marketDay(r.at)!==chain.clock?.today)continue;
    const key=r.strike+r.right;
    premiums.set(key,(premiums.get(key)||0)+r.premium);
  }
  return premiums;
}
export function unusual(frame,delta,premiums,history,zones){
  if(!frame?.spot)return [];
  return frame.rows.filter(r=>r.volume!=null&&r.oi!=null&&r.volume>r.oi&&
      (r.right==='C'?r.strike>frame.spot:r.strike<frame.spot)).map(r=>{
    const diff=r.strike-frame.spot;
    const first=history.find(f=>f.rows.some(old=>old.key===r.key&&old.qualified));
    return {...r,multiple:ratio(r.volume,r.oi),diff,distance:diff/frame.spot*100,
      added:delta?.changes.get(r.key)?.volume,ivMove:delta?.changes.get(r.key)?.iv,
      first:first?.at,premium:premiums.get(r.strike+r.right),
      zone:zones.find(z=>r.strike>=z.low&&r.strike<=z.high)?.type};
  });
}

// Compare the same observed contract, at the same NY minute, on earlier days.
// Most same-day expirations will have insufficient comparable observations.
const nyMinute=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit'});
export function relative(row,at,prior){
  const values=[];
  for(const day of prior){
    const sample=day.find(f=>f.expiry===row.leg.expiry&&nyMinute.format(f.at)===nyMinute.format(at));
    const old=sample?.rows.find(c=>c.key===row.key);
    if(count(old?.volume))values.push(old.volume);
  }
  const mean=values.reduce((a,b)=>a+b,0)/values.length;
  return values.length>=3&&mean>0?row.volume/mean:null;
}

export function acceleration(delta,prior){
  if(!delta||!prior||delta.start!==prior.at||delta.strikes.join()!==prior.strikes.join()||
     [...delta.changes.keys()].some(k=>!prior.changes.has(k)))return null;
  const elapsed=delta.at-delta.start,previous=prior.at-prior.start;
  const speed=field=>delta[field]-prior[field]*elapsed/previous;
  return {calls:speed('calls'),puts:speed('puts')};
}
export function triggers(delta,speed,activity,atm,config){
  if(!delta||!config.enabled)return [];
  const events=[];
  if(speed)for(const side of ['calls','puts']){
    if(speed[side]>=config.rise)events.push({id:side,text:side+' accelerated · '+delta[side]+' added'});
  }
  if(delta.shift!=null&&Math.abs(delta.shift)>=config.shift)
    events.push({id:'ratio',text:'Volume P/C '+delta.before.pc.toFixed(2)+' → '+delta.after.pc.toFixed(2)});
  for(const c of activity){
    if(c.added>=config.rise&&c.multiple>=config.multiple&&c.zone)
      events.push({id:'zone-'+c.key,text:c.strike+' '+c.right+' in '+(c.zone==='S'?'supply':'demand')+' · +'+c.added});
  }
  const total=delta.changes;
  if(atm&&delta.strikes.includes(atm)){
    const added=[...total.values()].filter(r=>r.strike===atm).reduce((sum,c)=>sum+c.volume,0);
    if(added>=config.rise)events.push({id:'atm',text:'ATM '+atm+' · +'+added+' contracts'});
  }
  return events;
}

// TWS ticks 27–30 on the underlying describe the ticker, not this expiration.
// Never fill a missing side from a contract or another snapshot.
export function broadTotals(chain,now){
  const stock=chain.stock;
  if(!liveWindow(chain,now)||stock?.mode!==1||stock.issue)return {};
  function sum(field){
    const calls=stock['call'+field],puts=stock['put'+field];
    const times=['call','put'].map(side=>stock[side+field+'At']);
    if(!count(calls)||!count(puts)||!count(calls+puts)||!times.every(t=>fresh(t,now,MAX_OI_AGE)))return null;
    return {calls,puts,pc:ratio(puts,calls),oldest:Math.min(...times)};
  }
  return {volume:sum('Volume'),oi:sum('OI')};
}
