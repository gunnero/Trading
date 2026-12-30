import test from 'node:test';
import assert from 'node:assert/strict';
import {openAt,sampleChain} from './fixtures/chain.mjs';
import {windowActivity} from '../src/data/option-flow.mjs';
import {liveFrame,describe,addSample,records,audit,ratio,compare,trend,buckets,unusual,printsAt,acceleration,triggers,relative} from '../src/data/flow-review.mjs';

function chain(t=0){
  const ch=sampleChain('QQQ',undefined,openAt+t*60000);
  for(const c of ch.contracts){
    c.volumeAt=ch.at;
    c.volume=c.right==='C'?5000+Math.round(t*50):1500+Math.round(t*300);
  }
  ch.stock.last-=t*.1;
  return ch;
}
function archive(t){
  const {at,expiry,stock,contracts}=chain(t);
  return {at,expiry,spot:stock.last,rows:contracts};
}
const session='2026-12-14';
const frames=rows=>records({records:rows,selected:session,listing:'QQQ'},'QQQ',session);
const series=n=>frames(Array.from({length:n},(_,i)=>archive(i)));

test('reproduces the screenshot and handles zero denominators',()=>{
  const ch=chain();
  ch.contracts.forEach((c,i)=>{
    c.volume=i>1?0:i?1068714:486678;
    c.oi=i>1?0:i?25883:5287;
  });
  const classic=windowActivity(ch,openAt),current=describe(liveFrame(ch,openAt));
  for(const field of ['volume','oi']){
    for(const k of ['calls','puts','count'])assert.equal(current[field][k],classic[field][k]);
  }
  assert.equal(current.volume.pc.toFixed(2),'2.20');
  assert.equal(current.oi.pc.toFixed(2),'4.90');
  assert.equal(ratio(9,0),null);
  assert.equal(ratio(0,0),null);
  assert.equal(ratio(0,20),0);
});
test('missing, duplicate, stale and wrong contracts cannot bias a split',()=>{
  const ch=chain();
  ch.contracts[1].volumeAt-=300001;
  ch.contracts[3].oi=null;
  ch.contracts[4].listing='OTHER';
  ch.contracts[6].mode=2;
  ch.contracts[8].expiry='2026-12-15';
  ch.contracts.push(ch.contracts[10]);
  const f=describe(liveFrame(ch,openAt));
  assert.equal(f.volume.count,4);
  assert.equal(f.oi.count,4);
  assert.equal(f.volume.calls,20000);
  assert.equal(liveFrame({...ch,cached:true},openAt),null);
  assert.equal(liveFrame(ch,openAt+15001),null);
  const stale=describe(liveFrame({...ch,stock:null},openAt));
  assert.deepEqual(buckets(stale,'volume'),[]);
  assert.deepEqual(unusual(stale,null,new Map(),[],[]),[]);
});
test('falling spot with call-heavy session can have put-heavy recent activity',()=>{
  const rows=series(7),report=audit(rows,5);
  assert.equal(report.checks.length,2);
  assert.equal(report.falling.length,2);
  assert.equal(report.cumulative.length,2);
  assert.equal(report.recent.length,0);
  const hit=report.cumulative[0];
  assert.equal(hit.calls,2250);
  assert.equal(hit.puts,13500);
  assert.equal(hit.pc,6);
  assert.ok(hit.move<0);
  assert.equal(compare(rows,4,5),null);
  assert.equal(compare(rows,5,30),null);
});
test('only continuous pairs with matching identifiers count, resets never create negative trades',()=>{
  const rows=[archive(0),archive(1),archive(2),archive(3),archive(4),archive(5)];
  rows[2].rows[0].volume=0;
  rows[3].rows[2].key='changed';
  rows[4].rows.shift();
  const result=compare(frames(rows),5,5);
  assert.equal(result.count,7);
  assert.ok(trend(frames(rows))[2].gap);
  rows[2].expiry='2026-12-18';
  assert.equal(compare(frames(rows),5,5),null);
  assert.equal(compare(frames(rows.filter((_,i)=>i!==2)),4,5),null);
  assert.deepEqual(records({records:rows,selected:session,listing:'SPY'},'QQQ',session),[]);
});
test('live history resets on gaps, view changes and stale samples',()=>{
  let list=[];
  for(let i=0;i<=6;i++){
    const ch=chain(i/6);
    list=addSample(list,liveFrame(ch,ch.at));
  }
  assert.ok(compare(list,6,1));
  const ch=chain(1);
  ch.window=ch.window.slice(1);
  assert.equal(addSample(list,liveFrame(ch,ch.at)).length,1);
  assert.equal(addSample(list,liveFrame(chain(2),openAt+120000)).length,1);
  assert.deepEqual(addSample(list,null),[]);
});
test('unusual activity uses real matched prints, true zero OI and current price',()=>{
  const ch=chain(),leg=ch.contracts.find(c=>c.strike===613&&c.right==='C');
  leg.oi=0;
  const trade={key:'QQQ',expiry:session,strike:613,right:'C',at:openAt,premium:46000};
  const flow={status:'ready',at:openAt,rows:[trade,{...trade,key:'SPY'},{...trade,expiry:'2026-12-18'}]};
  const premiums=printsAt(flow,ch,openAt);
  const f=liveFrame(ch,openAt);
  const item=unusual(f,null,premiums,[],[{type:'S',low:612,high:614}]).find(c=>c.key===leg.key);
  assert.equal(item.premium,46000);
  assert.equal(item.zone,'S');
  assert.equal(item.multiple,null);
  assert.equal(item.symbol,'QQQ');
  assert.equal(printsAt(flow,ch,openAt+200000).size,0);
  assert.equal(buckets(f,'volume').find(([k])=>k==='ATM')[1].C,5000);
  assert.equal(relative(item,openAt,[]),null);
});
test('alert conditions need matching consecutive windows and respect thresholds',()=>{
  const rows=series(11);
  const before=compare(rows,5,5);
  rows[10].volumePairs[0].C.volume+=1500;
  const now=compare(rows,10,5),speed=acceleration(now,before);
  assert.equal(speed.calls,1500);
  assert.equal(speed.puts,0);
  const cfg={enabled:true,rise:1000,multiple:3,shift:0.001};
  assert.deepEqual(triggers(now,speed,[],611,cfg).map(e=>e.id),['calls','ratio','atm']);
  assert.deepEqual(triggers(now,speed,[],611,{...cfg,enabled:false}),[]);
  assert.equal(acceleration(now,now),null);
});

