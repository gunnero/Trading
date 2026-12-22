import test from 'node:test';
import assert from 'node:assert/strict';
import {chartSnapshot,quoteSnapshot} from '../src/data/market-integrity.mjs';

const fetchedAt='2026-12-14T16:00:00Z',now=Date.parse(fetchedAt);
const quote={price:611,kind:'equity',live:true,providerSymbol:'QQQ',sessionDate:'2026-12-14',observedAt:fetchedAt};
const reading={status:'ok',fetchedAt,quote};
test('check live quote identity and observation times before displaying incoming readings',()=>{
  assert.equal(quoteSnapshot('NASDAQ:QQQ',reading,now),reading);
  assert.equal(quoteSnapshot('SPY',reading,now).quote,null);
  assert.equal(quoteSnapshot('QQQ',reading,now+30001).quote,null);
  for(const change of [{price:null},{observedAt:'invalid'},{observedAt:new Date(now+1001).toISOString()}]){
    assert.equal(quoteSnapshot('QQQ',{...reading,quote:{...quote,...change}},now).quote,null);
  }
  assert.equal(quoteSnapshot('US2Y',{...reading,quote:{kind:'treasury',price:0,sessionDate:quote.sessionDate}},now).status,'ok');
});
test('a conflicting chart cannot replace the previous verified history',()=>{
  const bar={timestamp:now/1000,ohlc:[1,2,1,3]};
  const chart={...reading,symbol:'QQQ',timeframe:'2m',candles:[bar]};
  const check=change=>chartSnapshot('QQQ','2m',{...chart,...change},now);
  assert.deepEqual(check({}),chart);
  for(const change of [{symbol:'SPY'},{timeframe:'5m'},{candles:[]},{candles:[bar,bar]},
    {candles:[{...bar,ohlc:[1,null,0,2]}]},{candles:[{...bar,ohlc:[4,1,1,3]}]},{candles:[{...bar,timestamp:now}]}]){
    assert.throws(()=>check(change));
  }
});
