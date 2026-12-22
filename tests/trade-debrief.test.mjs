import test from 'node:test';
import assert from 'node:assert/strict';
import {tradeDebrief} from '../src/data/trade-debrief.mjs';
import {contractSnapshot} from '../src/data/desk-contract.mjs';
import {openAt,sampleChain} from './fixtures/chain.mjs';

const shot=contractSnapshot(sampleChain().contracts[0],'2m',openAt);
const plan={...shot,discussion:{id:'text',index:0},side:'short',entry:4,target:3,stop:5,created:openAt+5};
const chat={id:'text',turns:[{question:'Review',data:{generatedAt:new Date(openAt).toISOString(),trackedContract:shot}}]};
const trade={symbol:shot.symbol,expiration:shot.expiry,strike:shot.strike,optionType:'CALL',position:'short',
  multiplier:100,quantity:1,entryPrice:3.5,exitPrice:2,entryAt:new Date(openAt+15).toISOString(),exitAt:new Date(openAt+45).toISOString()};
test('debrief measures short entry difference and result on just the recorded quantity',()=>{
  const result=tradeDebrief(trade,plan,chat);
  assert.equal(result.entryCost,50);
  assert.equal(result.gross,150);
  assert.match(result.exit,/target/);
});
test('no debrief for an open trade, a different strike, a deleted discussion or an after-entry plan',()=>{
  for(const diff of [{exitAt:null},{strike:3},{entryAt:new Date(openAt).toISOString()}])
    assert.equal(tradeDebrief({...trade,...diff},plan,chat),null);
  assert.equal(tradeDebrief(trade,plan,null),null);
  assert.equal(tradeDebrief(trade,{...plan,key:'other'},chat),null);
});
