import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateRetest,topRetest} from '../src/data/retests.mjs';
import {stockEntry,chartableEntry} from '../src/data/instruments.mjs';
import {createMarketService,marketDataMiddleware} from '../server/market-data.mjs';
import {initialWorkspace,validateWorkspace} from '../server/workspace.mjs';
import {NOW,yahooPayload} from './fixtures/market.mjs';
const date='2026-10-23',start=Date.parse(date+'T13:30Z')/1000;
const zone={type:'S',low:100,high:101},instrument={symbol:'TEST',futures:false,timeframe:'4 h',zones:[zone]};
const bar=(i,close,low=close-.2,high=close+.2,extra={})=>({timestamp:start+i*120,end:start+(i+1)*120,sessionDate:date,open:close-.1,close,low,high,closed:true,indicators:{ema9:101.1,ema21:100.9,vwap:100.8,pdh:103,sma200:97},...extra});
const data=bars=>({status:'ok',timeframe:'2m',quote:{price:bars.at(-1).close,sessionDate:date},through:bars.at(-1).end,bars,dailyStatus:'ok'});
const bull=()=>[bar(0,100.5),bar(1,101.4,101.2,101.5),bar(2,101.3,100.8,101.4)];
test('Bullish break needs a separate completed retest with EMA and VWAP alignment',()=>{
 const result=evaluateRetest(instrument,date,data(bull()));assert.equal(result.stage,'confirmed');assert.equal(result.direction,'bullish');assert.equal(result.breakAt,bull()[1].end);assert.equal(result.confirmedAt,bull()[2].end);assert.ok(result.checks.every(c=>c.passed));
 assert.equal(evaluateRetest(instrument,date,data(bull().slice(0,2))).stage,'waiting-retest');
 assert.equal(evaluateRetest(instrument,date,data([bar(0,100.5),bar(1,101.4,100.5,101.5)])).stage,'waiting-retest');
});
test('An event-scoped retest requires a break candle that opens at or after the release',()=>{
 const initial=bull(),source=data(initial),release=initial[1].timestamp;
 assert.equal(evaluateRetest(instrument,date,source,NOW,{breakFrom:release}).stage,'confirmed');
 assert.equal(evaluateRetest(instrument,date,source,NOW,{breakFrom:release+1}).stage,'waiting-break');
 const newBreak=[...initial,bar(3,99.9),bar(4,101.4),bar(5,101.3,100.8,101.4)];
 const result=evaluateRetest(instrument,date,data(newBreak),NOW,{breakFrom:release+1});
 assert.equal(result.stage,'confirmed');
 assert.equal(result.breakAt,newBreak[4].end);
});
test('Bearish break and retest mirror the bullish rules',()=>{
 const bearish={...instrument,zones:[{type:'D',low:99,high:100}]};
 const b=[bar(0,99.5),bar(1,98.8,98.5,99),bar(2,98.9,98.6,99.3)].map(b=>({...b,indicators:{ema9:99,ema21:99.4,vwap:99.3}}));
 const result=evaluateRetest(bearish,date,data(b));assert.equal(result.stage,'confirmed');assert.equal(result.direction,'bearish');assert.equal(result.invalidation,100);
});
test('Wicks, boundary equality and open candles never confirm a break or retest',()=>{
 assert.equal(evaluateRetest(instrument,date,data([bar(0,101,100,102)])).stage,'waiting-break');
 const developing=bull();developing[2].closed=false;assert.equal(evaluateRetest(instrument,date,data(developing)).stage,'waiting-retest');
 const equality=bull();equality[2].close=101;assert.notEqual(evaluateRetest(instrument,date,data(equality)).stage,'confirmed');
});
test('Indicator alignment is required at confirmation and now; missing readings never count as aligned',()=>{
 for(const key of ['ema9','ema21','vwap']){const b=bull();b[2].indicators[key]=null;assert.equal(evaluateRetest(instrument,date,data(b)).stage,'indicators-unavailable');}
 const conflict=bull();conflict[2].indicators.vwap=102;const result=evaluateRetest(instrument,date,data(conflict));assert.equal(result.stage,'indicator-conflict');assert.equal(topRetest([result]),null);
 const later=bull();later[2].indicators.ema9=99;later.push(bar(3,101.35,101.2,101.4));assert.equal(evaluateRetest(instrument,date,data(later)).stage,'indicator-conflict');
});
test('Failed, extended, expired, stale and wrong-session setups do not produce a Top pick',()=>{
 const source=data(bull());source.quote.price=99;assert.equal(evaluateRetest(instrument,date,source).stage,'invalidated');
 source.quote.price=105;assert.equal(evaluateRetest(instrument,date,source).stage,'extended');
 const expired=bull();for(let i=3;i<=5;i++)expired.push(bar(i,101.5,101.3,101.7));assert.equal(evaluateRetest(instrument,date,data(expired)).stage,'expired');
 assert.equal(evaluateRetest(instrument,'2026-10-26',data(bull()),NOW).stage,'dated');assert.equal(evaluateRetest(instrument,date,{...data(bull()),status:'stale'}).stage,'stale');
 const waiting=[bar(0,100.5),bar(1,101.4)];for(let i=2;i<15;i++)waiting.push(bar(i,101.5,101.3,101.7));assert.equal(evaluateRetest(instrument,date,data(waiting)).stage,'expired');
 assert.equal(topRetest([{stage:'expired'},{stage:'extended'},{stage:'stale'},{stage:'invalidated'}]),null);
});
test('Repeated direction changes can form a new setup; original levels and source timeframe stay unchanged',()=>{
 const original=structuredClone(instrument),b=bull();b.push(bar(3,99.7,99.4,100),bar(4,99.8,99.5,100.3));for(const item of b.slice(3))item.indicators={ema9:100,ema21:100.5,vwap:100.4};
 const result=evaluateRetest(instrument,date,data(b));assert.equal(result.stage,'confirmed');assert.equal(result.direction,'bearish');assert.deepEqual(instrument,original);assert.equal(result.timeframe,'2m');
});
test('Ranking favors confirmed retests, then recent events and proximity; Top excludes funds/futures/unsupported venues',()=>{
 const a={stage:'confirmed',confirmedAt:20,distance:.4,entry:{symbol:'A'}},b={stage:'confirmed',confirmedAt:30,distance:.5,entry:{symbol:'B'}};
 assert.equal(topRetest([a,b,{stage:'waiting-retest',breakAt:40}]),b);
 assert.equal(stockEntry({id:'NASDAQ:NVDA',group:'STOCKS'}),true);assert.equal(stockEntry({id:'NYSE:TSM',group:'DEPOSITARY RECEIPT'}),true);
 for(const entry of [{id:'NASDAQ:QQQ',group:'FUND'},{id:'CME_MINI:NQ1!',group:'FUTURES'},{id:'LSE:ABC',group:'STOCKS'}])assert.equal(stockEntry(entry),false);
 assert.equal(chartableEntry({id:'NASDAQ:QQQ',group:'FUND'}),true);
});
test('Verified U.S. listings support charts, roles and setup history; invalid venues are rejected before fetch',async()=>{
 const requested=[],service=createMarketService({now:()=>NOW,fetcher:async url=>{requested.push(url);const symbol=decodeURIComponent(new URL(url).pathname.split('/').at(-1));return Response.json(yahooPayload(symbol,{step:new URL(url).searchParams.get('interval')==='2m'?2:60}));}});
 const chart=await service.chart('NASDAQ:NVDA','4h');assert.equal(chart.status,'ok');assert.equal(chart.symbol,'NASDAQ:NVDA');
 const setup=await service.setupHistory('NASDAQ:NVDA','2m',date);assert.equal(setup.status,'ok');assert.equal(setup.bars.length,195);assert.ok(setup.bars.every(b=>b.closed&&b.end<=setup.through));assert.ok(setup.bars.at(-1).indicators.ema21);assert.ok(setup.bars.at(-1).indicators.vwap);
 const role=await service.levelHistory('NASDAQ:NVDA','4h',date);assert.equal(role.status,'ok');
 const count=requested.length,middleware=marketDataMiddleware(service);
 for(const query of ['symbol=NQ&interval=2m&from='+date,'symbol=LSE:NVDA&interval=2m&from='+date,'symbol=NASDAQ:NVDA&interval=M&from='+date]){const res={setHeader(){},end(){}};await middleware({url:'/api/market/setup?'+query,method:'GET'},res,()=>{});assert.equal(res.statusCode,400);}assert.equal(requested.length,count);
});
test('Developing/cached setup bars never become closed through elapsed time; missing session bars pause confirmation',async()=>{
 const payload=yahooPayload('NVDA',{step:2});let time=(start+5*60)*1000,offline=false;payload.chart.result[0].meta.regularMarketTime=time/1000;
 const service=createMarketService({now:()=>time,fetcher:async()=>{if(offline)throw Error();return Response.json(payload);}});
 const first=await service.setupHistory('NASDAQ:NVDA','2m',date);assert.equal(first.bars.length,2);time+=10*60000;offline=true;const cached=await service.setupHistory('NASDAQ:NVDA','2m',date);assert.equal(cached.status,'stale');assert.deepEqual(cached.bars,first.bars);
 payload.chart.result[0].indicators.quote[0].open[1]=null;const missing=await createMarketService({now:()=>NOW,fetcher:async()=>Response.json(payload)}).setupHistory('NASDAQ:NVDA','2m',date);assert.equal(missing.status,'insufficient');assert.deepEqual(missing.bars,[]);
});
test('Custom selection, focus and strategy interval persist without changing existing primary preferences',()=>{
 const input=initialWorkspace();input.preferences={symbol:'SPY',timeframe:'4h',focus:'custom',customSymbol:'NASDAQ:NVDA',setupInterval:'2m'};
 assert.deepEqual(validateWorkspace(input).preferences,input.preferences);
 for(const bad of [{focus:'bogus'},{customSymbol:'LSE:NVDA'},{setupInterval:'1s'}])assert.throws(()=>validateWorkspace({...input,preferences:{...input.preferences,...bad}}));
 const plan={id:'test',symbol:'NVDA',marketKey:'NASDAQ:NVDA',scenario:'continuation',scenarioTitle:'Bullish break & retest',strategy:'Long call',expiration:'2026-10-30',sessionDate:date,priceMode:'yahoo',marketQuote:{price:211,observedAt:'2026-10-23T20:00Z',provider:'Yahoo Finance'},budget:'',thesis:'Conditional',notes:''};
 assert.equal(validateWorkspace({...input,plans:[plan]}).plans[0].marketKey,'NASDAQ:NVDA');assert.throws(()=>validateWorkspace({...input,plans:[{...plan,marketKey:'NASDAQ:TSLA'}]}));
});
test('Missing final session bars cannot leave an old confirmation eligible under a fresh closing quote',async()=>{
 const payload=yahooPayload('NVDA',{step:2}),r=payload.chart.result[0];r.timestamp=r.timestamp.slice(0,-5);
 const service=createMarketService({now:()=>NOW,fetcher:async()=>Response.json(payload)});
 const result=await service.setupHistory('NASDAQ:NVDA','2m',date);assert.equal(result.status,'insufficient');assert.deepEqual(result.bars,[]);
});


