import test from 'node:test';
import assert from 'node:assert/strict';
import {createMarketService,parseCandles,resolveSymbol,marketDataMiddleware} from '../server/market-data.mjs';
import {tradeAxisRange,tradeDates,tradeListings,tradeUsesExtendedHours,validTradeHistory,executionMarkers,fillSide,replayFillPoint,tradeReplayRanges,tradeViewport} from '../src/data/journal-chart.mjs';
import {fixture} from './fixtures/journal.mjs';
import {yahooPayload} from './fixtures/market.mjs';
const start=Date.parse('2026-10-26T13:30:00Z')/1000,now=Date.parse('2026-10-27T17:00:00Z');
const payload=(frame=2)=>yahooPayload('AMD',{start,step:frame,price:520});
const candles=()=>parseCandles(payload(),resolveSymbol('NASDAQ:AMD'),'2m',now,{full:true});
test('Trade date requests use the exchange date, bounded stock frames and exact available listings',()=>{
  assert.deepEqual(tradeDates(fixture({entryAt:'2026-10-27T00:05:00+01:00',exitAt:'2026-10-27T00:06:00+01:00'})),{from:'2026-10-26',to:'2026-10-26'});
  assert.equal(tradeListings('AMD',[])[0].id,'NASDAQ:AMD');assert.deepEqual(tradeListings('UNKNOWN',[]),[]);
  const listings=[{symbol:'AMD',id:'NYSE:AMD',group:'STOCKS'},{symbol:'AMD',id:'NASDAQ:AMD',group:'STOCKS'}];assert.deepEqual(tradeListings('AMD',listings),listings);
  assert.equal(validTradeHistory('NASDAQ:AMD','2m','2026-10-26','2026-10-26'),true);
  for(const args of [['NQ','2m','2026-10-26','2026-10-26'],['NASDAQ:AMD','4h','2026-10-26','2026-10-26'],['NASDAQ:AMD','2m','2026-02-30','2026-03-01'],['NASDAQ:AMD','2m','2026-01-01','2026-10-26']])assert.equal(validTradeHistory(...args),false);
});
test('Markers retain exact execution seconds, stay distinct in one candle and never invent underlying fills',()=>{
  const trade=fixture({exitAt:'2026-10-26T16:19:59+01:00'}),rows=candles(),markers=executionMarkers(trade,rows,now/1000);
  assert.equal(markers.length,2);assert.ok(markers.every(m=>m.available));assert.equal(markers[1].time-markers[0].time,5);assert.equal(markers[0].bar,markers[1].bar);assert.equal(markers[0].price,undefined);
  assert.equal(executionMarkers(trade,rows.filter(c=>c!==markers[0].bar),now/1000)[0].available,false);
  assert.equal(executionMarkers(trade,rows,markers[0].time-1)[0].available,false);
  assert.equal(executionMarkers(fixture({exitAt:null,exitPrice:null}),rows,now/1000).length,1);
  const boundary=fixture({exitAt:'2026-10-26T21:00:00+01:00'});assert.equal(executionMarkers(boundary,rows,now/1000)[1].available,true);
  const viewport=tradeViewport(trade,rows,'2m');assert.ok(viewport[0]<Date.parse(trade.entryAt)&&viewport[1]>Date.parse(trade.exitAt));
});
test('Replay opens with 42 candle intervals of context, shifting the view at session edges',()=>{
  const rows=candles(),minute=60000,open=rows[0].timestamp*1000,close=rows.at(-1).end*1000;
  const at=ms=>new Date(ms).toISOString();
  const morning=fixture({entryAt:at(open+26*minute+45000),exitAt:at(open+46*minute+31000)});
  const {viewport,playback}=tradeReplayRanges(morning,rows,'2m');
  assert.deepEqual(viewport,[open,open+84*minute]);
  assert.deepEqual(playback,[Date.parse(morning.entryAt)-12*minute,Date.parse(morning.exitAt)+12*minute]);
  const late=fixture({entryAt:at(close-3*minute),exitAt:null,exitPrice:null});
  assert.deepEqual(tradeViewport(late,rows,'2m'),[close-84*minute,close]);
  const shortHistory=rows.slice(0,25);
  assert.deepEqual(tradeViewport(morning,shortHistory,'2m'),[open,shortHistory.at(-1).end*1000]);
  const longTrade=fixture({entryAt:at(open+60*minute),exitAt:at(close-60*minute)});
  const long=tradeReplayRanges(longTrade,rows,'2m');
  assert.deepEqual(long.viewport,[Date.parse(longTrade.entryAt)-12*minute,Date.parse(longTrade.exitAt)+12*minute]);
});
test('Fill arrows anchor to the traded candle, respect buy/sell direction and keep premium and stock scales separate',()=>{
  const bar={timestamp:start,end:start+120,ohlc:[415,417,414,419]};
  for(const position of ['long','short']){
    const trade=fixture({position,entryAt:new Date((start+7)*1000).toISOString(),exitAt:new Date((start+116)*1000).toISOString()});
    const [entry,exit]=executionMarkers(trade,[bar],now/1000);
    assert.deepEqual([entry,exit].map(m=>fillSide(position,m.kind)),position==='long'?['buy','sell']:['sell','buy']);
    assert.deepEqual(replayFillPoint(trade,entry,false),[start*1000,position==='long'?414:419]);
    assert.deepEqual(replayFillPoint(trade,exit,false),[start*1000,position==='long'?419:414]);
    assert.deepEqual(replayFillPoint(trade,entry,true),[start*1000,trade.entryPrice]);
    assert.deepEqual(replayFillPoint(trade,exit,true),[start*1000,trade.exitPrice]);
    assert.deepEqual(replayFillPoint(trade,entry,false,true),[(start+7)*1000,trade.entryPrice]);
    assert.deepEqual(replayFillPoint(trade,exit,false,true),[(start+116)*1000,trade.exitPrice]);
    const [missing]=executionMarkers(trade,[],now/1000);
    assert.deepEqual(replayFillPoint(trade,missing,false),[(start+7)*1000,null]);
    assert.deepEqual(replayFillPoint(trade,missing,true),[(start+7)*1000,trade.entryPrice]);
  }
});
test('Faraway fills remain reachable on the timeline while the replay fits actual candle history',()=>{
  const rows=candles(),first=rows[0].timestamp*1000,last=rows.at(-1).end*1000;
  for(const [entry,exit] of [[first-3600000,first-3300000],[last+3300000,last+3600000]]){
    const trade=fixture({entryAt:new Date(entry).toISOString(),exitAt:new Date(exit).toISOString()});
    const markers=executionMarkers(trade,rows,now/1000);
    assert.deepEqual(markers.map(marker=>[marker.time,marker.available,marker.bar]),[[entry/1000,false,null],[exit/1000,false,null]]);
    const [min,max]=tradeAxisRange(trade,rows,'2m'),[from,to]=tradeViewport(trade,rows,'2m');
    assert.ok(min<=entry&&exit<=max);
    assert.deepEqual([from,to],[first,last]);
  }
  const mixed=fixture({entryAt:new Date(first-6*3600000).toISOString(),exitAt:new Date(first+300000).toISOString()});
  const [from,to]=tradeViewport(mixed,rows,'2m');
  assert.ok(from>=first-12*60000&&from<=first&&to>Date.parse(mixed.exitAt));
  const near=fixture({entryAt:new Date(first-60000).toISOString(),exitAt:null,exitPrice:null});
  assert.ok(tradeViewport(near,rows,'2m')[0]<=Date.parse(near.entryAt));
});
test('A fill in a long gap fits the nearest recorded session and keeps its exact timestamp',()=>{
  const rows=candles(),day=86400;
  const later=rows.map(c=>({...c,sessionDate:'2026-10-28',timestamp:c.timestamp+2*day,end:c.end+2*day}));
  const at=(later[0].timestamp-7200)*1000;
  const trade=fixture({entryAt:new Date(at).toISOString(),expiration:'2026-10-28',exitAt:null,exitPrice:null});
  assert.deepEqual(tradeViewport(trade,[...rows,...later],'2m'),[later[0].timestamp*1000,later.at(-1).end*1000]);
  assert.deepEqual(executionMarkers(trade,[...rows,...later],at/1000),[{kind:'entry',time:at/1000,available:false,bar:null}]);
});
test('Historical service requests the actual session, preserves full bars and reuses cache without current-quote staleness',async()=>{
  const urls=[],service=createMarketService({now:()=>now,fetcher:async url=>{urls.push(new URL(url));return Response.json(payload());}});
  const result=await service.tradeHistory('NASDAQ:AMD','2m','2026-10-26','2026-10-26');
  assert.equal(result.status,'ok');assert.equal(result.candles.length,195);assert.equal(result.candles[0].timestamp,start);assert.equal(result.candles.at(-1).end,start+23400);assert.ok(result.indicators.series.ema9.at(-1));assert.ok(result.indicators.series.vwap.at(-1));
  await service.tradeHistory('NASDAQ:AMD','2m','2026-10-26','2026-10-26');assert.equal(urls.length,2);
  assert.equal(urls[0].searchParams.get('range'),null);assert.equal(urls[0].searchParams.get('includePrePost'),'false');assert.equal(+urls[0].searchParams.get('period1'),Date.parse('2026-10-26T04:00Z')/1000);assert.equal(+urls[0].searchParams.get('period2'),Date.parse('2026-10-27T04:00Z')/1000);
  assert.equal((await service.tradeHistory('NASDAQ:AMD','2m','2026-10-28','2026-10-28')).status,'unavailable');assert.equal(urls.length,2);
});
test('Trade replay includes source-backed extended-hours candles when requested',async()=>{
  const calls=[],trade=fixture({entryAt:'2026-10-26T13:18:40Z',exitAt:'2026-10-26T15:35:30Z'});
  assert.equal(tradeUsesExtendedHours(trade),true);
  assert.equal(tradeUsesExtendedHours(fixture()),false);
  const raw=payload(),row=raw.chart.result[0],quote=row.indicators.quote[0],pre={start:start-19800,end:start};
  row.meta.tradingPeriods={regular:row.meta.tradingPeriods,pre:[[pre]]};
  row.timestamp.unshift(start-720,start-600);
  for(const [field,values] of Object.entries(quote))values.unshift(...(field==='volume'?[100,105]:[520,520]));
  const service=createMarketService({now:()=>now,fetcher:async url=>{calls.push(new URL(url));return Response.json(raw);}});
  const regular=await service.tradeHistory('NASDAQ:AMD','2m','2026-10-26','2026-10-26');
  assert.equal(executionMarkers(trade,regular.candles,regular.observedThrough)[0].available,false);
  const extended=await service.tradeHistory('NASDAQ:AMD','2m','2026-10-26','2026-10-26',true);
  assert.equal(calls.at(-1).searchParams.get('includePrePost'),'true');
  const events=executionMarkers(trade,extended.candles,extended.observedThrough);
  assert.deepEqual(events.map(marker=>marker.bar?.sessionType),['pre','regular']);
  assert.equal(events[0].time,Date.parse(trade.entryAt)/1000);
  const gap=fixture({entryAt:'2026-10-26T13:11:30Z',exitAt:trade.exitAt});
  assert.equal(executionMarkers(gap,extended.candles,extended.observedThrough)[0].available,false);
});
test('Wrong symbol or range, unavailable history and provider backoff never substitute another chart',async()=>{
  let time=now,fail=false,calls=0;
  const service=createMarketService({now:()=>time,fetcher:async()=>{calls++;return fail?new Response('',{status:429}):Response.json(payload());}});
  const good=await service.tradeHistory('NASDAQ:AMD','2m','2026-10-26','2026-10-26');time+=3600001;fail=true;
  const cached=await service.tradeHistory('NASDAQ:AMD','2m','2026-10-26','2026-10-26');assert.equal(cached.status,'stale');assert.equal(cached.fetchedAt,good.fetchedAt);
  const missing=await service.tradeHistory('NASDAQ:AMD','2m','2026-10-23','2026-10-23');assert.equal(missing.status,'unavailable');assert.equal(missing.candles,undefined);assert.equal(calls,3);
  const wrong=createMarketService({now:()=>now,fetcher:async()=>Response.json(yahooPayload('SPY',{start,step:2}))});assert.equal((await wrong.tradeHistory('NASDAQ:AMD','2m','2026-10-26','2026-10-26')).status,'unavailable');
  const outOfRange=createMarketService({now:()=>now,fetcher:async()=>Response.json(payload())});assert.equal((await outOfRange.tradeHistory('NASDAQ:AMD','2m','2026-10-23','2026-10-23')).status,'unavailable');
});
test('Unavailable daily context does not hide execution candles, EMAs or session VWAP',async()=>{
  const service=createMarketService({now:()=>now,fetcher:async url=>new URL(url).searchParams.get('interval')==='1d'?new Response('',{status:503}):Response.json(payload())});
  const result=await service.tradeHistory('NASDAQ:AMD','2m','2026-10-26','2026-10-26');
  assert.equal(result.status,'ok');assert.equal(result.candles.length,195);
  assert.ok(result.indicators.series.ema21.at(-1));assert.ok(result.indicators.series.vwap.at(-1));
  assert.ok(result.indicators.series.sma200.every(value=>value===null));
});
test('History route rejects unsupported identifiers and malformed dates before requesting a provider',async()=>{
  let called=false;const middleware=marketDataMiddleware({tradeHistory:async()=>{called=true;return {status:'ok'};}});
  const res={setHeader(){},end(body){this.body=JSON.parse(body);}};
  await middleware({method:'GET',url:'/api/market/trade-history?symbol=NQ&interval=2m&from=2026-10-26&to=2026-10-26'},res,()=>{});assert.equal(res.statusCode,400);assert.equal(called,false);
  await middleware({method:'GET',url:'/api/market/trade-history?symbol=NASDAQ:AMD&interval=2m&from=2026-10-26&to=2026-10-26'},res,()=>{});assert.equal(res.statusCode,200);assert.equal(called,true);
});

