import {marketDay} from '../src/data/calendar.mjs';
import {exchangeInstant,tradingDay} from '../src/data/market-session.mjs';

const equityGroups=new Set(['STOCKS','DEPOSITARY RECEIPT','FUND']);
const venues={NASDAQ:'NASDAQ',NYSE:'NYSE',NYSEARCA:'ARCA',NYSEAMERICAN:'AMEX',AMEX:'AMEX',BATS:'BATS',CBOE:'BATS'};
const arcaAliases=new Set(['AMEX:SPY','AMEX:IWM','AMEX:GLD']); // TradingView labels these NYSE Arca listings AMEX.
const futures={
  'CME_MINI:ES1!':['ES','CME'],'CME_MINI:NQ1!':['NQ','CME'],'CME_MINI:RTY1!':['RTY','CME'],
  'NYMEX:CL1!':['CL','NYMEX'],'COMEX:GC1!':['GC','COMEX'],
};
const bitstamp={'BITSTAMP:BTCUSD':'btcusd','BITSTAMP:ETHUSD':'ethusd'};
const asset=(key,symbol,venue,type)=>({key,symbol,venue,type});
export const primaryListings=[asset('SPY','SPY','ARCA','STK'),asset('QQQ','QQQ','NASDAQ','STK')];
const vixListing={...asset('VIX','VIX','CBOE','IND'),conId:13455763};
export const ibkrLineLimit=90;

export function liveListing(entry){
  if(entry.group==='CRYPTO'&&Object.hasOwn(bitstamp,entry.id))return {key:entry.id,market:bitstamp[entry.id],type:'CRYPTO'};
  if(entry.group==='FUTURES'&&Object.hasOwn(futures,entry.id))return asset(entry.id,...futures[entry.id],'FUT');
  if(!equityGroups.has(entry.group)||!Object.hasOwn(venues,entry.exchange)||!/^[A-Z][A-Z0-9.]{0,9}$/.test(entry.symbol))return null;
  const venue=arcaAliases.has(entry.id)?'ARCA':venues[entry.exchange];
  return primaryListings.find(listing=>listing.symbol===entry.symbol&&listing.venue===venue)||asset(`${venue}:${entry.symbol}`,entry.symbol,venue,'STK');
}

export function liveBasket(entries){
  const rows=entries.map(entry=>({entry,listing:liveListing(entry)}));
  const ibkr=new Map([...primaryListings,vixListing].map(listing=>[listing.key,listing]));
  const crypto=new Map();
  for(const {listing} of rows){
    if(listing?.type==='CRYPTO')crypto.set(listing.key,listing);
    else if(listing&&ibkr.size<ibkrLineLimit)ibkr.set(listing.key,listing);
  }
  const byKey=new Map([...primaryListings,vixListing].map(listing=>[listing.key,listing]));
  const equities=new Map();
  for(const {entry,listing} of rows){
    if(!listing)continue;
    byKey.set(entry.id,listing);
    if(listing.type==='STK'&&entry.group==='STOCKS')equities.set(entry.symbol,equities.has(entry.symbol)?null:listing);
  }
  for(const [symbol,listing] of equities)if(listing)byKey.set(`EARNINGS:${symbol}`,listing);
  for(const symbol of ['ES','NQ']){
    const listing=byKey.get(`CME_MINI:${symbol}1!`);
    if(listing)byKey.set(symbol,listing);
  }
  return {rows,ibkr,crypto,byKey};
}

const number=(value,max=1_000_000)=>typeof value==='number'&&Number.isFinite(value)&&value>0&&value<max;
const recent=(at,now)=>Number.isSafeInteger(at)&&at<=now+1000&&at>=now-30_000;
const iso=at=>new Date(at).toISOString();

function stockSession(day,at){
  if(day.kind!=='session'||at<Date.parse(day.pre)||at>=Date.parse(day.post))return null;
  if(at<Date.parse(day.open))return {session:'Pre-market',sessionType:'pre',sessionEnd:day.open};
  if(at<Date.parse(day.close))return {session:'Regular session',sessionType:'regular',sessionEnd:day.close};
  return {session:'After-hours',sessionType:'post',sessionEnd:day.post};
}

