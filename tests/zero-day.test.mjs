import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sampleChain} from './fixtures/chain.mjs';
import {screenZeroDay,zeroDayDirection} from '../src/data/zero-day.mjs';
import {moveSession} from '../src/data/daily-move.mjs';

const day='2026-12-14',now=Date.parse(day+'T14:34:10Z'),open=Date.parse(day+'T14:30:00Z')/1000;
function scenario(symbol='SPY',sign=1){
  const base=symbol==='SPY'?702:611,price=base+sign*.3,index=symbol==='SPY'?'VIX':'VXN';
  const observedAt=new Date(now).toISOString();
  function reading(providerSymbol,price,previousClose,kind='equity'){
    return {status:'ok',quote:{providerSymbol,kind,price,previousClose,live:true,observedAt,sessionDate:day,sessionType:'regular'}};
  }
  const quotes={[symbol]:reading(symbol,price,base),[index]:reading('^'+index,24,23,'index'),
    ES:reading('ES=F',7000+sign,7000,'future'),NQ:reading('NQZ6',26000+sign,26000,'future')};
  const instrument={symbol,sourceDate:day,zones:[{type:sign>0?'S':'D',low:base,high:base}]};
  const bars=[0,1].map(i=>({timestamp:open+120*i,end:open+120*(i+1),sessionDate:day,closed:true,
    open:base,low:base-.4,high:base+.4,close:base+sign*.2,indicators:{ema9:base,ema21:base-sign,vwap:base-sign}}));
  const data={symbol,status:'ok',timeframe:'2m',from:day,quote:quotes[symbol].quote,fetchedAt:observedAt,
    coverage:{received:2,expected:2},bars,through:open+240};
  const chain=sampleChain(symbol,day,now);
  chain.stock.last=price;
  return {now,symbol,quotes,chain,data,instrument,levelDate:day,roles:{status:'ok',instrument}};
}

test('Both ETFs screen the fresh ATM call or put, with 100-share premium and expiration breakeven',()=>{
  for(const symbol of ['SPY','QQQ'])for(const sign of [1,-1]){
    const input=scenario(symbol,sign),before=structuredClone(input),result=screenZeroDay(input);
    assert.equal(result.label,sign===1?'Call':'Put',result.reason);
    assert.equal(result.leg.symbol,symbol);
    assert.equal(result.leg.expiry,day);
    assert.equal(result.leg.strike,symbol==='SPY'?702:611);
    assert.equal(result.premium,result.leg.ask*100);
    assert.equal(result.breakeven,result.leg.strike+sign*result.leg.ask);
    assert.deepEqual(input,before);
  }
});

test('Closed sessions, holidays, first candle, final half hour including early closes and future expiries stay on Wait',()=>{
  for(const at of ['2026-12-13T18:00Z','2026-12-14T14:28Z','2026-12-14T14:31Z','2026-12-25T16:00Z','2026-12-14T21:04Z']){
    assert.equal(screenZeroDay({...scenario(),now:Date.parse(at)}).label,'Wait');
  }
  for(const at of ['2026-12-14T20:30Z','2026-12-24T17:30Z']){
    assert.match(zeroDayDirection(moveSession(Date.parse(at)),{}).reason,/30 minutes/);
  }
  const input=scenario();
  input.chain.expiry='2026-12-15';
  assert.match(screenZeroDay(input).reason,/today/);
});