function setupFeed(step,{open=start,minutes=390,observed=open+minutes*60}={}){
 const feed=yahooPayload('QQQ',{step,start:open,minutes}),r=feed.chart.result[0];
 Object.assign(r.meta,{dataGranularity:step===60?'1h':step+'m',exchangeName:'NGM',regularMarketTime:observed});
 return feed;
}
function setupService(primary,minute,{now=(primary.chart.result[0].meta.regularMarketTime+10)*1000}={}){
 const requests=[];
 const service=createMarketService({now:()=>now,fetcher:async url=>{
  const interval=new URL(url).searchParams.get('interval');requests.push(interval);
  if(interval==='1m'&&!minute)throw Error('Minute history unavailable');
  return Response.json(interval==='1m'?minute:primary);
 }});
 return {service,requests};
}

test('Live quote inside a developing candle never creates a gap or changes closed-candle indicators',async()=>{
 const observed=start+53*120+119;
 const feed=setupFeed(2,{observed}),r=feed.chart.result[0];
 const baseline=await setupService(feed).service.setupHistory('QQQ','2m',date);
 r.timestamp.push(observed);
 for(const [key,values] of Object.entries(r.indicators.quote[0]))values.push(key==='volume'?0:r.meta.regularMarketPrice);
 const {service,requests}=setupService(feed);
 const result=await service.setupHistory('QQQ','2m',date);
 assert.equal(result.status,'ok');assert.equal(result.coverage.expected,53);
 assert.equal(result.coverage.received,53);assert.equal(result.coverage.firstMissing,null);
 assert.equal(result.through,start+53*120);assert.deepEqual(result.bars,baseline.bars);
 assert.equal(result.quote.observedAt,new Date(observed*1000).toISOString());
 assert.ok(!requests.includes('1m'));
 const chart=await service.chart('QQQ','2m',{withEvidence:true});
 assert.equal(chart.coverage.hasGaps,false);
 assert.equal(chart.candles.at(-1).timestamp,start+53*120);
 // Even the absence of the still-developing candle does not invalidate closed history.
 r.indicators.quote[0].open[53]=null;
 assert.deepEqual((await setupService(feed).service.setupHistory('QQQ','2m',date)).bars,baseline.bars);
});
test('A first candle still forming has its own waiting state, including the instant before its close',async()=>{
 const primary=setupFeed(2,{observed:start+119});
 const {service,requests}=setupService(primary);
 const result=await service.setupHistory('QQQ','2m',date);
 assert.equal(result.status,'ok');assert.deepEqual(result.bars,[]);assert.equal(result.through,null);
 assert.equal(result.coverage.expected,0);assert.equal(result.coverage.firstClose,start+120);
 assert.equal(evaluateRetest(instrument,date,result).stage,'awaiting-candle');
 assert.deepEqual(requests,['2m']);
});
test('Missing opening, interior and last closed slots are rebuilt only from every real minute',async()=>{
 const observed=start+24*120+20,primary=setupFeed(2,{observed}),minute=setupFeed(1,{observed});
 const q=minute.chart.result[0].indicators.quote[0],gaps=[0,5,23];
 for(const index of gaps)primary.chart.result[0].indicators.quote[0].open[index]=null;
 const {service,requests}=setupService(primary,minute);
 const result=await service.setupHistory('QQQ','2m',date);
 assert.equal(result.status,'ok');assert.equal(result.coverage.recovered,3);
 assert.equal(result.coverage.received,24);assert.equal(result.bars.length,24);
 for(const i of gaps){
  const bar=result.bars[i],first=i*2,last=first+1;
  assert.deepEqual([bar.open,bar.high,bar.low,bar.close,bar.volume],
    [q.open[first],Math.max(q.high[first],q.high[last]),Math.min(q.low[first],q.low[last]),q.close[last],q.volume[first]+q.volume[last]]);
 }
 assert.ok(result.bars.at(-1).indicators.ema21);assert.ok(result.bars.at(-1).indicators.vwap);
 await service.setupHistory('QQQ','2m',date);assert.equal(requests.filter(i=>i==='1m').length,1);
 q.open[11]=null;
 const incomplete=await setupService(primary,minute).service.setupHistory('QQQ','2m',date);
 assert.equal(incomplete.status,'insufficient');assert.deepEqual(incomplete.bars,[]);assert.equal(incomplete.through,null);
 assert.deepEqual(incomplete.coverage,{expected:24,received:23,firstMissing:start+5*120,recovered:2,firstClose:start+120});
 assert.equal(topRetest([evaluateRetest(instrument,date,incomplete)]),null);
});
test('Minute recovery rejects the wrong listing, granularity, source session or unfinished last minute',async()=>{
 const observed=start+600,primary=setupFeed(2,{observed});
 primary.chart.result[0].indicators.quote[0].open[4]=null;
 for(const meta of [{symbol:'SPY'},{exchangeName:'LSE'},{dataGranularity:'5m'},{regularMarketTime:start-86400},{regularMarketTime:observed-1}]){
  const minute=setupFeed(1,{observed});Object.assign(minute.chart.result[0].meta,meta);
  const result=await setupService(primary,minute).service.setupHistory('QQQ','2m',date);
  assert.equal(result.status,'insufficient');assert.equal(result.coverage.firstMissing,start+480);assert.deepEqual(result.bars,[]);
 }
});
test('An empty native candle series can recover the session but still needs enough EMA warm-up',async()=>{
 const observed=start+600,primary=setupFeed(2,{observed}),minute=setupFeed(1,{observed});
 primary.chart.result[0].timestamp=[];
 const result=await setupService(primary,minute).service.setupHistory('QQQ','2m',date);
 assert.equal(result.status,'ok');assert.equal(result.coverage.recovered,5);
 assert.equal(result.bars.length,5);assert.equal(result.bars.at(-1).indicators.ema21,null);
});
test('Hourly backfill preserves the shortened 4h closing bar and its hourly VWAP on an early close',async()=>{
 const shortDay='2026-11-27',open=Date.parse(shortDay+'T14:30Z')/1000,session={open,minutes:210};
 const primary=setupFeed(60,session),minute=setupFeed(1,session);
 primary.chart.result[0].indicators.quote[0].open[3]=null;
 const service=setupService(primary,minute).service;
 const hours=await service.setupHistory('QQQ','1h',shortDay),four=await service.setupHistory('QQQ','4h',shortDay);
 assert.equal(four.status,'ok');assert.equal(four.coverage.expected,1);assert.equal(four.coverage.recovered,1);
 assert.equal(four.bars.length,1);assert.equal(four.bars[0].end,open+210*60);
 assert.equal(four.bars[0].volume,hours.bars.reduce((vol,b)=>vol+b.volume,0));
 assert.equal(four.bars[0].indicators.vwap,hours.bars.at(-1).indicators.vwap);
});

