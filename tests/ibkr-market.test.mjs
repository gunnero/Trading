import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {readFileSync} from 'node:fs';
import {PassThrough} from 'node:stream';
import test from 'node:test';
import {createIbkrMarketPreview,createIbkrPreviewState} from '../server/ibkr-market.mjs';
import {createBitstampWatchlist,createLiveWatchlistState,ibkrLineLimit,liveBasket} from '../server/live-watchlist.mjs';
import {withCurrentQuotes} from '../server/market-data.mjs';
import {readWatchlist} from '../src/data/watchlist.mjs';

const open=Date.parse('2026-12-01T14:30:00Z');
const row=(offset,close=602)=>[open/1000+offset,600,close,599,604,100];
const spy=(event,fields={})=>({event,symbol:'SPY',...fields});

test('IBKR quotes require the verified listing, live data type and a recent regular-session trade',()=>{
  let now=open+6000;
  const preview=createIbkrPreviewState(()=>now);
  const quote=(price,at)=>preview.ingest(spy('trade',{price,at}));
  const result=()=>preview.snapshot()[0];
  preview.ingest(spy('mode',{mode:1}));quote(602,open+1000);
  assert.equal(result().quote,null);
  preview.ingest(spy('listing',{conId:42}));
  preview.ingest(spy('mode',{mode:3}));quote(602,open+1000);
  assert.equal(result().status,'delayed');
  assert.equal(result().quote,null);
  preview.ingest(spy('mode',{mode:1}));quote(602,open-1000);quote(602,now+5000);
  assert.equal(result().quote,null);
  quote(602,open+1000);quote(599,open);
  assert.deepEqual(result().quote,{price:602,currency:'USD',observedAt:new Date(open+1000).toISOString()});
  assert.equal(result().status,'live');
  assert.equal(preview.snapshot()[1].quote,null);
  now+=30_000;
  assert.equal(result().status,'stale');
  assert.equal(result().quote,null);
  preview.ingest(spy('issue',{channel:'quote',code:10197}));
  assert.equal(result().status,'quote-unavailable');
  assert.equal(result().issueCode,10197);
  quote(603,now);
  assert.equal(result().status,'live');
  preview.ingest(spy('mode',{mode:2}));
  assert.equal(result().status,'frozen');
  assert.equal(result().quote,null);
  now=Date.parse('2026-12-01T21:00:00Z');
  assert.equal(result().status,'outside-session');
});

test('IBKR bar updates replace the open bar and only a later source bar confirms it',()=>{
  let now=open+180_000;
  const preview=createIbkrPreviewState(()=>now),result=()=>preview.snapshot()[0];
  preview.ingest(spy('listing',{conId:42}));
  preview.ingest(spy('mode',{mode:1}));
  preview.ingest(spy('history',{rows:[row(-120),row(0),row(120),row(240),row(121),row(60,700)]}));
  assert.deepEqual(result().candles.map(candle=>candle.partial),[false,true]);
  assert.equal(result().lastCompletedAt,new Date(open+120_000).toISOString());
  now=open+242_000;
  assert.equal(result().historyStatus,'historical');
  assert.equal(result().candles.at(-1).partial,true);
  preview.ingest(spy('bar',{row:row(120,603)}));
  assert.equal(result().historyStatus,'updating');
  assert.equal(result().candles.at(-1).ohlc[1],603);
  assert.equal(result().candles.at(-1).partial,true);
  preview.ingest(spy('bar',{row:row(240)}));
  assert.deepEqual(result().candles.map(candle=>candle.partial),[false,false,true]);
  assert.equal(result().lastCompletedAt,new Date(open+240_000).toISOString());
  preview.ingest(spy('mode',{mode:3}));
  preview.ingest(spy('bar',{row:row(240)}));
  preview.ingest(spy('mode',{mode:1}));
  assert.equal(result().historyStatus,'historical');
  preview.ingest(spy('issue',{channel:'history',code:2188}));
  assert.equal(result().historyStatus,'unavailable');
  assert.equal(result().candles.length,0);
});