test('Missing, late or contradictory evidence withdraws the paper candidate',()=>{
  for(const change of [
    x=>x.chain.status='offline',x=>x.chain.symbol='QQQ',x=>x.chain.stock.mode=2,
    x=>x.chain.stock.last+=5,x=>x.chain.stock.tradeTime-=16000,x=>x.chain.at-=16000,
    x=>x.quotes.SPY.quote.live=false,x=>x.quotes.NQ.quote.price=25000,
    x=>x.quotes.VIX.status='stale',x=>x.roles.status='stale',x=>x.levelDate='2026-12-11',
    x=>x.data.bars[1].low=702.01,x=>x.data.bars[1].closed=false,
    x=>x.data.bars[1].indicators.vwap=705,x=>x.chain.contracts.splice(8),
    x=>x.chain.contracts.forEach(c=>c.oiAt-=310000),
    x=>x.chain.contracts.filter(c=>c.right==='C'&&[701,702].includes(c.strike)).forEach(c=>c.oi=null),
    x=>x.chain.contracts.forEach(c=>c.askSize=0),
    x=>x.chain.contracts.forEach(c=>c.bidSizeAt-=16000),
    x=>x.chain.contracts.forEach(c=>c.bidAt-=16000),
    x=>x.chain.contracts.forEach(c=>c.model.at-=16000),
    x=>x.chain.contracts.forEach(c=>c.model.delta=.2),
    x=>x.chain.contracts.forEach(c=>c.ask+=1),
    x=>x.chain.contracts.forEach(c=>c.mode=2),
    x=>x.chain.contracts.forEach(c=>c.mode=3)
  ]){
    const input=scenario();
    change(input);
    const result=screenZeroDay(input);
    assert.equal(result.label,'Wait',change.toString());
    assert.equal(result.leg,undefined);
  }
});

test('Nearest opposing OI, supply, demand and daily boundaries veto an unreachable breakeven',()=>{
  for(const sign of [1,-1]){
    const input=scenario('SPY',sign);
    const right=sign===1?'C':'P',level=702+sign*2;
    const row=input.chain.contracts.find(r=>r.right===right&&r.strike===level);
    row.oi=50000;
    assert.match(screenZeroDay(input).reason,/wall/);
    row.oi=1000;
    input.instrument.zones.push({type:sign===1?'S':'D',low:level,high:level});
    assert.match(screenZeroDay(input).reason,/supply|demand/);
    input.instrument.zones.pop();
    input.quotes.VIX.quote.price=4;
    assert.match(screenZeroDay(input).reason,/estimated range/);
  }
});

test('A valid adjacent contract can replace a wide ATM quote, never a distant strike',()=>{
  const input=scenario();
  input.chain.contracts.find(c=>c.strike===702&&c.right==='C').ask+=1;
  assert.equal(screenZeroDay(input).leg.strike,701);
  input.chain.contracts.find(c=>c.strike===701&&c.right==='C').model.delta=-.50;
  assert.equal(screenZeroDay(input).label,'Wait');
});

function stockScenario(expiry,sign=1){
  const x=scenario('NVDA',sign);
  x.marketKey='NASDAQ:NVDA';
  x.quotes[x.marketKey]=x.quotes.NVDA;
  delete x.quotes.NVDA;
  delete x.quotes.VXN;
  x.data.symbol=x.marketKey;
  Object.assign(x.chain,{listing:x.marketKey,dates:[expiry],expiry});
  Object.assign(x.chain.stock,{iv30:.32,iv30At:now});
  x.chain.contracts.forEach(c=>Object.assign(c,{listing:x.marketKey,expiry}));
  return x;
}

test('Stock candidates follow the nearest listed expiration and never compare a Friday breakeven to Monday’s range',()=>{
  for(const sign of [-1,1]){
    const x=stockScenario('2026-12-18',sign);
    x.chain.stock.iv30=.04;
    const result=screenZeroDay(x);
    assert.equal(result.label,sign>0?'Call':'Put',result.reason);
    assert.equal(result.leg.expiry,'2026-12-18');
    assert.equal(result.leg.listing,x.marketKey);
    x.chain.dates.push(day);
    assert.match(screenZeroDay(x).reason,/nearest/);
    const today=stockScenario(day,sign);
    assert.equal(screenZeroDay(today).leg.expiry,day);
    today.chain.stock.iv30=.04;
    assert.match(screenZeroDay(today).reason,/breakeven/);
  }
});

test('Mismatched watchlist data, missing or old stock IV and missing contracts withhold the review',()=>{
  for(const change of [
    x=>x.chain.listing='NYSE:NVDA',x=>x.chain.contracts.forEach(c=>delete c.listing),
    x=>x.quotes[x.marketKey].quote.providerSymbol='QQQ',x=>x.data.symbol='NYSE:NVDA',
    x=>x.chain.dates=[],x=>x.chain.stock.iv30=null,x=>x.chain.stock.iv30At-=300001
  ]){
    const x=stockScenario('2026-12-18');
    change(x);
    assert.equal(screenZeroDay(x).label,'Wait',change.toString());
  }
});
