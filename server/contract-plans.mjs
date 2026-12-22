import {randomUUID} from 'node:crypto';
import {fail} from './chain-feed.mjs';
import {planTerms} from '../src/data/contract-plan.mjs';
import {chainClock} from '../src/data/option-chain.mjs';

export function contractPlans({store,resolve,now}){
  const list=()=>({plans:store.read().map(({conId,...plan})=>plan)});
  function change(input){
    const plans=store.read();
    if(input.action==='delete'){
      store.save(plans.filter(p=>p.id!==input.id));
      return list();
    }
    const terms=planTerms(input);
    if(input.action!=='create'||!terms||typeof input.key!=='string'||typeof input.note!=='string'||input.note.length>500)
      throw fail(400,'Check your plan terms.');
    if(plans.length>=500)throw fail(409,'Remove a contract plan before adding more.');
    let discussion;
    if(input.discussion!=null){
      const {id,index}=input.discussion;
      if(typeof id!=='string'||!/^[0-9a-f-]{36}$/.test(id)||!Number.isInteger(index)||index<0||index>=100)
        throw fail(400,'Invalid discussion reference.');
      discussion={id,index};
    }
    const {id:conId,symbol,listing,expiry,strike,right,key}=resolve(input.key,discussion),created=now();
    if(!Number.isSafeInteger(conId)||conId<=0||expiry<chainClock(created,symbol).first)
      throw fail(409,'Verify the selected contract again.');
    store.save([{id:randomUUID(),key,conId,symbol,listing,expiry,strike,right,created,...terms,...(discussion&&{discussion}),note:input.note.trim()},...plans]);
    return list();
  }
  function candidates(trade,saved=store.read()){
    if(trade.multiplier!==100||!trade.conId)return [];
    return saved.filter(p=>String(p.conId)===String(trade.conId)&&
      p.symbol===trade.symbol&&p.expiry===trade.expiration&&p.strike===trade.strike&&
      (p.right==='C'?'CALL':'PUT')===trade.optionType&&p.side===trade.position&&
      p.created<Date.parse(trade.entryAt)).map(({conId,...p})=>p);
  }
  function checks(trades){
    const saved=store.read();
    return trades.map(trade=>{
      const found=candidates(trade,saved);
      return {id:trade.id,matches:found.length,...(found.length===1&&{entry:found[0].entry,stop:found[0].stop})};
    });
  }
  return {list,change,candidates,checks,all:()=>store.read(),find:id=>store.read().find(p=>p.id===id)};
}
