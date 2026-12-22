import {randomUUID} from 'node:crypto';
import {fail} from './chain-feed.mjs';

export function tradeNotes({store,resolve,now}){
  function change(input){
    const notes=store.read();
    if(input.action==='delete'&&typeof input.id==='string'){
      store.save(notes.filter(n=>n.id!==input.id));
      return {deleted:true};
    }
    const {key,reason,waiting,mood}=input;
    if(input.action!=='add'||typeof key!=='string'||key.length>128||
      ![reason,waiting,mood].every(s=>typeof s==='string'&&s.length<=300)||
      ![reason,waiting,mood].some(s=>s.trim()))throw fail(400,'Write a short note first.');
    const leg=resolve(key);
    if(!leg||leg.key!==key||!Number.isSafeInteger(leg.id)||leg.id<=0)
      throw fail(409,'Open the contract again to verify it.');
    if(notes.length>=1500)throw fail(409,'Remove an older live note before adding another.');
    const {symbol,expiry,right,strike,listing}=leg;
    const note={id:randomUUID(),at:now(),key,symbol,expiry,right,strike,listing,
      reason:reason.trim(),waiting:waiting.trim(),mood:mood.trim()};
    store.save([{...note,conId:leg.id},...notes]);
    return {note};
  }
  function list(trade){
    return store.read().filter(n=>!trade||(String(n.conId)===String(trade.conId)&&trade.multiplier===100&&
      n.symbol===trade.symbol&&n.expiry===trade.expiration&&n.strike===trade.strike&&
      (n.right==='C'?'CALL':'PUT')===trade.optionType&&n.at>=Date.parse(trade.entryAt)&&
      (!trade.exitAt||n.at<=Date.parse(trade.exitAt)))).map(({conId,...n})=>n);
  }
  return {change,list};
}