test('the opt-in bridge is shared, loopback-only and clears state before a bounded reconnect',async()=>{
  let now=open+6000;
  let watchText='###STOCKS,NYSE:IBM';
  const children=[];
  const preview=createIbkrMarketPreview({python:'/fixture/python',now:()=>now,watchText:()=>watchText,bitstamp:null,launch:(python,args,options)=>{
    assert.equal(python,'/fixture/python');
    assert.deepEqual(args.slice(2,4),['4001','71']);
    assert.equal(options.env.OPENING_BELL_IBKR_TOKEN,undefined);
    const child=new EventEmitter();child.stdout=new PassThrough();child.kill=()=>child.emit('exit',1);
    child.listings=JSON.parse(args[4]);children.push(child);return child;
  }});
  async function request(method='GET',url='/api/market/ibkr-preview'){
    const headers={};let value,status=200;
    await preview.middleware({url,method},{
      setHeader(name,value){headers[name]=value;},writeHead(code){status=code;},end(body){value=body?JSON.parse(body):null;},
    },()=>assert.fail('Preview route missed'));
    assert.equal(headers['Cache-Control'],'no-store');
    return {status,value};
  }
  try{
    const statusRoute='/api/market/ibkr-preview?view=status';
    assert.equal((await request('GET',statusRoute+'&passive=1')).value.status,'idle');
    assert.equal((await request('POST')).status,405);
    assert.equal(children.length,0);
    assert.equal((await request('GET',statusRoute)).value.status,'connecting');
    await request();assert.equal(children.length,1);
    const send=(event)=>children.at(-1).stdout.write(JSON.stringify(event)+'\n');
    send({event:'ready'});send(spy('listing',{conId:42}));send(spy('mode',{mode:1}));send(spy('trade',{price:602,at:open+1000}));
    assert.equal((await request()).value.instruments[0].status,'live');
    assert.deepEqual((await request('GET',statusRoute)).value,{status:'connected',connectionCode:null,
      checkedAt:new Date(now).toISOString(),liveCount:1,trackedCount:4,lastQuoteAt:new Date(open+1000).toISOString(),delayed:0,frozen:0,lastTradeAt:new Date(open+1000).toISOString()});
    assert.equal(preview.readQuotes(['SPY','NYSE:SPY']).SPY.quote.provider,'IBKR');
    assert.equal(Object.hasOwn(preview.readQuotes(['NYSE:SPY']),'NYSE:SPY'),false);
    const watchRoute='/api/market/watchlist-live?symbols=NASDAQ:NVDA';
    assert.deepEqual(Object.keys((await request('GET',watchRoute)).value.quotes),['NYSE:IBM']);
    assert.deepEqual(children[0].listings.map(item=>item.key),['SPY','QQQ','VIX','NYSE:IBM']);
    send(spy('mode',{mode:3}));
    assert.equal((await request('GET',statusRoute+'&passive=1')).value.delayed,1);
    send({event:'disconnected',code:1100});
    assert.deepEqual((await request()).value,{status:'unavailable',connectionCode:1100,instruments:[]});
    assert.equal((await request('GET',statusRoute)).value.liveCount,0);
    assert.equal(children.length,1);
    now+=30_000;
    assert.equal((await request()).value.status,'connecting');
    send({event:'ready'});
    assert.equal((await request()).value.instruments[0].quote,null);
    assert.equal(children.length,2);
    watchText='###STOCKS,NASDAQ:NVDA';
    assert.deepEqual(Object.keys((await request('GET',watchRoute)).value.quotes),['NASDAQ:NVDA']);
    assert.equal(children.length,3);
    assert.deepEqual(children[2].listings.map(item=>item.key),['SPY','QQQ','VIX','NASDAQ:NVDA']);
    send({event:'ready'});
    now+=32_000;
    send({event:'heartbeat'});
    now+=32_000;
    assert.equal((await request('GET',statusRoute)).value.status,'connected');
    now+=13_000;
    assert.equal((await request('GET',statusRoute)).value.status,'unavailable');
  }finally{preview.close();}
});

