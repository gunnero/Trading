import {marketDay} from '../src/data/calendar.mjs';
import {chainClock,contractLabel,quoteState} from '../src/data/option-chain.mjs';

export function decisions({store,resolve,now}){
  function record(key){
    const row=resolve(key),at=now(),prior=store.read();
    if(prior[0]?.key===key&&at-prior[0].at<5000)return;
    const state=quoteState(row,chainClock(at,row.symbol),at);
    const detail=state==='Live'?'Bid $'+row.bid+' · Ask $'+row.ask:state;
    store.save([{key,at,label:contractLabel(row)+' · '+row.expiry,detail},...prior].slice(0,1000));
  }
  function read(day){
    return store.read().filter(r=>marketDay(r.at)===day).map(({key,...item})=>item);
  }
  return {read,record};
}