test('underlying totals stay separate from this expiry and fail closed for either stale side',async()=>{
  const {broadTotals}=await import('../src/data/flow-review.mjs');
  const ch=chain();
  Object.assign(ch.stock,{callVolume:400,callVolumeAt:openAt,putVolume:1000,putVolumeAt:openAt,callOI:7,putOI:15,callOIAt:openAt,putOIAt:openAt});
  assert.equal(broadTotals(ch,openAt).volume.pc,2.5);
  assert.equal(broadTotals(ch,openAt).oi.calls,7);
  ch.stock.callVolumeAt-=300001;
  assert.equal(broadTotals(ch,openAt).volume,null);
  ch.stock.mode=3;
  assert.deepEqual(broadTotals(ch,openAt),{});
});
test('same-minute relative volume needs three earlier sessions of this exact contract',()=>{
  const r=liveFrame(chain(),openAt).rows[0];
  const prior=[3,4,5].map(d=>[{at:openAt-d*86400000,expiry:session,rows:[{key:r.key,volume:1000}]}]);
  assert.equal(relative(r,openAt,prior),5);
  prior[1][0].at+=60000;
  assert.equal(relative(r,openAt,prior),null);
});
test('a changed underlying sign or missing spot does not count as a decline',()=>{
  const read=series(6);
  read[5].spot=read[0].spot+1;
  assert.equal(audit(read,5).falling.length,0);
  read[0].spot=null;
  assert.equal(audit(read,5).checks.length,0);
});
