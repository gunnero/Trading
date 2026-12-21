import {chainClock,positive} from './option-chain.mjs';
import {MAX_OI_AGE} from './option-walls.mjs';

export function activeContracts(chain,now){
  const fresh=(at,age)=>Number.isFinite(at)&&at<=now+1000&&at>=now-age;
  const stock=chain?.stock;
  const clock=chainClock(now,chain?.symbol);
  if(chain?.status!=='ready'||chain.cached||!clock.open||chain.expiry<clock.first||!chain.dates?.includes(chain.expiry)||!fresh(chain.at,15000)||
     stock?.mode!==1||stock.issue||!positive(stock.last)||!fresh(stock.tradeTime,15000))return [];
  return chain.contracts.filter(c=>c.symbol===chain.symbol&&c.listing===chain.listing&&c.expiry===chain.expiry&&
    c.mode===1&&!c.cached&&!c.issue&&positive(c.strike)&&(c.right==='C'?c.strike>stock.last:c.right==='P'&&c.strike<stock.last)&&
    Number.isSafeInteger(c.oi)&&c.oi>=0&&Number.isSafeInteger(c.volume)&&c.volume>c.oi&&
    fresh(c.oiAt,MAX_OI_AGE)&&fresh(c.volumeAt,MAX_OI_AGE)).sort((a,b)=>b.volume-a.volume);
}

export function totals(rows){
  const repeats=new Map(),premium={C:0,P:0};
  const contract=r=>[r.key,r.expiry,r.strike,r.right].join('/');
  for(const r of rows){
    premium[r.right]+=r.premium;
    repeats.set(contract(r),(repeats.get(contract(r))||0)+1);
  }
  return {premium,count:r=>repeats.get(contract(r))};
}

// Each observation is cumulative session volume, never an individual print.
// Keep only consecutive qualifying readings from this visible window.
export function volumeChanges(previous,activity,now){
  const samples=new Map(),alerts=[];
  for(const row of activity){
    const {key,volume,volumeAt:at}=row;
    if(!key||row.cached||!Number.isFinite(at)||at<now-MAX_OI_AGE||at>now+1000)continue;
    const old=previous.get(key),last=old?.points.at(-1);
    if(last&&at===last.at&&volume===last.volume){samples.set(key,old);continue;}
    const continuous=last&&at>last.at&&volume>=last.volume;
    const points=continuous?old.points.filter(p=>at-p.at<=MAX_OI_AGE):[];
    let mutedUntil=old?.mutedUntil||0;
    const first=points[0],delta=volume-first?.volume;
    if(first&&at>=mutedUntil&&delta>=1000&&delta*5>=first.volume){
      alerts.push({key,at,delta,percent:Math.floor(delta/first.volume*100)});
      mutedUntil=at+MAX_OI_AGE;
    }
    points.push({at,volume});
    samples.set(key,{points,mutedUntil});
  }
  return {samples,alerts};
}

// Match both sides at each displayed strike independently for each metric.
// A missing put (or call) must never count as zero or bias the split.
export function windowActivity(chain,now){
  const strikes=[...new Set(chain?.window||[])].filter(positive);
  const clock=chainClock(now,chain?.symbol);
  const fresh=(at,age)=>Number.isFinite(at)&&at<=now+1000&&at>=now-age;
  if(!strikes.length||!clock.open||chain.status!=='ready'||chain.cached||!fresh(chain.at,15000)||
    !chain.dates?.includes(chain.expiry)||chain.expiry<clock.first)return null;
  const legs=(chain.contracts||[]).filter(c=>c.symbol===chain.symbol&&c.listing===chain.listing&&
    c.expiry===chain.expiry&&c.mode===1&&!c.cached&&!c.issue);
  const pairs=[];
  for(const strike of strikes){
    const [calls,puts]=['C','P'].map(side=>legs.filter(c=>c.strike===strike&&c.right===side));
    if(calls.length===1&&puts.length===1)pairs.push([calls[0],puts[0]]);
  }
  function sum(field){
    const stamp=field+'At';
    let calls=0,puts=0,count=0,oldest=Infinity;
    for(const pair of pairs){
      if(!pair.every(c=>Number.isSafeInteger(c[field])&&c[field]>=0&&fresh(c[stamp],MAX_OI_AGE)))continue;
      calls+=pair[0][field];
      puts+=pair[1][field];
      oldest=Math.min(oldest,pair[0][stamp],pair[1][stamp]);
      count++;
    }
    return count&&Number.isSafeInteger(calls+puts)?{calls,puts,count,oldest}:null;
  }
  return {size:strikes.length,volume:sum('volume'),oi:sum('oi')};
}
