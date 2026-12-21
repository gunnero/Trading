import {spawn} from 'node:child_process';
import {isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {marketDay} from '../src/data/calendar.mjs';
import {tradingDay} from '../src/data/market-session.mjs';
import {readWatchlist} from '../src/data/watchlist.mjs';
import {createBitstampWatchlist,createLiveWatchlistState,liveBasket} from './live-watchlist.mjs';
import {ibkrBar,ibkrSession,createIbkrSetupRequests} from './ibkr-setup-bars.mjs';
import {createIbkrOrderFlow} from './ibkr-order-flow.mjs';

const symbols=['SPY','QQQ'];
const modes={1:'live',2:'frozen',3:'delayed',4:'delayed-frozen'};
const barLength=120, displayBars=120, maxBars=800, retryMs=30_000;
const heartbeatTimeout=45_000;
const positive=value=>Number.isFinite(value)&&value>0&&value<1_000_000;
const track=()=>({conId:null,mode:null,trade:null,bars:new Map(),historyReady:false,barUpdatedAt:null,issues:{}});

export function createIbkrPreviewState(now=Date.now){
  let sessionCache=new Map(),instruments;
  function reset(){instruments=new Map(symbols.map(symbol=>[symbol,track()]));sessionCache=new Map();}
  reset();
  function sessionFor(date){
    if(!sessionCache.has(date)){
      sessionCache.set(date,ibkrSession(date));
      if(sessionCache.size>10)sessionCache.delete(sessionCache.keys().next().value);
    }
    return sessionCache.get(date);
  }
  function saveBar(item,row){
    const candle=ibkrBar(row,barLength,sessionFor,now());
    if(!candle)return;
    const {timestamp}=candle;
    candle.complete=item.bars.get(timestamp)?.complete||false;
    item.bars.set(timestamp,candle);
    const sorted=[...item.bars.keys()].sort((a,b)=>a-b);
    for(const prior of sorted.slice(0,-1))item.bars.get(prior).complete=true;
    for(const removed of sorted.slice(0,-maxBars))item.bars.delete(removed);
    return sorted.at(-1)===timestamp;
  }
  function ingest(message){
    const item=instruments.get(message?.symbol);
    if(!item)return;
    if(message.event==='issue'&&['listing','quote','history'].includes(message.channel)){
      item.issues[message.channel]=Number.isInteger(message.code)?message.code:true;
      if(message.channel==='quote')item.trade=null;
      if(message.channel==='history'){item.historyReady=false;item.barUpdatedAt=null;item.bars.clear();}
      return;
    }
    if(message.event==='listing'&&Number.isSafeInteger(message.conId)&&message.conId>0){
      if(item.conId!==null&&item.conId!==message.conId)return;
      item.conId=message.conId;delete item.issues.listing;
    }
    if(!item.conId)return;
    if(message.event==='mode'&&Object.hasOwn(modes,message.mode)){
      if(item.mode!==modes[message.mode]){item.trade=null;item.barUpdatedAt=null;}
      item.mode=modes[message.mode];
    }
    if(message.event==='trade'&&item.mode==='live'&&positive(message.price)&&Number.isSafeInteger(message.at)&&message.at>=1_500_000_000_000&&message.at<=now()+1000){
      const at=message.at,date=marketDay(at),session=sessionFor(date);
      if(session&&at>=session.open*1000&&at<session.close*1000&&at>=(item.trade?.at??0)){
        item.trade={price:message.price,at};delete item.issues.quote;
      }
    }
    if(message.event==='history'&&Array.isArray(message.rows)&&message.rows.length<=1500){
      item.bars.clear();
      item.barUpdatedAt=null;
      for(const row of message.rows)saveBar(item,row);
      item.historyReady=item.bars.size>0;
      if(item.historyReady)delete item.issues.history;
    }
    if(message.event==='bar'&&item.historyReady&&saveBar(item,message.row))item.barUpdatedAt=now();
  }
  function reading(symbol){
    const item=instruments.get(symbol);
    if(!item)return null;
    const clock=now(),date=marketDay(clock),session=sessionFor(date);
    const open=!!session&&clock>=session.open*1000&&clock<session.close*1000;
    const trade=item.trade,usable=open&&trade&&trade.at>=session.open*1000&&clock-trade.at<=30_000;
    const status=item.issues.listing?'listing-unavailable':item.issues.quote?'quote-unavailable':!open?'outside-session':item.mode&&item.mode!=='live'?item.mode:usable?'live':trade?'stale':'waiting';
    const quote=status==='live'?{price:trade.price,currency:'USD',observedAt:new Date(trade.at).toISOString()}:null;
    const rows=[...item.bars.values()].sort((a,b)=>a.timestamp-b.timestamp);
    const last=rows.at(-1),latestClosed=rows.findLast(bar=>bar.complete);
    const historyStatus=item.issues.history?'unavailable':!last?'waiting':open&&last.date===date&&item.mode==='live'&&item.barUpdatedAt!==null&&clock-item.barUpdatedAt<=30_000&&clock-last.end*1000<=30_000?'updating':'historical';
    return {symbol,status,quote,historyStatus,rows,observedAt:item.barUpdatedAt,
      lastCompletedAt:latestClosed?new Date(latestClosed.end*1000).toISOString():null,
      developing:!!last&&!last.complete,issueCode:[item.issues.listing,item.issues.quote,item.issues.history].find(Number.isInteger)??null};
  }
  function snapshot(){
    return symbols.map(symbol=>{
      const {rows,observedAt,...read}=reading(symbol);
      const candles=rows.slice(-displayBars).map(({timestamp,date,ohlc,volume,complete})=>({timestamp,date,ohlc,volume,partial:!complete}));
      return {...read,candles};
    });
  }
  return {reset,ingest,snapshot,reading};
}

export function createIbkrMarketPreview({
  python=process.env.NODE_ENV==='test'?undefined:process.env.OPENING_BELL_IBKR_MARKET_PYTHON,
  port=process.env.OPENING_BELL_IBKR_MARKET_PORT||4001,
  clientId=process.env.OPENING_BELL_IBKR_MARKET_CLIENT_ID||71,
  watchText=()=>'',
  bitstamp=process.env.NODE_ENV==='test'?null:createBitstampWatchlist(),
  launch=spawn,now=Date.now,
}={}){
  const enabled=typeof python==='string'&&isAbsolute(python)&&/^[0-9]+$/.test(port)&&Number(port)>=1024&&Number(port)<=65535&&/^[0-9]+$/.test(clientId)&&Number(clientId)>0&&Number(clientId)<=2_147_483_647;
  const orderFlow=createIbkrOrderFlow({enabled,python,port,clientId,launch,now,watchText});
  const state=createIbkrPreviewState(now);
  const watch=createLiveWatchlistState(now);
  const setups=createIbkrSetupRequests(now);
  let child=null,connected=false,closed=false,nextRetry=0,connectionCode=null,restarting=false,basketKey='',lastText=null,basket,idleTimer;
  let bridgeSeenAt=null;
  function stopFeeds(){
    if(child&&!restarting){restarting=true;connected=false;child.kill();}
    bitstamp?.close();
  }
  function refreshBasket(){
    const currentText=watchText();
    if(currentText!==lastText){basket=liveBasket(readWatchlist(currentText));lastText=currentText;}
    // Re-resolve the nearest dated futures every New York date change.
    const day=marketDay(now()).replaceAll('-',''),listings=[...basket.ibkr.values()];
    const signature=JSON.stringify(listings);
    const key=listings.some(listing=>listing.type==='FUT')?`${day}:${signature}`:signature;
    if(key!==basketKey){
      basketKey=key;connected=false;connectionCode=null;setups.reset();state.reset();watch.reset(basket.ibkr);
      if(child&&!restarting){restarting=true;child.kill();}
    }
    return {signature,day};
  }
  function start(){
    const {signature,day}=refreshBasket();
    if(!enabled||closed||child||now()<nextRetry)return;
    const script=fileURLToPath(new URL('./ibkr-market-bridge.py',import.meta.url));
    const worker=launch(python,['-I',script,String(port),String(clientId),signature,day],{stdio:['pipe','pipe','ignore'],env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8'}});
    child=worker;let buffered='';
    worker.stdin?.on('error',()=>{if(child===worker)setups.reset();});
    const limit=setTimeout(()=>{if(child===worker&&!connected)worker.kill();},15_000);
    limit.unref();
    function finish(){
      if(child!==worker)return;
      clearTimeout(limit);child=null;connected=false;nextRetry=now()+(restarting?0:retryMs);restarting=false;setups.reset();state.reset();watch.reset(basket.ibkr);
    }
    worker.once('error',finish);
    worker.once('exit',finish);
    worker.stdout.setEncoding('utf8');
    worker.stdout.on('data',chunk=>{
      if(child!==worker||closed||restarting)return;
      buffered+=chunk;
      const lines=buffered.split('\n');buffered=lines.pop();
      if(buffered.length>200_000){worker.kill();return;}
      for(const line of lines){
        if(line.length>200_000){worker.kill();return;}
        let message;try{message=JSON.parse(line);}catch{continue;}
        if(message?.event==='ready'){connected=true;bridgeSeenAt=now();connectionCode=null;clearTimeout(limit);}
        else if(message?.event==='heartbeat'&&connected)bridgeSeenAt=now();
        else if(message?.event==='disconnected'){
          connectionCode=Number.isInteger(message.code)?message.code:null;connected=false;setups.reset();state.reset();watch.reset(basket.ibkr);worker.kill();return;
        }else if(connected&&message?.event==='setup')setups.ingest(message);
        else if(connected){state.ingest(message);watch.ingest(message);}
      }
    });
  }
  function requestFeed(){
    clearTimeout(idleTimer);
    idleTimer=setTimeout(stopFeeds,120_000);idleTimer.unref();
    if(child&&connected&&now()-bridgeSeenAt>=heartbeatTimeout){
      connected=false;
      child.kill();
    }
    start();
  }
  function readListing(listing){
    if(listing.type==='CRYPTO')return bitstamp?.read(listing);
    if(!enabled)return null;
    if(!basket.ibkr.has(listing.key))return {status:'unavailable',message:'Watchlist exceeds the configured IBKR data-line capacity.'};
    return connected?watch.read(listing):{status:'unavailable',message:child?'IBKR market data is connecting.':'Mac TWS data is unavailable.'};
  }
  function readQuotes(keys){
    refreshBasket();
    const readings=keys.flatMap(key=>basket.byKey.has(key)?[[key,basket.byKey.get(key)]]:[]);
    if(!readings.length)return {};
    requestFeed();
    if(readings.some(([,listing])=>listing.type==='CRYPTO'))bitstamp?.ensure(basket.crypto);
    return Object.fromEntries(readings.map(([key,listing])=>[key,readListing(listing)]));
  }
  function primaryChart(symbol){
    if(!enabled||!symbols.includes(symbol))return null;
    requestFeed();
    if(!connected)return null;
    const read=state.reading(symbol),quote=watch.read(basket.ibkr.get(symbol)).quote;
    return read.status==='live'&&read.historyStatus==='updating'&&quote?.sessionType==='regular'?{...read,quote}:null;
  }
  async function setupBars(symbol,frame){
    if(!enabled||closed)return null;
    requestFeed();
    const listing=basket.byKey.get(symbol);
    if(!connected||listing?.type!=='STK'||!basket.ibkr.has(listing.key))return null;
    if(frame==='2m'&&symbols.includes(listing.key)){
      const streaming=primaryChart(listing.key);
      if(streaming)return streaming;
    }
    const worker=child,trade=watch.read(listing).quote;
    if(!trade?.live||trade.sessionType!=='regular'||!worker?.stdin?.writable)return null;
    const snapshot=await setups.read(listing.key,frame,command=>worker.stdin.write(JSON.stringify(command)+'\n'));
    if(!snapshot||worker!==child||!connected||closed||restarting)return null;
    const quote=watch.read(listing).quote;
    return quote?.live&&quote.sessionType==='regular'?{...snapshot,quote}:null;
  }
  async function waitForPrimaryChart(symbol){
    const first=primaryChart(symbol),day=tradingDay(marketDay(now()));
    if(first||!child||closed||day.kind!=='session'||now()<Date.parse(day.open)||now()>=Date.parse(day.close))return first;
    // Ask DESK may be the first view to request the bridge after it goes idle.
    const deadline=Date.now()+4_000;
    while(child&&!closed&&Date.now()<deadline){
      await delay(200);
      const snapshot=primaryChart(symbol);
      if(snapshot)return snapshot;
    }
    return null;
  }
  async function middleware(req,res,next){
    const url=new URL(req.url,'http://localhost');
    if(url.pathname==='/api/market/ibkr-order-flow')return orderFlow.handle(req,res,url);
    if(!['/api/market/ibkr-preview','/api/market/watchlist-live'].includes(url.pathname))return next();
    res.setHeader('Cache-Control','no-store');
    if(req.method!=='GET'){res.writeHead(405,{Allow:'GET'});res.end();return;}
    // The global indicator may observe an existing bridge, never start or extend one.
    const passive=url.pathname==='/api/market/ibkr-preview'&&url.searchParams.get('view')==='status'&&url.searchParams.has('passive');
    if(!passive)requestFeed();
    const status=!enabled?'disabled':connected?(now()-bridgeSeenAt>=heartbeatTimeout?'unavailable':'connected'):
      child?'connecting':passive&&now()>=nextRetry?'idle':'unavailable';
    res.setHeader('Content-Type','application/json; charset=utf-8');
    if(url.pathname==='/api/market/ibkr-preview'&&url.searchParams.get('view')==='status'){
      let liveCount=0,lastQuoteAt=null;
      if(status==='connected')for(const listing of basket.ibkr.values()){
        const quote=watch.read(listing).quote;
        if(!quote?.live)continue;
        liveCount++;
        if(!lastQuoteAt||quote.observedAt>lastQuoteAt)lastQuoteAt=quote.observedAt;
      }
      res.end(JSON.stringify({status,connectionCode,checkedAt:new Date(now()).toISOString(),
        liveCount,trackedCount:enabled?basket?.ibkr.size||0:0,lastQuoteAt,...(status==='connected'&&watch.health())}));
      return;
    }
    if(url.pathname==='/api/market/watchlist-live'){
      bitstamp?.ensure(basket.crypto);
      const quotes=Object.fromEntries(basket.rows.map(({entry,listing})=>{
        let result;
        if(!listing)result={status:'unavailable',message:'No verified live mapping for this listing.'};
        else result=readListing(listing);
        return [entry.id,result];
      }).filter(([,result])=>result));
      res.end(JSON.stringify({status,quotes}));return;
    }
    res.end(JSON.stringify({status,connectionCode,instruments:connected?state.snapshot():[]}));
  }
  function close(){closed=true;setups.reset();clearTimeout(idleTimer);orderFlow.close();stopFeeds();}
  return {middleware,close,primaryChart,waitForPrimaryChart,setupBars,readQuotes,orderFlow:orderFlow.read};
}
