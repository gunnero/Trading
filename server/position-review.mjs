import {tradeResult} from '../src/data/journal.mjs';
import {fail} from './chain-feed.mjs';

function exact(leg,trade){
  return leg?.id>0&&String(trade.conId)===String(leg.id)&&trade.multiplier===100&&
    trade.symbol===leg.symbol&&trade.expiration===leg.expiry&&trade.strike===leg.strike&&
    trade.optionType===(leg.right==='C'?'CALL':'PUT')&&['long','short'].includes(trade.position)&&
    trade.entryPrice>0&&trade.quantity>0;
}

export function positionReview({store,plans,readTrades,resolve}){
  function link({key,tradeId,planId}){
    const leg=resolve(key),matches=readTrades().filter(t=>t.id===tradeId&&exact(leg,t));
    if(matches.length!==1)throw fail(409,'Verify the exact fill before linking.');
    const [trade]=matches;
    if(planId!==null&&!plans.candidates(trade).some(p=>p.id===planId))throw fail(409,'Choose an eligible pre-entry plan.');
    const links=store.read().filter(row=>row.tradeId!==tradeId);
    if(planId!==null)links.push({key,tradeId,planId});
    if(links.length>5000)throw fail(409,'Plan link limit reached.');
    store.save(links);
    return {saved:true};
  }
  function read(keys){
    if(!keys.length||keys.length>8||keys.some(key=>!key||key.length>128))throw fail(400,'Choose up to eight verified contracts.');
    const links=store.read(),trades=readTrades();
    return [...new Set(keys)].map(key=>{
      const leg=resolve(key);
      if(!leg)return {key,unavailable:true};
      const fills=trades.filter(t=>exact(leg,t)).map(t=>{
        const {id,account,quantity,entryAt,exitAt,entryPrice,exitPrice,position,fees}=t;
        const {gross,net}=tradeResult(t);
        const candidates=plans.candidates(t).map(p=>p.id);
        const planId=links.find(l=>l.key===key&&l.tradeId===id&&candidates.includes(l.planId))?.planId;
        return {id,account,quantity,entryAt,exitAt,entryPrice,exitPrice,position,fees,gross,net,candidates,planId};
      });
      return {key,fills};
    });
  }
  return {link,read};
}
