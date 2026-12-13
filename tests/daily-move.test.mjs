import test from 'node:test';
import assert from 'node:assert/strict';
import {dailyMove,moveSession,sessionEstimate,assessSession,pairedInterest} from '../src/data/daily-move.mjs';
import {sampleChain,openAt} from './fixtures/chain.mjs';
import {createMarketService,withCurrentQuotes} from '../server/market-data.mjs';
import {NOW, yahooPayload} from './fixtures/market.mjs';

function reading(providerSymbol,price,extra={}) {
  return {status:'ok',quote:{providerSymbol,price,sessionType:'regular',
    sessionDate:'2026-12-11',observedAt:'2026-12-11T20:59:00Z',...extra}};
}
const VIX = reading('^VIX',16), SPY = reading('SPY',703.5,{previousClose:700});

test('VIX ÷ 16 scales SPY previous close independently of QQQ, VIX1D and quoted change',()=>{
  const move = dailyMove({VIX,SPY,QQQ:reading('QQQ',450),VIX1D:reading('^VIX1D',32)});
  assert.equal(move.percent,1);
  assert.deepEqual(move.range,{base:700,amount:7,low:693,high:707,position:'Inside range',change:0.5,ratio:0.5,excess:0});
  const refreshed = dailyMove({VIX:reading('VIX',23.25,{provider:'IBKR'}),SPY});
  assert.equal(refreshed.percent,1.453125);
  assert.equal(refreshed.range.amount,10.171875);
});

test('endpoints are inclusive and both directions show the amount beyond the estimate',()=>{
  for (const [price,position,excess] of [[693,'Inside range',0],[707,'Inside range',0],[692,'Below range',1],[709,'Above range',2]]) {
    const {range} = dailyMove({VIX,SPY:reading('SPY',price,{previousClose:700})});
    assert.equal(range.position,position);
    assert.equal(range.excess,excess);
  }
});

test('missing, old, misidentified or invalid VIX withholds the whole calculation',()=>{
  for (const result of [null,{status:'loading'}, {...VIX,status:'stale'}, {status:'unavailable'},
    reading('^VIX1D',12),reading('VIX',0),reading('VIX',Infinity),reading('VIX',18,{observedAt:'bad'})]) {
    const move = dailyMove({VIX:result,SPY});
    assert.match(move.issue,/VIX/);
    assert.equal(move.percent,undefined);
    assert.equal(move.range,undefined);
  }
});

test('the percentage alone survives missing, stale, mismatched or extended SPY quotes',()=>{
  for (const result of [null,{...SPY,status:'stale'},reading('SPY',700),reading('QQQ',705,{previousClose:700}),
    reading('SPY',700,{previousClose:0}),reading('SPY',700,{previousClose:710,sessionType:'post'}),
    reading('SPY',700,{previousClose:712,sessionType:'pre'}),
    reading('SPY',700,{previousClose:699,sessionDate:'2026-12-10',observedAt:'2026-12-10T21:00Z'})]) {
    const move = dailyMove({VIX,SPY:result});
    assert.equal(move.percent,1);
    assert.match(move.issue,/SPY/);
    assert.equal(move.range,undefined);
  }
  assert.equal(dailyMove({SPY,VIX:reading('VIX',18,{sessionType:'pre'})}).range,undefined);
});

test('QQQ and SPY compare independently using their corresponding index and previous close',()=>{
  const QQQ = reading('QQQ',610,{previousClose:600}), VXN = reading('^VXN',32);
  const quotes = {SPY,VIX,QQQ,VXN};
  const qqq = dailyMove(quotes,'QQQ');
  assert.equal(qqq.percent,2);
  assert.equal(qqq.range.low,588);
  assert.equal(qqq.range.high,612);
  assert.equal(qqq.range.position,'Inside range');
  assert.equal(dailyMove(quotes,'SPY').percent,1);
  assert.equal(dailyMove({QQQ,VXN},'QQQ').range.amount,12);
  for (const missing of [{status:'unavailable'},VIX,{...VXN,status:'stale'}]) {
    const replaced={...quotes,VXN:missing};
    assert.match(dailyMove(replaced,'QQQ').issue,/VXN/);
    assert.equal(dailyMove(replaced,'QQQ').percent,undefined);
    assert.equal(dailyMove(replaced,'SPY').percent,1);
  }
  assert.equal(dailyMove({...quotes,QQQ:SPY},'QQQ').range,undefined);
  assert.equal(dailyMove({...quotes,VIX:VXN},'SPY').range,undefined);
});

