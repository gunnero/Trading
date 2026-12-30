import {spawn} from 'node:child_process';
import {isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {liveListing} from './live-watchlist.mjs';
import {validDay} from '../src/data/calendar.mjs';
import {chainClock,positive} from '../src/data/option-chain.mjs';

const script=fileURLToPath(new URL('./ibkr-chain.py',import.meta.url));
const compact=d=>d.replaceAll('-','');
const iso=d=>d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6);
const messages={listing:'TWS could not verify the underlying listing.',definitions:'TWS did not return a standard SMART chain.',
  expiry:'That expiration is no longer listed.',spot:'Waiting for an underlying price.',contracts:'TWS did not resolve this expiration.'};
export const fail=(status,message)=>Object.assign(Error(message),{status});
export function parseSelection(params,listings){
  const symbol=params.get('symbol'),expiry=params.get('expiry')||'',center=Number(params.get('center')||0);
  if(!symbol||expiry&&!validDay(expiry)||!Number.isFinite(center)||center<0||center>=100000)
    throw fail(400,'Choose a valid listing, date and strike.');
  const listing=params.get('listing')||symbol;
  if(['SPY','QQQ'].includes(symbol)&&listing===symbol)return {symbol,expiry,center};
  const entry=listings?.get(listing),stock=entry&&liveListing(entry);
  if(!entry||stock?.type!=='STK'||stock.symbol!==symbol||listing!==entry.id)
    throw fail(400,'Choose an eligible saved US listing.');
  return {symbol,listing,venue:stock.venue,expiry,center};
}
function normalize(msg,symbol,listing){
  const dates=msg.dates?.map(iso).filter(validDay)||[];
  const expiry=msg.expiry?iso(msg.expiry):null;
  const window=msg.window?.filter(positive)||[];
  if(window.length>9||msg.contracts?.length>18||msg.contracts&&!dates.includes(expiry))throw Error('Invalid window');
  const contracts=(msg.contracts||[]).map(({id,right,strike,...tick})=>{
    if(!Number.isSafeInteger(id)||id<=0||!['C','P'].includes(right)||!window.includes(strike))throw Error('Unexpected leg');
    const key=createHash('sha256').update(JSON.stringify([listing||symbol,expiry,right,strike,id])).digest('hex');
    return {...tick,key,id,symbol,...(listing&&{listing}),expiry,right,strike};
  });
  const comparisons={};
  const {peer,C,P}=msg.comparisons||{};
  const other=symbol==='SPY'?'QQQ':symbol==='QQQ'?'SPY':null;
  const live=r=>r?.mode===1&&!r.issue&&!r.cached;
  if(other&&live(peer)&&peer.symbol===other){
    const {last,close,tradeTime,callVolume,callVolumeAt,putVolume,putVolumeAt}=peer;
    comparisons.peer={symbol:other,mode:1,last,close,tradeTime,callVolume,callVolumeAt,putVolume,putVolumeAt};
  }
  if(live(C)&&live(P)&&C.strike===P.strike&&window.includes(C.strike)&&C.symbol===symbol&&P.symbol===symbol&&
    C.right==='C'&&P.right==='P'&&C.expiry===P.expiry&&/^\d{8}$/.test(C.expiry)&&typeof C.expiry==='string'&&
    dates.includes(iso(C.expiry))&&iso(C.expiry)!==expiry){
    comparisons.pair=[C,P].map(({right,strike,volume,volumeAt,oi,oiAt})=>({
      symbol,expiry:iso(C.expiry),mode:1,right,strike,volume,volumeAt,oi,oiAt
    }));
  }
  return {symbol,...(listing&&{listing}),expiry,dates,window,contracts,strikes:msg.strikes||[],stock:msg.stock,at:msg.at,
    ...(msg.comparisons&&{comparisons}),
    status:msg.error?'unavailable':msg.loading?'loading':'ready',message:messages[msg.error],code:msg.code};
}

