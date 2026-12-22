import {contractReading,sameContract} from './desk-contract.mjs';

// A journal lot is evidence as of Flex sync only. Keep each account and fill separate.
export function openLots(leg,trades){
  return trades.filter(t=>leg?.id>0&&String(t.conId)===String(leg.id)&&t.multiplier===100&&
    t.symbol===leg.symbol&&t.expiration===leg.expiry&&t.optionType===(leg.right==='C'?'CALL':'PUT')&&
    t.strike===leg.strike&&t.exitAt===null&&t.exitPrice===null&&t.entryPrice>0&&t.quantity>0)
    .map(({account,id,entryAt,entryPrice,quantity,position})=>({account,id,entryAt,entry:entryPrice,quantity,side:position}));
}

export function activeMark(snapshot,identity,basis){
  const quote=sameContract(snapshot,identity)?contractReading(snapshot):null;
  const mid=quote?.['Premium mid'];
  const move=mid>0&&basis?.entry>0?(mid-basis.entry)*(basis.side==='short'?-1:1):null;
  return {quote,mid,percent:move==null?null:100*move/basis.entry,
    gross:move==null?null:100*move*basis.quantity};
}
