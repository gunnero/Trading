import {addDays,validDay} from './calendar.mjs';
import {tradingDay} from './market-session.mjs';
import {chainClock,positive} from './option-chain.mjs';

export const MAX_OI_AGE=300000;
export const MIN_PAIRS=5;

// Each slot must be listed by TWS. "Weekly" means the week's final exchange
// session, including a Thursday before a Friday closure. Slots can coincide.
export function wallExpiries(dates,now,symbol='SPY'){
  const {first,today}=chainClock(now,symbol);
  const listed=[...new Set(dates)].filter(d=>validDay(d)&&d>=first&&tradingDay(d).kind==='session').sort();
  const weekly=listed.find(d=>{
    const weekday=new Date(d+'T12:00Z').getUTCDay();
    for(let i=1;i<=5-weekday;i++){
      if(tradingDay(addDays(d,i)).kind!=='holiday')return false;
    }
    return true;
  });
  return {today:listed.includes(today)?today:null,next:listed.find(d=>d>today)||null,weekly:weekly||null};
}

function peak(pairs,side){
  if(pairs.length<MIN_PAIRS)return null;
  const ordered=[...pairs].sort((a,b)=>b[side]-a[side]);
  const top=ordered[0],oi=top[side],rest=ordered.slice(1).map(p=>p[side]);
  const middle=(rest[Math.floor(rest.length/2)]+rest[Math.floor((rest.length-1)/2)])/2;
  // Avoid forcing a wall on a flat chain or when most readings are zero.
  if(oi===rest[0]||middle<=0||oi<2*middle)return null;
  return {side,strike:top.strike,oi,multiple:oi/middle};
}

export function pairedInterest(data,symbol,now){
  if(data?.status!=='ready'||data.symbol!==symbol||!validDay(data.expiry)||data.expiry<chainClock(now,symbol).first||
     !Array.isArray(data.contracts)||!Array.isArray(data.window)||!data.window.every(positive)||
     !Number.isFinite(data.at)||data.at>now+1000||data.at<now-15000)return null;
  const rows=data.contracts.filter(c=>c.symbol===symbol&&c.listing===data.listing&&c.expiry===data.expiry&&!c.issue&&
    [1,2].includes(c.mode)&&Number.isSafeInteger(c.oi)&&c.oi>=0&&Number.isFinite(c.oiAt)&&
    c.oiAt<=now+1000&&c.oiAt>=now-MAX_OI_AGE);
  const pairs=[],strikes=[...new Set(data.window)].sort((a,b)=>a-b);
  let calls=0,puts=0,oldest=now,frozen=false;
  for(const strike of strikes){
    const call=rows.filter(r=>r.strike===strike&&r.right==='C');
    const put=rows.filter(r=>r.strike===strike&&r.right==='P');
    if(call.length!==1||put.length!==1)continue;
    const [c]=call,[p]=put;
    pairs.push({strike,call:c.oi,put:p.oi});
    calls+=c.oi;
    puts+=p.oi;
    oldest=Math.min(oldest,c.oiAt,p.oiAt);
    frozen ||= c.mode===2||p.mode===2;
  }
  if(!pairs.length)return null;
  return {symbol,...(data.listing&&{listing:data.listing}),expiry:data.expiry,count:pairs.length,total:strikes.length,calls,puts,oldest,frozen,
    low:strikes[0],high:strikes.at(-1),walls:['call','put'].map(side=>peak(pairs,side)).filter(Boolean)};
}

export function freshWindow(snapshot,symbol,expiry,now){
  return snapshot?.symbol===symbol&&snapshot.expiry===expiry&&validDay(expiry)&&expiry>=chainClock(now,symbol).first&&
    Number.isFinite(snapshot.oldest)&&snapshot.oldest>=now-MAX_OI_AGE&&snapshot.oldest<=now+1000;
}