// A single bounded TWS window belongs to the most recent explicit selection.
// Polls from an older tab cannot silently take the feed back.
export function createChainFeed({python,port,clientId,now=Date.now,launch=spawn}){
  const enabled=!!python&&isAbsolute(python)&&Number.isInteger(+port)&&+port>=1024&&+port<=65535&&
    Number.isInteger(clientId)&&clientId>0&&clientId<2147483647;
  let child=null,state=null,selection='',generation=0,lastBeat=0,changed=0,retry=0,code=null,idle,closed=false;
  function stop(delay=0){
    clearTimeout(idle);
    const proc=child;
    child=null;
    state=null;
    selection='';
    retry=now()+delay;
    if(proc){proc.stdin.end();proc.kill();}
  }
  function start(){
    const proc=launch(python,['-I','-B',script,String(port),String(clientId)],{
      stdio:['pipe','pipe','ignore'],env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8'}});
    child=proc;
    code=null;
    lastBeat=now();
    const end=()=>{if(child===proc)stop(15000);};
    proc.once('error',end);
    proc.once('close',end);
    proc.stdin.on('error',end);
    let pending='';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data',chunk=>{
      if(child!==proc)return;
      pending+=chunk;
      if(pending.length>512000)return end();
      const lines=pending.split('\n');
      pending=lines.pop();
      for(const line of lines){
        try{
          const msg=JSON.parse(line);
          if(msg.fatal){code=msg.fatal;return end();}
          if(msg.heartbeat){lastBeat=now();continue;}
          if(msg.generation!==generation)continue;
          state=normalize(msg,state.symbol,state.listing);
          if(state.status==='ready'&&!Number.isFinite(state.at))return end();
          if(state.status==='loading'||state.status==='unavailable')lastBeat=now();
        }catch{return end();}
      }
    });
  }
  function read(view,claim=false,background=false){
    const at=now(),clock=chainClock(at,view.symbol);
    const request={...view,expiry:compact(view.expiry),first:compact(clock.first),mode:clock.open?1:2};
    const key=JSON.stringify(request);
    if(!enabled||closed)return {status:'disabled',message:'Mac TWS is not configured on this server.'};
    if(child&&(at-lastBeat>45000||state?.status==='loading'&&at-changed>60000||state?.status==='ready'&&at-state.at>10000))stop(3000);
    if(!child&&at<retry)return {status:'offline',code,message:'Mac TWS disconnected. Retrying automatically.'};
    // The passive wall sampler may rotate its own window only. The Options
    // page always takes priority, even when it requests the same symbol.
    if(child&&background&&!child.background)return {status:'other'};
    if(child&&!child.background&&key!==selection&&!claim&&state?.symbol&&
        JSON.stringify(view)!==child.view)return {status:'other',message:'Another tab is viewing a different chain. Refresh to resume here.'};
    if(!child)start();
    clearTimeout(idle);
    idle=setTimeout(()=>stop(),35000);
    idle.unref();
    if(selection!==key||child.background!==background||claim&&state?.status!=='loading'){
      child.background=background;
      selection=key;
      child.view=JSON.stringify(view);
      changed=lastBeat=at;
      state={symbol:view.symbol,listing:view.listing,status:'loading'};
      child.stdin.write(JSON.stringify({...request,generation:++generation})+'\n');
    }
    const {contracts=[],...rest}=state;
    return {...rest,contracts:contracts.map(({id,...row})=>row)};
  }
  function resolve(key){
    const at=now();
    const row=!child?.background&&state?.status==='ready'&&at-state.at<=10000&&at-lastBeat<=45000&&state.contracts.find(c=>c.key===key);
    if(!row)throw fail(409,'The chain changed. Select the contract again.');
    return row;
  }
  // Alert management can inspect the current verified window without taking
  // ownership of it or extending the chain subscription.
  function currentKeys(){
    const at=now();
    return child&&!child.background&&state?.status==='ready'&&at-state.at<=10000&&at-lastBeat<=45000?
      state.contracts.map(row=>row.key):[];
  }
  return {read,resolve,currentKeys,close(){closed=true;stop();}};
}
