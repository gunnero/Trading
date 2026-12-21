import {chainClock,positive} from './option-chain.mjs';

export function liveWindow(chain,now){
  if(chain?.status!=='ready'||chain.cached||!chain.window?.length||!chain.dates?.includes(chain.expiry)||
    !Number.isFinite(chain.at)||chain.at<now-15000||chain.at>now+1000)return null;
  const {today,first,open}=chainClock(now,chain.symbol);
  if(!open||chain.expiry<first||chain.clock?.today!==today)return null;
  return JSON.stringify([today,chain.listing,chain.symbol,chain.expiry,chain.window]);
}

export function freshVolumes(chain,now){
  return chain.contracts.filter(c=>c.key&&c.symbol===chain.symbol&&c.listing===chain.listing&&c.expiry===chain.expiry&&
    chain.window.includes(c.strike)&&['C','P'].includes(c.right)&&c.mode===1&&!c.issue&&!c.cached&&
    Number.isSafeInteger(c.volume)&&c.volume>=0&&Number.isFinite(c.volumeAt)&&c.volumeAt>=now-15000&&c.volumeAt<=now+1000);
}

function price(stock,at){
  return stock?.mode===1&&!stock.issue&&positive(stock.last)&&stock.tradeTime>=at-15000&&stock.tradeTime<=at+1000;
}

export function awayChanges(before,after,left,returned,now){
  const scope=liveWindow(before,left);
  if(!scope||scope!==liveWindow(after,now)||returned-left<5000||after.at<returned-1000||after.at<=before.at)return null;
  const earlier=new Map(freshVolumes(before,left).map(row=>[row.key,row]));
  const moves=[];
  for(const row of freshVolumes(after,now)){
    const prev=earlier.get(row.key);
    if(prev&&row.volumeAt>prev.volumeAt&&row.volumeAt>=returned-1000&&row.volume>prev.volume)
      moves.push({key:row.key,strike:row.strike,right:row.right,delta:row.volume-prev.volume});
  }
  moves.sort((a,b)=>b.delta-a.delta);
  const change=price(before.stock,left)&&price(after.stock,now)&&after.stock.tradeTime>=returned-1000&&
    after.stock.tradeTime>before.stock.tradeTime?after.stock.last-before.stock.last:null;
  if(!moves.length&&!change)return null;
  return {moves,change,seconds:Math.round((returned-left)/1000),at:after.at,symbol:after.symbol,expiry:after.expiry};
}