test('Older CFD trades use verified hourly stock candles and reject a different underlying',async()=>{
  const urls=[],service=createMarketService({
    now:()=>Date.parse('2026-12-31T00:00:00Z'),
    fetcher:async url=>{
      const interval=new URL(url).searchParams.get('interval');
      urls.push(interval);
      const raw=payload(interval==='1d'?390:60);
      Object.assign(raw.chart.result[0].meta,{instrumentType:'EQUITY',exchangeName:'NMS',exchangeTimezoneName:'America/New_York',
        shortName:'Advanced Micro Devices, Inc.',dataGranularity:interval==='1d'?'1d':'1h'});
      return Response.json(raw);
    },
  });
  const trade={symbol:'AMD',name:'Advanced Micro Devices',currency:'USD',
    entryAt:'2026-10-26T13:39:32Z',exitAt:'2026-10-26T13:41:37Z',extended:false};
  const history=await service.cfdStockHistory(trade);
  assert.deepEqual(urls,['1d','60m']);
  assert.equal(history.timeframe,'1h');
  const markers=executionMarkers(trade,history.candles,history.observedThrough);
  assert.ok(markers.every(marker=>marker.available));
  assert.equal(markers[0].bar,markers[1].bar);
  assert.ok(tradeAxisRange(trade,history.candles,'1h').every(Number.isFinite));
  assert.equal((await service.cfdStockHistory({...trade,name:'Unrelated instrument'})).status,'unavailable');
  assert.equal((await service.cfdStockHistory({...trade,currency:'EUR'})).status,'unavailable');
  assert.deepEqual(urls,['1d','60m']);
});
