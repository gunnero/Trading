import {chainClock} from '../src/data/option-chain.mjs';
import {fail} from './chain-feed.mjs';

// Retain verified identities privately across service restarts. Only active
// viewers lease extra quotes, and alert rules always take the first slots.
export function pinQuotes({store,resolve,now,listed}){
  const leases=new Map();
  let current=new Map();
  const eligible=r=>r.expiry>=chainClock(now(),r.symbol).first&&(!r.listing||listed(r));
  function register(key){
    const row=resolve(key);
    if(!Number.isSafeInteger(row.id)||row.id<=0||!eligible(row))throw fail(409,'Verify this contract again.');
    const {symbol,strike,expiry,right,listing,id}=row;
    const prior=store.read();
    if(!prior.some(r=>r.key===key&&r.id===id))
      store.save([{key,symbol,strike,expiry,right,listing,id},...prior.filter(r=>r.key!==key&&eligible(r))].slice(0,100));
    return {verified:true};
  }
  function read(keys){
    if(keys.length>8||keys.some(k=>!k||k.length>128))throw fail(400,'Choose up to eight pins.');
    const pins=keys.map(key=>{
      const r=store.read().find(p=>p.key===key);
      if(!r||!eligible(r))return {key,reason:'Open to verify'};
      const {id,...leg}=r;
      if(!chainClock(now(),r.symbol).open)return {...leg,reason:'Closed'};
      if(leases.has(key)||leases.size<32)leases.set(key,{r,until:now()+12000});
      return {...leg,...(current.get(key)||{reason:leases.has(key)?'Connecting':'At capacity'})};
    });
    return {pins};
  }
  function allocate(ids,at){
    const next=new Map();
    for(const [key,{r,until}] of leases){
      if(until<=at||!chainClock(at,r.symbol).open){leases.delete(key);continue;}
      if(ids.size>=12&&!ids.has(r.id))next.set(key,{reason:'At capacity'});
      else ids.add(r.id);
    }
    return (ticks,enabled)=>{
      for(const [key,{r}] of leases){
        if(next.has(key))continue;
        const row=ticks[r.id];
        if(!row){next.set(key,{reason:enabled?'Connecting':'Feed disabled'});continue;}
        const {mode,bid,ask,bidAt,askAt,issue,model,last,tradeTime,volume,volumeAt,bidSize,askSize,bidSizeAt,askSizeAt}=row;
        const interest=r.right==='C'?'callOI':'putOI';
        const oi=row[interest]??row.oi,oiAt=row[interest+'At']??row.oiAt;
        next.set(key,{mode,bid,ask,bidAt,askAt,issue,model,last,tradeTime,volume,volumeAt,oi,oiAt,bidSize,askSize,bidSizeAt,askSizeAt});
      }
      current=next;
    };
  }
  // Read-only history and chat plans can use an eligible verified identity.
  // Paper fills still require resolution by the current chain window.
  function historyLeg(key){
    const row=store.read().find(p=>p.key===key);
    return row&&eligible(row)?row:null;
  }
  return {register,read,allocate,historyLeg};
}