export function createLiveWatchlistState(now=Date.now){
  let items=new Map(),day=null,vixGlobal=null;
  function reset(listings){items=new Map([...listings].map(([key,listing])=>[key,{listing,mode:0,trade:null,close:null,conId:null,contract:null,trends:[],issue:null,indexCandidate:null}]));}
  function sessionDay(date){
    if(day?.day!==date){
      day=tradingDay(date);
      vixGlobal=day.kind==='session'?{start:Date.parse(exchangeInstant(date,3,15)),end:Date.parse(exchangeInstant(date,9,25))}:null;
    }
    return day;
  }
  function vixSession(at){
    const day=sessionDay(marketDay(at));
    if(day.kind!=='session')return null;
    if(at>=Date.parse(day.open)&&at<Date.parse(day.optionsClose))return {session:'Cboe regular session',sessionType:'regular',sessionEnd:day.optionsClose};
    if(at>=vixGlobal.start&&at<vixGlobal.end)return {session:'Cboe global session',sessionType:'pre',sessionEnd:iso(vixGlobal.end)};
    return null;
  }
  function ingest(message){
    const item=items.get(message?.symbol);
    if(!item)return;
    const {listing}=item;
    if(message.event==='listing'&&Number.isSafeInteger(message.conId)&&message.conId>0){
      if(listing.type==='IND'&&message.conId!==listing.conId)return;
      if(listing.type==='FUT'&&(!/^[A-Z0-9]{2,16}$/.test(message.contract||'')||!/^\d{8}$/.test(message.expires||'')))return;
      if(item.conId&&item.conId!==message.conId)return;
      item.conId=message.conId;
      item.contract=message.contract||null;
      item.issue=null;
    }
    if(message.event==='issue'&&['listing','quote'].includes(message.channel)){
      item.trade=null;item.close=null;item.trends=[];item.indexCandidate=null;item.issue=message.code||true;
    }
    if(!item.conId)return;
    if(message.event==='mode'&&[1,2,3,4].includes(message.mode)){
      if(item.mode!==message.mode){item.trade=null;item.close=null;item.trends=[];item.indexCandidate=null;}
      item.mode=message.mode;
    }
    if(item.mode!==1)return;
    if(message.event==='close'&&number(message.price))item.close={price:message.price,day:marketDay(now())};
    const index=listing.type==='IND';
    if(message.event===(index?'index':'trade')&&number(message.price)&&recent(message.at,now())&&message.at>=(item.trade?.at??0)){
      if(index){
        const session=vixSession(message.at);
        if(!session)return;
        const candidate=item.indexCandidate;
        // The initial index tick can be an existing value with no exchange timestamp.
        if(candidate?.sessionEnd!==session.sessionEnd||message.at-candidate.at>30_000){
          if(candidate?.sessionEnd!==session.sessionEnd)item.trends=[];
          item.trade=null;
          item.indexCandidate={price:message.price,at:message.at,sessionEnd:session.sessionEnd};
          return;
        }
        if(!item.trade&&(message.at<=candidate.at||message.price===candidate.price))return;
        item.indexCandidate={price:message.price,at:message.at,sessionEnd:session.sessionEnd};
      }
      item.trade={price:message.price,at:message.at};item.issue=null;
      const bucket=Math.floor(message.at/60000);
      if(item.trends.at(-1)?.bucket===bucket)item.trends.pop();
      if(item.trends.length===30)item.trends.shift();
      item.trends.push({bucket,price:message.price});
    }
  }
  function read(listing){
    const item=items.get(listing.key),clock=now(),sessionDate=marketDay(clock);
    const index=listing.type==='IND';
    const market=index?vixSession(clock):listing.type==='STK'?stockSession(sessionDay(sessionDate),clock):{session:'Exchange session',sessionType:'regular'};
    if(!market)return {status:'unavailable',message:index?'Outside Cboe VIX publishing hours.':'Outside U.S. stock sessions.'};
    if(!item)return {status:'unavailable',message:'IBKR market data is connecting.'};
    if(item.issue)return {status:'unavailable',message:`IBKR quote unavailable${Number.isInteger(item.issue)?` (code ${item.issue})`:''}.`};
    if(item.mode>1)return {status:'unavailable',message:`IBKR reports ${['','','frozen','delayed','delayed frozen'][item.mode]} data.`};
    const trade=item.trade;
    if(!trade||!recent(trade.at,clock))return {status:'unavailable',message:index?'Waiting for a fresh IBKR VIX value.':trade?'IBKR last trade is stale.':'Waiting for an IBKR trade.'};
    if(index&&vixSession(trade.at)?.sessionEnd!==market.sessionEnd)return {status:'unavailable',message:'Waiting for IBKR VIX in the current session.'};
    if(listing.type==='STK'&&stockSession(sessionDay(sessionDate),trade.at)?.sessionType!==market.sessionType)return {status:'unavailable',message:'Waiting for a trade in the current session.'};
    const kind=index?'index':listing.type==='STK'?'equity':'future';
    const previousClose=(index||market.sessionType==='regular')&&item.close?.day===sessionDate?item.close.price:null;
    const change=previousClose===null?null:trade.price-previousClose;
    return {status:'ok',quote:{provider:'IBKR',providerSymbol:item.contract||listing.symbol,name:index?'Cboe Volatility Index':item.contract?`${item.contract} · nearest dated contract`:listing.symbol,
      live:true,kind,currency:index?null:'USD',price:trade.price,observedAt:iso(trade.at),...(index&&{priceSource:'stream-receipt'}),sessionDate,delayMinutes:null,...market,
      previousClose,change,changePercent:change===null?null:change/previousClose*100,trend:item.trends.map(point=>point.price)}};
  }
  function health(){
    let delayed=0,frozen=0,lastTrade=0;
    for(const item of items.values()){
      if(item.issue)continue;
      if(item.mode===3||item.mode===4)delayed++;
      else if(item.mode===2)frozen++;
      lastTrade=Math.max(lastTrade,item.trade?.at||0);
    }
    return {delayed,frozen,lastTradeAt:lastTrade?iso(lastTrade):null};
  }
  return {reset,ingest,read,health};
}