test('order flow bounds and separates trade and quote streams by symbol', async () => {
  let now = open + 1000;
  const workers = [];
  const market = createIbkrMarketPreview({
    python: '/fixture/python', port: 17496, bitstamp: null, now: () => now, watchText:()=> 'NASDAQ:NVDA',
    launch(_python, args) {
      const child = new EventEmitter();
      child.stdout = new PassThrough();
      child.send = message => child.stdout.write(JSON.stringify(message) + '\n');
      child.kill = () => child.emit('close', 0);
      workers.push({child, args});
      return child;
    },
  });
  async function request(symbol, method = 'GET') {
    let status = 200, body;
    await market.middleware({url: `/api/market/ibkr-order-flow?symbol=${symbol}`, method}, {
      setHeader(name, value) { if (name === 'Cache-Control') assert.equal(value, 'no-store'); },
      writeHead(code) { status = code; },
      end(value) { body = value ? JSON.parse(value) : null; },
    }, () => assert.fail('Order flow route missed'));
    return {status, body};
  }
  const read = async symbol => (await request(symbol)).body;
  try {
    assert.equal((await request('NVDA')).status, 400);
    assert.equal((await request('SPY', 'POST')).status, 405);
    assert.equal(workers.length, 0);
    assert.equal((await read('SPY')).status, 'connecting');
    await read('SPY');
    const {child: spy, args} = workers[0];
    assert.deepEqual(args.slice(2), ['17496', '73', 'SPY']);
    spy.send({event: 'ready'});
    spy.send({event: 'ticks', trades: [[now, 602, 100, 'FINRA'], [now, 602, 100, 'FINRA'], [now - 500, 601, 2, 'ARCA'], [now + 1500, 602, 1, 'ARCA']], quote: null});
    const opening = await read('SPY');
    assert.equal(opening.tape.status, 'live');
    assert.deepEqual(opening.tape.trades.map(trade => trade.venue), ['FINRA', 'FINRA', 'ARCA']);
    assert.notEqual(opening.tape.trades[0].id, opening.tape.trades[1].id);
    assert.equal(opening.quote.status, 'waiting');
    assert.equal(workers.length, 1);
    assert.equal((await read('QQQ')).status, 'connecting');
    assert.deepEqual(workers[1].args.slice(2), ['17496', '74', 'QQQ']);
    workers[1].child.send({event: 'ready'});
    assert.deepEqual((await read('QQQ')).tape.trades, []);
    spy.send({event: 'ticks', quote: [now, 602, 602.01, 50, 300]});
    assert.equal((await read('SPY')).quote.reading.askSize, 300);
    spy.send({event: 'ticks', trades: Array.from({length: 120}, () => [now, 602, 7, 'ARCA'])});
    assert.equal((await read('SPY')).tape.trades.length, 100);
    now += 16_000;
    assert.equal((await read('SPY')).tape.status, 'stale');
    assert.equal((await read('SPY')).quote.status, 'stale');
    spy.send({event: 'issue', feed: 'quote', code: 10089});
    assert.deepEqual((await read('SPY')).quote, {status: 'unavailable', issueCode: 10089, reading: null});
    assert.equal((await read('SPY')).tape.trades.length, 100);
    spy.send({event: 'disconnected', code: 1100});
    const stopped = await read('SPY');
    assert.equal(stopped.connectionCode, 1100);
    assert.deepEqual(stopped.tape.trades, []);
    assert.equal(stopped.status, 'unavailable');
    now += 20_000;
    assert.equal((await read('SPY')).status, 'connecting');
    assert.equal(workers.length, 3);
    assert.equal((await request('NYSE:NVDA')).status,400);
    assert.equal((await read('NASDAQ:NVDA')).status,'connecting');
    assert.deepEqual(workers[3].args.slice(2),['17496','74','NVDA','NASDAQ']);
    workers[3].child.send({event:'ready'});
    workers[3].child.send({event:'ticks',trades:[[now,123,50,'ARCA']]});
    assert.equal((await read('NASDAQ:NVDA')).tape.trades[0].price,123);
    assert.equal((await read('QQQ')).status,'unavailable');
    assert.deepEqual((await read('SPY')).tape.trades,[]);
  } finally { market.close(); }
});