test('Personal confirmation, retest freshness, distance and optional indicator requirements stay independent',async()=>{
 const {defaultRules,checkedRules,versionAt}=await import('../src/data/scan-rules.mjs');
 const run=(bars,options)=>evaluateRetest(instrument,date,data(bars),NOW,{rules:checkedRules({...defaultRules,...options})});
 const more=[...bull(),bar(3,101.3,101.2,101.5)];
 assert.equal(run(bull(),{confirm:2}).stage,'retesting');
 assert.equal(run(more,{confirm:2}).stage,'confirmed');
 assert.equal(run(more,{fresh:1}).stage,'expired');
 assert.equal(run(bull(),{widths:.25}).stage,'extended');
 const conflict=bull().map(b=>({...b,indicators:{}}));
 assert.equal(run(conflict,{}).stage,'indicators-unavailable');
 assert.equal(run(conflict,{ema:false,vwap:false}).stage,'confirmed');
 for(const invalid of [{widths:Infinity},{confirm:2,window:1},{ema:0},{fresh:.5}])assert.throws(()=>checkedRules({...defaultRules,...invalid}));
 const versions=[{id:1,at:'2026-10-27T12:00:00Z'},{id:2,at:'2026-10-28T12:00:00Z'}];
 assert.equal(versionAt(versions,'2026-10-26T12:00:00Z'),undefined);
 assert.equal(versionAt(versions,'2026-10-28T11:59:59Z').id,1);
});
