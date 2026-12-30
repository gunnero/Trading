import test from 'node:test';
import assert from 'node:assert/strict';
import {divergence,tapeTotals,timeline} from '../src/data/flow-tape.mjs';
import {audit,describe,liveFrame} from '../src/data/flow-review.mjs';
import {openAt,sampleChain} from './fixtures/chain.mjs';

function frame(i){
  const at=openAt+i*60000;
  const chain=sampleChain('QQQ',undefined,at);
  chain.stock.last-=i;
  for(const leg of chain.contracts){
    leg.volumeAt=at;
    leg.volume+=(leg.right==='C'?50+i:3*i);
    leg.tape={last:at-200,start:at-60000,prints:3,ask:[10,12300],bid:[5,5000],unknown:[2,2000]};
  }
  return describe(liveFrame(chain,at));
}

test('divergences separate session leadership and added volume in both price directions',()=>{
  const [d]=timeline([frame(0),frame(1)]);
  assert.deepEqual(divergence(d),{falling:true,session:true,added:false});
  assert.deepEqual(divergence({...d,move:1}),{falling:false,session:false,added:true});
  assert.deepEqual(divergence({...d,calls:90}),{falling:true,session:true,added:true});
  for(const move of [null,0,NaN])assert.equal(divergence({...d,move}),null);
  assert.equal(divergence({...d,move:1,calls:90}),null);
});

test('timeline only adds volume for continuing pairs and never bridges a missing minute',()=>{
  const frames=[0,1,2,4,5].map(frame);
  frames[1].rows[0].key='different';
  const rows=timeline(frames);
  assert.deepEqual(rows.map(r=>[r.count,r.calls,r.puts]),[[8,8,24],[8,8,24],[9,9,27]]);
  assert.equal(rows[1].at,openAt+120000);
  assert.equal(rows[2].start,openAt+240000);
  frames[1].spot=null;
  assert.equal(timeline(frames)[0].move,null);
});

test('trade premium is gross, includes unknowns, and never imputes missing sides',()=>{
  const f=frame(0);
  f.rows[0].leg.tape=null;
  f.rows[2].leg.tape.bid=[1,-3];
  f.rows[4].leg.tape.last=f.at-61000;
  f.rows[6].leg.tape.clipped=true;
  const result=tapeTotals(f);
  assert.equal(result.count,6);
  assert.equal(result.prints,36);
  assert.equal(result.clipped,true);
  assert.deepEqual(result.C.total,[102,115800]);
  assert.deepEqual(result.P.unknown,[12,12000]);
  f.rows=f.rows.filter(r=>r.right==='P');
  assert.equal(tapeTotals(f),null);
});

test('no estimates when neither leg reports eligible trades',()=>{
  const f=frame(0);
  for(const r of f.rows)r.leg.tape.prints=0;
  assert.equal(tapeTotals(f),null);
});

test('rising replay separates put-heavy additions from call-heavy session volume',()=>{
  const start=frame(0),end=frame(1);
  end.spot=start.spot+2;
  const report=audit([start,end],1);
  assert.equal(report.rising.length,0);
  assert.equal(report.puts.length,1);
  assert.equal(report.cumulative.length,0);
});
