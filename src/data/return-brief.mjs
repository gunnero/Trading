import {contractDelta} from './desk-contract.mjs';
import {contractLabel} from './option-chain.mjs';
import {inboxRows} from './desk-inbox.mjs';

export function returnPremium(before,after,returned){
  if(!before||!after||Math.min(after.bidAt,after.askAt)<returned-1000||
    Math.max(before.bidAt,before.askAt)>=Math.max(after.bidAt,after.askAt))return null;
  const mid=contractDelta(before,after)?.rows?.find(r=>r.label==='Premium mid');
  if(!mid)return null;
  const change=100*(mid.value/mid.old-1);
  return {title:contractLabel(before)+' · '+before.expiry,
    detail:'Mid $'+mid.old.toFixed(3)+' → $'+mid.value.toFixed(3)+' ('+(change>0?'+':'')+change.toFixed(2)+'%)',
    at:Math.min(after.bidAt,after.askAt)};
}

export function missedEvents({setup,contracts,local,roles,from,to}){
  const items=inboxRows({setup,contracts,local,now:to}).recent;
  for(const role of roles){
    if(role?.status!=='ok')continue;
    for(const z of role.instrument?.zones||[]){
      const flip=z.lastFlip;
      if(!flip)continue;
      items.push({at:flip.at*1000,title:role.instrument.symbol+' · '+role.frame+' level broken',
        detail:z.low+'–'+z.high+' · Closed '+flip.close+' · Now '+(flip.to==='D'?'demand':'supply')});
    }
  }
  return items.filter(i=>i.at>from&&i.at<=to).sort((a,b)=>b.at-a.at);
}
