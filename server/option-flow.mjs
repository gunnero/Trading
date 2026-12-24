import {marketDay,validDay} from '../src/data/calendar.mjs';
import {fail} from './chain-feed.mjs';

const disconnected={status:'disconnected',connected:false};
const numeric=v=>typeof v==='number'?v:typeof v==='string'&&/^\d+(\.\d+)?$/.test(v)?Number(v):NaN;
const positive=n=>Number.isFinite(n)&&n>0;
const excluded=new Set(['index','multi_leg_trade','multi_leg','bid_side','mid_side','no_side']);

// The provider identifies underlyings by ticker only. Skip ambiguous listings.
function tickerKeys(listings){
  const keys=new Map();
  for(const [key,{symbol}] of listings)keys.set(symbol,keys.has(symbol)?null:key);
  return new Map([...keys].filter(([,key])=>key));
}

export function normalizeTrades(data,keys,now){
  if(!Array.isArray(data)||data.length>500)throw Error();
  const seen=new Set(),rows=[];
  for(const t of data){
    const key=keys.get(t?.underlying_symbol);
    if(!key||typeof t.id!=='string'||!t.id||seen.has(t.id)||t.canceled!==false||t.is_agg||t.is_multi_leg||
       !Array.isArray(t.tags)||!t.tags.includes('ask_side')||t.tags.some(tag=>excluded.has(tag)))continue;
    const symbol=t.underlying_symbol,expiry=t.expiry,at=Date.parse(t.executed_at);
    if(typeof t.executed_at!=='string'||!t.executed_at.endsWith('Z')||!validDay(expiry)||!Number.isFinite(at)||at>now+1000||at<now-7*86400000||expiry<marketDay(at))continue;
    const right=t.option_type==='call'?'C':t.option_type==='put'?'P':null;
    const strike=numeric(t.strike),spot=numeric(t.underlying_price),premium=numeric(t.premium);
    const volume=numeric(t.volume),oi=numeric(t.open_interest),size=numeric(t.size);
    if(!right||!positive(strike)||!positive(spot)||(right==='C'?strike<=spot:strike>=spot)||
       !positive(premium)||premium<45000||![size,volume,oi].every(Number.isSafeInteger)||
       size<=0||volume<size||oi<0||volume<=oi)continue;
    seen.add(t.id);
    const execution=['sweep','floor','cross','split','intermarket_sweep'].filter(tag=>t.tags.includes(tag));
    rows.push({key,symbol,expiry,right,strike,premium,size,volume,oi,at,...(execution.length&&{execution})});
  }
  rows.sort((a,b)=>b.at-a.at);
  const day=rows.length?marketDay(rows[0].at):null;
  return {day,rows:rows.filter(r=>marketDay(r.at)===day),limited:data.length===500};
}

async function snapshot(keys,token,request,signal,now){
  const query=new URLSearchParams({ticker_symbol:[...keys.keys()].join(','),limit:500,
    min_premium:45000,is_multi_leg:false,canceled:false,volume_greater_oi:true,
    include_agg_trades:false,is_otm:true,'tags[]':'ask_side','excluded_tags[]':'index'});
  const response=await request('https://api.unusualwhales.com/api/option-trades?'+query,{
    headers:{Authorization:'Bearer '+token,Accept:'application/json'},redirect:'error',signal});
  if(!response.ok){
    await response.body?.cancel();
    throw fail(response.status,'Trade feed unavailable.');
  }
  const chunks=[];
  let size=0;
  for await(const chunk of response.body){
    if((size+=chunk.length)>4000000)throw Error();
    chunks.push(chunk);
  }
  const at=now();
  return {connected:true,status:'ready',at,...normalizeTrades(JSON.parse(Buffer.concat(chunks)).data,keys,at)};
}

// A single owner opts in. No credential in SQLite, workspace exports, URLs or responses.
export function createOptionFlow({now=Date.now,request=fetch}={}){
  let session=null;
  function configure({token,disconnect}){
    if(disconnect!==true&&(typeof token!=='string'||!/^[-A-Za-z0-9._~+/=]{8,2048}$/.test(token)))
      throw fail(400,'Enter an Unusual Whales API token.');
    session?.controller.abort();
    session=disconnect===true?null:{token,controller:new AbortController(),next:0};
    return session?{connected:true,status:'loading'}:disconnected;
  }
  async function read(listings){
    const current=session;
    if(!current)return disconnected;
    const keys=tickerKeys(listings),scope=JSON.stringify([...keys]);
    if(current.scope!==scope){
      current.scope=scope;
      if(current.result?.status!=='unavailable')current.result=null;
    }
    if(!current.pending&&now()>=current.next){
      const signal=AbortSignal.any([current.controller.signal,AbortSignal.timeout(10000)]);
      current.pending=snapshot(keys,current.token,request,signal,now).then(result=>{
        if(current.scope===scope){current.result=result;current.lastSuccess=result.at;current.problem=null;}
        current.next=now()+55000;
      }).catch(error=>{
        const denied=[401,403].includes(error.status),limited=error.status===429;
        current.lastFailure=new Date(now()).toISOString();
        current.problem=denied?'denied':limited?'limited':'failed';
        current.next=denied?Infinity:now()+(limited?300000:60000);
        current.result={connected:true,status:'unavailable',message:denied?'Access denied. Check the API token and option trades entitlement.':
          limited?'Provider rate limit reached. Retrying in five minutes.':'Trade feed unavailable. Retrying automatically.'};
      }).finally(()=>{current.pending=null;});
    }
    await current.pending;
    if(current!==session)return disconnected;
    if(current.scope!==scope||!current.result)return {connected:true,status:'loading'};
    return current.result;
  }
  function status(){
    if(!session)return {state:'disconnected'};
    const lastSuccess=session.lastSuccess;
    return {...(session.lastFailure&&{lastFailure:session.lastFailure}),state:session.problem||(lastSuccess?'observed':'configured'),
      lastSuccess:Number.isFinite(lastSuccess)?new Date(lastSuccess).toISOString():null};
  }
  return {configure,read,status,close:()=>configure({disconnect:true})};
}