export function createBitstampWatchlist({connect=url=>new WebSocket(url),now=Date.now}={}){
  let socket=null,connectionTimer=null,nextRetry=0,lastTradeAt=null,channelKey='',trades=new Map();
  function close(){
    const current=socket;
    socket=null;lastTradeAt=null;trades=new Map();clearTimeout(connectionTimer);current?.close();
  }
  function ensure(listings){
    const channels=new Map([...listings.values()].map(listing=>[`live_trades_${listing.market}`,listing]));
    const key=[...channels.keys()].sort().join(',');
    if(key!==channelKey){close();channelKey=key;nextRetry=0;}
    if(socket&&lastTradeAt!==null&&now()-lastTradeAt>60_000){close();nextRetry=now()+10_000;}
    if(!key||socket||now()<nextRetry)return;
    let current;
    try{current=connect('wss://ws.bitstamp.net');}catch{nextRetry=now()+30_000;return;}
    socket=current;
    function failed(){if(socket===current){nextRetry=now()+30_000;close();}}
    connectionTimer=setTimeout(failed,8000);connectionTimer.unref();
    current.addEventListener('open',()=>{
      if(socket!==current)return;
      clearTimeout(connectionTimer);
      lastTradeAt=now();
      for(const channel of channels.keys())current.send(JSON.stringify({event:'bts:subscribe',data:{channel}}));
    });
    current.addEventListener('message',({data})=>{
      if(socket!==current||typeof data!=='string'||data.length>10_000)return;
      let event;try{event=JSON.parse(data);}catch{return;}
      if(event?.event==='bts:request_reconnect'){failed();return;}
      const listing=channels.get(event?.channel),tick=event?.data;
      if(event?.event!=='trade'||!listing||!number(tick?.price)||!/^\d{16}$/.test(tick.microtimestamp))return;
      const at=Math.floor(Number(tick.microtimestamp)/1000);
      if(!recent(at,now())||at<(trades.get(listing.key)?.at??0))return;
      lastTradeAt=now();
      trades.set(listing.key,{at,price:tick.price});
    });
    current.addEventListener('error',failed);
    current.addEventListener('close',failed);
  }
  function read(listing){
    const trade=trades.get(listing.key);
    if(!trade||!recent(trade.at,now()))return {status:'unavailable',message:trade?'Bitstamp last trade is stale.':'Waiting for a Bitstamp trade.'};
    return {status:'ok',quote:{provider:'Bitstamp',providerSymbol:listing.market,name:listing.key.split(':')[1],live:true,kind:'crypto',currency:'USD',
      price:trade.price,observedAt:iso(trade.at),sessionDate:marketDay(trade.at),session:'24-hour trading',sessionType:'regular'}};
  }
  return {ensure,read,close};
}
