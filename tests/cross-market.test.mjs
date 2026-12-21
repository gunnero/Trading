import test from 'node:test';
import assert from 'node:assert/strict';
import {crossMarket,marketKeys} from '../src/data/cross-market.mjs';
import {openAt} from './fixtures/chain.mjs';
test('cross-market checks require inverse VIX, aligned directions and a fresh regular session',()=>{
  const data=Object.fromEntries(marketKeys.map(key=>[key,{status:'ok',quote:{observedAt:openAt,sessionDate:'2026-12-14',live:true,changePercent:key==='VIX'?-1:1}}]));
  const read=()=>crossMarket(data,openAt);
  assert.match(read().summary,/Aligned up/);
  data.VIX.quote.changePercent=1;
  assert.match(read().summary,/Conflicting/);
  data.VIX.quote.live=false;
  assert.equal(read().count,4);
  assert.match(read().summary,/Incomplete/);
  data.SPY.status='stale';
  data.NQ.quote.observedAt=openAt-91000;
  data.ES.quote.sessionDate='2026-12-13';
  assert.equal(read().count,1);
  assert.equal(crossMarket(data,openAt+86400000).count,0);
});