test('VIX switches from Yahoo to fresh Cboe index values, then falls back when the stream stalls',async()=>{
  let now=open+6000;
  const {ibkr,byKey}=liveBasket([]),listing=byKey.get('VIX');
  const state=createLiveWatchlistState(()=>now);
  state.reset(ibkr);
  const market=withCurrentQuotes({quote:async()=>({status:'ok',quote:{price:19,provider:'Yahoo Finance'}})},
    ()=>({VIX:state.read(listing)}),()=>now);
  const read=()=>market.quote('VIX');
  const event=(type,fields)=>state.ingest({event:type,symbol:'VIX',...fields});
  const index=price=>event('index',{price,at:now});

  event('listing',{conId:42});event('mode',{mode:1});index(20);
  assert.equal((await read()).quote.provider,'Yahoo Finance');
  event('listing',{conId:13455763});event('issue',{channel:'quote',code:354});
  assert.match((await read()).liveFallback,/354/);
  event('mode',{mode:3});index(21);now+=1000;index(22);
  assert.equal((await read()).quote.provider,'Yahoo Finance');

  event('mode',{mode:1});event('close',{price:19.5});index(20);now+=1000;index(20);
  assert.equal((await read()).quote.provider,'Yahoo Finance');
  now+=14_000;index(20.5);
  const live=await read();
  assert.equal(live.quote.provider,'IBKR');
  assert.equal(live.quote.kind,'index');
  assert.equal(live.quote.change,1);
  assert.equal(live.quote.priceSource,'stream-receipt');
  assert.equal(live.quote.observedAt,new Date(now).toISOString());
  assert.equal(live.liveFallback,undefined);

  now+=30_001;
  assert.equal((await read()).quote.provider,'Yahoo Finance');
  index(21);now+=15_000;index(21.5);
  assert.equal((await read()).quote.price,21.5);
  event('mode',{mode:3});index(22);
  assert.match((await read()).liveFallback,/delayed/);
  event('mode',{mode:1});
  now=Date.parse('2026-12-01T21:15:00Z');
  index(22);
  assert.match((await read()).liveFallback,/publishing hours/);
});

test('current quotes fall back per listing and resume Mac TWS after reconnect',async()=>{
  const at=open+6000;
  const yahooCalls=[];
  const live={status:'ok',quote:{price:602,provider:'IBKR',live:true,observedAt:new Date(at).toISOString()}};
  const offline={status:'unavailable',message:'Mac TWS data is unavailable.'};
  let spyReading=live;
  const market=withCurrentQuotes({async quote(key){
    yahooCalls.push(key);
    return {status:'ok',quote:{price:601,provider:'Yahoo Finance'}};
  }},keys=>Object.fromEntries(keys.map(key=>[key,key==='SPY'?spyReading:offline])),()=>at);
  const first=await market.quotes(['SPY','QQQ']);
  assert.equal(first.SPY.quote.provider,'IBKR');
  assert.equal(first.SPY.fetchedAt,new Date(at).toISOString());
  assert.equal(first.QQQ.quote.provider,'Yahoo Finance');
  assert.equal(first.QQQ.liveFallback,offline.message);
  assert.deepEqual(yahooCalls,['QQQ']);
  spyReading=offline;
  assert.equal((await market.quote('SPY')).quote.provider,'Yahoo Finance');
  spyReading=live;
  assert.equal((await market.quote('SPY')).quote.provider,'IBKR');
  assert.deepEqual(yahooCalls,['QQQ','SPY']);
});

