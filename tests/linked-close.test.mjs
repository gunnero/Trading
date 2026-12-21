import test from 'node:test';
import assert from 'node:assert/strict';
import {linkedClose} from '../src/data/linked-close.mjs';

test('linked chart reads the exact closed premium at the underlying boundary without projecting future trades',()=>{
  const day='2026-12-14',timestamp=Date.parse(day+'T14:30Z')/1000,end=timestamp+300;
  const candle={timestamp,ohlc:[611,612]};
  const history={day,key:'a',frame:'1m',observedThrough:end,candles:[{timestamp:end-60,end,date:day,ohlc:[1,2]}]};
  const read=(patch={},key='a')=>linkedClose(candle,'5m',{...history,...patch},key,end*1000);
  assert.equal(read().price,2);
  assert.equal(read({},'b').price,undefined);
  assert.equal(read({observedThrough:end-1}).price,undefined);
  assert.equal(read({frame:'2m'}).price,undefined);
  assert.equal(read({day:'2026-12-11'}).price,undefined);
  assert.equal(read({candles:[{...history.candles[0],partial:true}]}).price,undefined);
});
