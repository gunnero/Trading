import test from 'node:test';
import assert from 'node:assert/strict';
import {positionReview} from '../server/position-review.mjs';
import {contractPlans} from '../server/contract-plans.mjs';
import {summarizeLots,monitoringWarnings} from '../src/data/position-review.mjs';
const leg={id:8,symbol:'QQQ',expiry:'2026-12-22',strike:600,right:'C'};
const lot={id:'a',account:'main',quantity:1,entryPrice:4,exitAt:null,exitPrice:null,position:'long',entryAt:'2026-12-22T15:01:00Z',
  symbol:'QQQ',multiplier:100,conId:'8',expiration:leg.expiry,optionType:'CALL',strike:600};
test('partial exits preserve open cost and separate sides and accounts',()=>{
  const lots=[lot,{...lot,quantity:2,entryPrice:1},{...lot,exitAt:'2026-12-22T15:02:00Z',exitPrice:5,gross:100,fees:null,net:null},
    {...lot,position:'short'},{...lot,account:'other'}];
  const [first,short,other]=summarizeLots(lots,3);
  assert.deepEqual([first.remaining,first.exited,first.average,first.unrealized,first.realized,first.gross,first.commissions],[3,1,2,300,null,100,null]);
  assert.equal(short.unrealized,100);
  assert.equal(other.unrealized,-100);
  assert.equal(summarizeLots(lots,null)[0].unrealized,null);
});
test('only an exact verified earlier plan can be linked, including after a journal revision',()=>{
  const plan={...leg,id:'early',conId:8,key:'k',side:'long',created:Date.parse(lot.entryAt)-1};
  const plans=contractPlans({store:{read:()=>[plan,{...plan,id:'late',created:plan.created+1}]}});
  let links=[],trades=[lot];
  const review=positionReview({plans,readTrades:()=>trades,resolve:key=>key==='k'?leg:null,store:{read:()=>links,save:v=>{links=v;}}});
  const input={key:'k',tradeId:'a',planId:'early'};
  assert.throws(()=>review.link({...input,planId:'late'}));
  assert.throws(()=>review.link({...input,key:'other'}));
  review.link(input);
  assert.equal(review.read(['k'])[0].fills[0].planId,'early');
  review.link({...input,planId:null});
  assert.equal(links.length,0);
  trades=[{...lot,strike:601}];
  assert.throws(()=>review.link(input));
  assert.throws(()=>review.read(Array(9).fill('k')));
});
test('limits ignore missing market data',()=>{
  const limits={high:4,low:1,size:3,width:10,minutes:5,setup:'waiting'};
  assert.deepEqual(monitoringWarnings(limits,{mid:null,size:null}),[]);
  assert.equal(monitoringWarnings(limits,{mid:4,size:2,width:10,minutes:5,setup:'confirmed'}).length,5);
});
