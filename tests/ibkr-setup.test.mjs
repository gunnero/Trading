import test from 'node:test';
import assert from 'node:assert/strict';
import {createIbkrSetupRequests} from '../server/ibkr-setup-bars.mjs';
import {createMarketService,withIbkrMarket,marketDataMiddleware} from '../server/market-data.mjs';
import {tradingDay} from '../src/data/market-session.mjs';
import {setupSource,evaluateRetest} from '../src/data/retests.mjs';
import {yahooPayload} from './fixtures/market.mjs';

const date='2026-12-10',open=Date.parse(tradingDay(date).open)/1000,step=120;
const at=(open+25*step+20)*1000;
const timestamps=(start,count,seconds)=>Array.from({length:count},(_,i)=>start+i*seconds);
const raw=t=>[t,99.5,100,99,101,24];
function ibkrQuote(time=at,symbol='NVDA'){
  return {provider:'IBKR',providerSymbol:symbol,kind:'equity',currency:'USD',live:true,sessionType:'regular',
    price:101.1,observedAt:new Date(time).toISOString(),sessionDate:date};
}
async function snapshot(values,frame='2m',time=at){
  const pool=createIbkrSetupRequests(()=>time);
  const read=await pool.read('NASDAQ:NVDA',frame,({key,token})=>pool.ingest({symbol:key,token,frame,rows:values}));
  return {...read,quote:ibkrQuote(time)};
}
function marketAt(time,readLive){
  const requested=[];
  const market=createMarketService({now:()=>time,fetcher:async url=>{
    const frame=new URL(url).searchParams.get('interval');requested.push(frame);
    const payload=yahooPayload('NVDA',{price:210,start:open,step:frame==='2m'?2:60});
    payload.chart.result[0].meta.regularMarketTime=time/1000;
    return Response.json(payload);
  }});
  return {requested,service:withIbkrMarket(market,{readQuotes:()=>({}),setupBars:readLive})};
}

test('setup API uses exact-listing regular IBKR trades and closed bars with independent Yahoo daily context',async()=>{
  const values=timestamps(open,26,step).map(raw),live=await snapshot(values);
  const {requested,service}=marketAt(at,async(key,frame)=>{
    assert.equal(key,'NASDAQ:NVDA');assert.equal(frame,'2m');return live;
  });
  const res={setHeader(){},end(body){this.result=JSON.parse(body);}};
  await marketDataMiddleware(service)({url:'/api/market/setup?symbol=NASDAQ:NVDA&interval=2m&from='+date,method:'GET'},res,()=>assert.fail());
  const r=res.result;
  assert.equal(r.status,'ok');assert.equal(r.provider,'IBKR');assert.equal(r.bars.length,25);
  assert.equal(r.through,open+25*step);assert.equal(r.coverage.expected,25);
  assert.equal(r.bars.at(-1).indicators.ema21,100);assert.equal(r.bars.at(-1).indicators.vwap,100);
  assert.equal(r.quote.price,101.1);assert.deepEqual(requested,['1d']);assert.equal(r.dailyProvider,'Yahoo Finance');
  assert.equal(setupSource(evaluateRetest({zones:[{type:'S',low:105,high:106}]},date,r,at)),'IBKR');
});

test('incomplete, stale, delayed, disconnected or mismatched IBKR evidence falls back as one Yahoo setup',async()=>{
  const values=timestamps(open,26,step).map(raw),live=await snapshot(values);
  const gap=await snapshot(values.filter((_,i)=>i!==8));
  const tail=await snapshot(values.slice(0,-1));
  for(const sample of [null,gap,tail,{...live,observedAt:at-31_000},
    {...live,quote:{...live.quote,observedAt:new Date(at-31_000).toISOString()}},
    {...live,quote:{...live.quote,live:false}},{...live,quote:{...live.quote,sessionType:'pre'}},
    {...live,quote:ibkrQuote(at,'QQQ')},await snapshot(values.map(r=>[...r.slice(0,5),null]))]){
    const {service}=marketAt(at,()=>sample);
    const r=await service.setupHistory('NASDAQ:NVDA','2m',date);
    assert.equal(r.status,'ok');assert.equal(r.provider,'Yahoo Finance');assert.equal(r.liveFallback,true);
    assert.equal(r.quote.provider,r.provider);assert.equal(r.quote.price,210);assert.equal(r.coverage.received,25);
  }
  let reads=0;
  const {service}=marketAt(at,()=>++reads===1?live:null);
  assert.equal((await service.setupHistory('NASDAQ:NVDA','2m',date)).provider,'Yahoo Finance');
  assert.equal(reads,2);
});

test('4h broker setups require complete session-anchored hours and preserve their VWAP',async()=>{
  const time=(open+4*3600+32)*1000,halfHour=1800;
  const days=Array.from({length:20},(_,i)=>new Date((open-(20-i)*86400)*1000).toISOString().slice(0,10));
  const prior=days.map(tradingDay).filter(s=>s.kind==='session').flatMap(s=>
    timestamps(Date.parse(s.open)/1000,(Date.parse(s.close)-Date.parse(s.open))/1000/halfHour,halfHour));
  const values=[...prior,...timestamps(open,9,halfHour)].map(raw);
  const live=await snapshot(values,'30m',time);
  const {service}=marketAt(time,(symbol,frame)=>{assert.equal(frame,'30m');return live;});
  const r=await service.setupHistory('NASDAQ:NVDA','4h',date);
  assert.equal(r.provider,'IBKR');assert.equal(r.coverage.received,1);assert.equal(r.through,open+4*3600);
  assert.equal(r.bars.at(-1).volume,8*24);assert.equal(r.bars.at(-1).indicators.vwap,100);
  const gap=await snapshot(values.filter(r=>r[0]!==open+halfHour),'30m',time);
  assert.equal((await marketAt(time,()=>gap).service.setupHistory('NASDAQ:NVDA','4h',date)).provider,'Yahoo Finance');
});

test('TWS snapshot requests coalesce, cap concurrent work, ignore unrelated replies and clear on reconnect',async()=>{
  let now=at;
  const pool=createIbkrSetupRequests(()=>now),sent=[],send=command=>sent.push(command);
  const first=pool.read('NASDAQ:NVDA','2m',send),second=pool.read('NASDAQ:NVDA','2m',send);
  const aapl=pool.read('NASDAQ:AAPL','5m',send),spy=pool.read('SPY','15m',send);
  assert.equal(pool.read('QQQ','30m',send),null);assert.equal(sent.length,3);assert.equal(first,second);
  const reply={...sent[0],symbol:sent[0].key,rows:[raw(open),raw(open+step)]};
  pool.ingest({...reply,symbol:'SPY'});pool.ingest({...reply,frame:'30m'});pool.ingest(reply);
  const data=await first;
  assert.deepEqual(data.rows.map(r=>r.complete),[true,false]);
  assert.equal(data,pool.read(sent[0].key,'2m',send));
  pool.reset();assert.deepEqual(await Promise.all([aapl,spy]),[null,null]);
  pool.ingest(reply);const fresh=pool.read(sent[0].key,'2m',send);assert.equal(sent.length,4);
  pool.ingest({...reply,token:sent[3].token,rows:[]});assert.equal(await fresh,null);
  now+=30_000;assert.equal(pool.read(sent[0].key,'2m',send),null);assert.equal(sent.length,4);
  pool.reset();
});