test('VXN uses the verified Yahoo index and the shared quote cache',async()=>{
  const urls=[];
  const service=createMarketService({now:()=>NOW,fetcher:async url=>{
    urls.push(url);
    return Response.json(yahooPayload('^VXN',{price:24}));
  }});
  const first=await service.quote('VXN');
  assert.equal(first.status,'ok');
  assert.equal(first.quote.kind,'index');
  assert.equal(first.quote.providerSymbol,'^VXN');
  assert.equal(first.quote.price,24);
  assert.deepEqual(await service.quote('VXN'),first);
  assert.equal(urls.length,1);
  assert.equal(decodeURIComponent(new URL(urls[0]).pathname),'/v8/finance/chart/^VXN');
  const wrong=createMarketService({now:()=>NOW,fetcher:async()=>Response.json(yahooPayload('^VIX'))});
  assert.equal((await wrong.quote('VXN')).status,'unavailable');
});


const sunday=moveSession(Date.parse('2026-12-13T16:00Z'));
const friday={
  SPY:reading('SPY',705.29,{observedAt:'2026-12-11T21:00Z',previousClose:703.50}),
  VIX:reading('^VIX',23.25,{observedAt:'2026-12-11T21:15:01Z'})
};
test('next session uses Friday closing prices, hides price marker and rejects unfinished references',()=>{
  assert.equal(sunday.target.day,'2026-12-14');
  const estimate=sessionEstimate(friday,'SPY',sunday);
  assert.equal(estimate.range.base,705.29);
  assert.equal(estimate.range.high.toFixed(2),'715.54');
  assert.equal(estimate.range.low.toFixed(2),'695.04');
  assert.equal(estimate.range.ratio,undefined);
  assert.equal(sessionEstimate({VIX,SPY},'SPY',sunday).range,undefined);
  assert.equal(sessionEstimate({...friday,SPY},'SPY',sunday).range,undefined);
  const post=reading('SPY',720,{sessionType:'post',observedAt:'2026-12-11T22:00Z',regularReference:friday.SPY.quote});
  assert.equal(sessionEstimate({...friday,SPY:post},'SPY',sunday).range.base,705.29);
  const assessment=assessSession({session:sunday});
  assert.equal(assessment.bias,'Pending');
  assert.equal(assessment.entry,'Market closed');
});

test('weekends, early closes, holidays, DST and unknown schedules',()=>{
  const at=time=>moveSession(Date.parse(time));
  assert.equal(at('2026-11-27T17:59Z').regular,true);
  assert.equal(at('2026-11-27T18:00Z').target.day,'2026-11-30');
  assert.equal(at('2026-12-24T18:10Z').target.day,'2026-12-28');
  assert.equal(at('2026-12-25T13:10Z').prior.day,'2026-12-24');
  assert.equal(at('2026-03-09T13:31Z').regular,true);
  assert.equal(at('2030-03-09T13:31Z'),null);
});

const session=moveSession(Date.parse('2026-12-14T14:34:10Z'));
const day=session.target.day, open=Date.parse(session.target.open)/1000;
function active(sign=1) {
  const observedAt=new Date(session.now).toISOString();
  const quote=(key,price,previousClose,kind='equity')=>reading(key,price,{sessionDate:day,observedAt,previousClose,kind});
  const quotes={SPY:quote('SPY',700+sign*.3,700),VIX:quote('^VIX',21,16,'index'),
    ES:quote('ES=F',7000+sign,7000,'future'),NQ:quote('NQZ6',26000+sign,26000,'future')};
  const zone=sign===1?{type:'S',low:699,high:700}:{type:'D',low:700,high:701};
  const instrument={symbol:'SPY',sourceDate:day,zones:[zone]};
  const bars=[0,1].map(i=>({timestamp:open+120*i,end:open+120*(i+1),sessionDate:day,closed:true,
    open:700,low:699.9,high:700.4,close:700+sign*.2,indicators:{ema9:700,ema21:700-sign,vwap:700-sign}}));
  const data={symbol:'SPY',status:'ok',timeframe:'2m',from:day,quote:quotes.SPY.quote,fetchedAt:observedAt,
    coverage:{received:2,expected:2},bars,through:open+240};
  return {symbol:'SPY',session,quotes,data,instrument,levelDate:day,roles:{status:'ok',instrument:{...instrument,zones:[{...zone,type:sign===1?'D':'S'}]}}};
}
test('premarket uses prior close, allows preliminary bias and never confirms a setup',()=>{
  const input=active();
  input.session=moveSession(Date.parse('2026-12-14T12:00Z'));
  for(const {quote} of Object.values(input.quotes))quote.observedAt='2026-12-14T11:59:59Z';
  input.quotes.VIX=friday.VIX;
  Object.assign(input.quotes.SPY.quote,{price:709,sessionType:'pre',previousClose:null,regularReference:friday.SPY.quote});
  const move=sessionEstimate(input.quotes,'SPY',input.session);
  assert.equal(move.range.base,705.29);
  assert.equal(move.range.position,'Inside range');
  assert.equal(assessSession(input).bias,'Bullish');
  assert.equal(assessSession(input).entry,'Awaiting open');
  delete input.quotes.SPY.quote.regularReference;
  assert.equal(assessSession(input).bias,'Pending');
  assert.equal(sessionEstimate(input.quotes,'SPY',input.session).range,undefined);
});

