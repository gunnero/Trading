import {liquidityFlags} from '../src/data/option-chain.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openAt,sampleChain} from './fixtures/chain.mjs';
import {awayChanges,volumePace} from '../src/data/desk-activity.mjs';

function snapshot(at){
  const chain=sampleChain('QQQ',undefined,at);
  for(const c of chain.contracts)c.volumeAt=at;
  return chain;
}

test('Return report compares only newer live readings of the same session and contract',()=>{
  const end=openAt+180000,before=snapshot(openAt),after=snapshot(end);
  const report=()=>awayChanges(before,after,openAt,end,end);
  assert.equal(report(),null);
  after.stock.last+=0.5;
  after.contracts[0].volume+=400;
  after.contracts[1].volume-=50;
  after.contracts[2].volume+=1000;
  after.contracts[2].mode=3;
  assert.deepEqual(report().moves.map(x=>x.delta),[400]);
  assert.equal(report().change,0.5);
  after.stock.tradeTime=openAt;
  after.contracts[0].volumeAt=openAt;
  assert.equal(report(),null);
  after.contracts[0].volumeAt=end;
  for(const update of [{cached:true},{listing:'other'},{window:[607]},{status:'loading'},{at:openAt}]){
    assert.equal(awayChanges(before,{...after,...update},openAt,end,end),null);
  }
});

test('Volume pace uses complete minute boundaries, handles counter resets, gaps and switches',()=>{
  let pace;
  function tick(second,volume,listing){
    const t=openAt+second*1000,chain=snapshot(t);
    chain.listing=listing;
    chain.contracts=[{...chain.contracts[0],volume,listing}];
    pace=volumePace(pace,chain,t);
    return pace.rows[0];
  }
  for(let second=0;second<300;second+=10)tick(second,second);
  const row=tick(300,500);
  assert.deepEqual(row.changes,[260,380,500]);
  assert.equal(row.faster,true);
  const empty=[null,null,null];
  assert.deepEqual(tick(310,1).changes,empty);
  assert.deepEqual(tick(370,50).changes,empty);
  for(let second=380;second<=430;second+=10)tick(second,50);
  assert.deepEqual(tick(440,50).changes,[0,null,null]);
  assert.deepEqual(tick(450,80,'other').changes,empty);
});

test('Liquidity flags distinguish thin size, spread, volume and OI from unavailable values',()=>{
  const chain=snapshot(openAt),leg=chain.contracts[0];
  const check=patch=>liquidityFlags({...leg,...patch},chain.clock,openAt);
  assert.deepEqual(check({bidSize:5,oi:100,volume:100}),{flags:[],complete:true});
  assert.deepEqual(check({bid:1,ask:1.2,askSize:0,volume:0,oi:99}).flags,['Wide spread','Thin size','Low volume','Low OI']);
  assert.deepEqual(check({bidSizeAt:0,bidSize:1,volume:null,oiAt:0,oi:1}),{flags:[],complete:false});
  for(const patch of [{mode:3},{bidAt:0},{cached:true},{ask:0}])assert.equal(check(patch),null);
});
