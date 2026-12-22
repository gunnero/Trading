import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openLots,activeMark} from '../src/data/active-trade.mjs';
import {contractSnapshot} from '../src/data/desk-contract.mjs';
import {openAt,sampleChain} from './fixtures/chain.mjs';

const leg={...sampleChain().contracts[0],id:123};
const shot=contractSnapshot(leg,'2m',openAt);
test('active trade accepts only the exact open Flex contract',()=>{
  const t={id:'ok',conId:'123',multiplier:100,symbol:leg.symbol,expiration:leg.expiry,optionType:'CALL',strike:leg.strike,
    exitAt:null,exitPrice:null,entryPrice:1,quantity:1,position:'short'};
  const rows=openLots(leg,[t,...[{conId:'456'},{exitAt:'today'},{strike:1},{exitPrice:0},{multiplier:10},{optionType:'PUT'}].map(x=>({...t,...x}))]);
  assert.equal(rows.length,1);
  assert.equal(rows[0].side,'short');
});
test('no estimated P/L on a missing basis, stale, delayed, or different contract',()=>{
  const basis={entry:2,quantity:2,side:'short'};
  const {mid,gross}=activeMark(shot,leg,basis);
  assert.equal(gross,200*(2-mid));
  for(const bad of [{at:openAt+16000},{key:'wrong'},{mode:3},{cached:true}])
    assert.equal(activeMark({...shot,...bad},leg,basis).gross,null);
  assert.equal(activeMark(shot,leg,null).gross,null);
});

import {materialChanges} from '../src/data/active-trade.mjs';
test('follow notices use comparable live quotes and ignore small moves',()=>{
  const move={...shot,ask:shot.ask+1,bid:shot.bid+1};
  assert.match(materialChanges(shot,move)[0],/Premium mid/);
  assert.match(materialChanges(shot,{...shot,ask:shot.ask+.5}).join(' '),/Spread/);
  for(const bad of [shot,{...move,mode:2},{...move,key:'other'},{...move,askAt:shot.askAt-1}])
    assert.deepEqual(materialChanges(shot,bad),[]);
});