test('the included watchlist has mappings for all saved asset types and the bridge bounds data lines',()=>{
  const entries=readWatchlist(readFileSync(new URL('../server/seed/watchlist.txt',import.meta.url),'utf8'));
  const basket=liveBasket(entries);
  assert.equal(basket.rows.filter(row=>row.listing).length,entries.length);
  const listing=id=>basket.rows.find(row=>row.entry.id===id).listing;
  assert.deepEqual(listing('AMEX:GLD'),{key:'ARCA:GLD',symbol:'GLD',type:'STK',venue:'ARCA'});
  assert.equal(listing('CBOE:IGV').venue,'BATS');
  assert.equal(listing('NASDAQ:QQQ').key,'QQQ');
  assert.equal(listing('NYMEX:CL1!').venue,'NYMEX');
  assert.equal(listing('COMEX:GC1!').venue,'COMEX');
  assert.equal(listing('BITSTAMP:ETHUSD').market,'ethusd');
  const larger=liveBasket(readWatchlist(Array.from({length:150},(_,i)=>`NASDAQ:X${i}`).join(',')));
  assert.equal(larger.ibkr.size,ibkrLineLimit);
  assert.equal(larger.rows.length,150);
  assert.equal(liveBasket(readWatchlist('NYSE:QQQ')).rows[0].listing.key,'NYSE:QQQ');
});

test('watchlist quotes preserve exact keys, dated futures, session and fallback eligibility',()=>{
  let now=open+6000;
  const {ibkr}=liveBasket(readWatchlist('###STOCKS,NYSE:IBM,NASDAQ:IBM,###FUTURES,CME_MINI:ES1!'));
  const state=createLiveWatchlistState(()=>now);
  state.reset(ibkr);
  function feed(symbol,fields){
    state.ingest({event:'listing',symbol,conId:99,...fields});
    state.ingest({event:'mode',symbol,mode:1});
    state.ingest({event:'close',symbol,price:100});
    state.ingest({event:'trade',symbol,price:107,at:now-2000});
  }
  feed('NYSE:IBM');feed('CME_MINI:ES1!',{contract:'ESZ6',expires:'20261218'});
  const get=key=>state.read(ibkr.get(key));
  assert.ok(Math.abs(get('NYSE:IBM').quote.changePercent-7)<1e-9);
  assert.equal(get('NASDAQ:IBM').status,'unavailable');
  assert.match(get('CME_MINI:ES1!').quote.name,/ESZ6/);
  state.ingest({event:'mode',symbol:'NYSE:IBM',mode:3});
  assert.match(get('NYSE:IBM').message,/delayed/);
  now+=30_000;
  assert.match(get('CME_MINI:ES1!').message,/stale/);
});

test('Bitstamp stream uses exact spot channels and clears stale or disconnected prices',()=>{
  let now=open;
  const {crypto}=liveBasket(readWatchlist('###CRYPTO,BITSTAMP:BTCUSD,BITSTAMP:ETHUSD'));
  const socket=new EventTarget(),sent=[];
  socket.send=body=>sent.push(JSON.parse(body));socket.close=()=>{};
  const feed=createBitstampWatchlist({now:()=>now,connect:url=>{assert.equal(url,'wss://ws.bitstamp.net');return socket;}});
  const trade=(channel,at)=>socket.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({event:'trade',channel,data:{price:90_000,microtimestamp:String(at*1000)}})}));
  feed.ensure(crypto);socket.dispatchEvent(new Event('open'));
  assert.deepEqual(sent.map(message=>message.data.channel),['live_trades_btcusd','live_trades_ethusd']);
  const btc=()=>feed.read(crypto.get('BITSTAMP:BTCUSD'));
  trade('live_trades_btcusdt',now);assert.equal(btc().status,'unavailable');
  trade('live_trades_btcusd',now);assert.equal(btc().quote.price,90_000);
  now+=30_001;assert.equal(btc().status,'unavailable');
  trade('live_trades_btcusd',now);assert.equal(btc().quote.live,true);
  socket.dispatchEvent(new Event('close'));assert.equal(btc().status,'unavailable');
  feed.close();
});
