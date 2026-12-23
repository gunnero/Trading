import {test} from 'node:test';
import assert from 'node:assert/strict';
import {roundMoney,tradeResult,journalDay,journalStats} from '../src/data/journal.mjs';
import {daysToExpiry,spread} from '../src/data/option-chain.mjs';
import {convertMoney} from '../src/data/transfers.mjs';

test('signed journal fees agree with an independent integer calculation at every half cent',()=>{
  const execution={entryPrice:1,exitPrice:2,quantity:1,multiplier:100,entryAt:'2026-12-10T19:00:00Z',exitAt:'2026-12-10T19:01:00Z',risk:null};
  for(const sign of [-1,1])for(const millis of [0,4,5,6,15,105,1005,10075,12345,49999,95005]){
    const fee=sign*millis/1000;
    const cents=sign*Math.floor((millis+5)/10)||0;
    assert.equal(roundMoney(fee),cents/100);
    for(const side of [1,-1]){
      const trade={...execution,fees:fee,position:side===1?'long':'short'};
      const expected=(side*10000-cents)/100;
      assert.equal(tradeResult(trade).net,expected);
      assert.equal(journalStats([trade]).net,expected);
    }
  }
});

test('Skopje dates, expiry days, spreads and signed exchange-rate rounding use separate units',()=>{
  assert.equal(journalDay('2026-03-28T22:30:00Z'),'2026-03-28');
  assert.equal(journalDay('2026-03-29T22:30:00Z'),'2026-03-30');
  assert.equal(daysToExpiry('2028-02-28','2028-03-01'),2);
  for(const bid of [1,10,100,1297])for(const width of [0,1,4,33]){
    const quote=spread({bid:bid/100,ask:(bid+width)/100});
    assert.ok(Math.abs(quote.percent-200*width/(2*bid+width))<1e-10);
  }
  assert.equal(spread({bid:1,ask:.99}),null);
  assert.equal(convertMoney('10.075','1','1'),'10.08');
  assert.equal(convertMoney('-10.075','1','1'),'-10.08');
});