test('both directions require price, futures and indicator agreement independently of retest confirmation',()=>{
  for(const sign of [1,-1]){
    const input=active(sign),expected=sign===1?'Bullish':'Bearish';
    assert.equal(assessSession(input).bias,expected);
    assert.equal(assessSession(input).entry,expected+' retest confirmed');
    input.quotes.NQ.quote.price-=2*sign;
    assert.equal(assessSession(input).bias,'Mixed');
    assert.equal(assessSession(input).entry,expected+' retest confirmed');
    input.quotes.NQ.status='stale';
    assert.equal(assessSession(input).bias,'Pending');
  }
  const x=active();
  x.data.bars[1].low=700.1;
  assert.equal(assessSession(x).entry,'Waiting for retest');
  x.data.bars[1].indicators.vwap=704;
  assert.equal(assessSession(x).bias,'Mixed');
  x.data.bars[1].indicators.vwap=null;
  assert.equal(assessSession(x).bias,'Pending');
});

test('expired, incomplete, future and mismatched setup evidence cannot confirm',()=>{
  for(const change of [x=>x.data.bars.pop(),x=>x.data.bars[1].closed=false,x=>x.data.through-=120,
    x=>x.data.symbol='QQQ',x=>x.data.coverage.received=1,x=>x.data.status='stale',
    x=>x.data.fetchedAt='2026-12-14T15:10Z',x=>x.session=moveSession(session.now+120000)]){
    const input=active();change(input);
    const result=assessSession(input);
    assert.equal(result.bias,'Pending');assert.doesNotMatch(result.entry,/confirmed/);
  }
  const input=active();
  input.roles.instrument=input.instrument;
  assert.equal(assessSession(input).bias,'Bullish');
  input.roles.instrument={...input.instrument,zones:[{type:'S',low:700.2,high:700.4}]};
  assert.equal(assessSession(input).bias,'Mixed');
  input.levelDate='2026-12-11';
  assert.equal(assessSession(input).entry,'Dated levels');
  input.quotes.VIX=friday.VIX;
  assert.equal(sessionEstimate(input.quotes,'SPY',session).range,undefined);
});

test('interest compares only fresh matched strikes for the right symbol and expiry',()=>{
  const chain=sampleChain();
  assert.equal(pairedInterest(chain,'SPY',openAt).count,9);
  assert.equal(pairedInterest(chain,'QQQ',openAt),null);
  assert.equal(pairedInterest(chain,'SPY',openAt+16000),null);
  chain.contracts[0].mode=3;
  chain.contracts[2].oi=null;
  chain.contracts[4].expiry='2026-12-18';
  chain.contracts[6].oiAt-=310000;
  chain.contracts[8].mode=2;
  const result=pairedInterest(chain,'SPY',openAt);
  assert.equal(result.count,5);
  assert.equal(result.frozen,true);
});
test('overview adds Yahoo close reference to live extended primary symbols only',async()=>{
  const calls=[];
  const service=withCurrentQuotes({quote:async key=>{calls.push(key);return {...friday.SPY,quote:{...friday.SPY.quote,changePercent:1,provider:'Yahoo Finance'}};}},
    keys=>Object.fromEntries(keys.map(k=>[k,reading(k,706,{live:true,kind:'equity',sessionType:'post'})])));
  const result=await service.quotes(['SPY','NASDAQ:AMD'],{overview:true});
  assert.equal(result.SPY.quote.regularReference.price,705.29);
  assert.deepEqual(calls,['SPY']);
});
