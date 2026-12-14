import {chainClock,positive} from './option-chain.mjs';
import {MAX_OI_AGE} from './option-walls.mjs';

export function activeContracts(chain,now){
  const fresh=(at,age)=>Number.isFinite(at)&&at<=now+1000&&at>=now-age;
  const stock=chain?.stock;
  const clock=chainClock(now,chain?.symbol);
  if(chain?.status!=='ready'||!clock.open||chain.expiry<clock.first||!chain.dates?.includes(chain.expiry)||!fresh(chain.at,15000)||
     stock?.mode!==1||stock.issue||!positive(stock.last)||!fresh(stock.tradeTime,15000))return [];
  return chain.contracts.filter(c=>c.symbol===chain.symbol&&c.listing===chain.listing&&c.expiry===chain.expiry&&
    c.mode===1&&!c.issue&&positive(c.strike)&&(c.right==='C'?c.strike>stock.last:c.right==='P'&&c.strike<stock.last)&&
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
