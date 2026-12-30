import test from 'node:test';
import assert from 'node:assert/strict';
import {openAt,sampleChain} from './fixtures/chain.mjs';
import {liveFrame,describe} from '../src/data/flow-review.mjs';
import {alignment,concentration,expiryMatch,baselineIndex,historyMatch,basket} from '../src/data/flow-context.mjs';

const today='2026-12-14',later='2026-12-15';
function chain(day=today,expiry=day,at=Date.parse(day+'T16:00:00Z')){
  const data=sampleChain('QQQ',expiry,at);
  data.dates=[day,later];
  data.stock={...data.stock,close:610,callVolume:600,putVolume:400,callVolumeAt:at,putVolumeAt:at};
  for(const c of data.contracts){
    c.volumeAt=at;
    c.volume=c.right==='C'?300:100;
  }
  data.comparisons={peer:{...data.stock,symbol:'SPY',last:701,close:702},pair:data.contracts.slice(8,10)
    .map(c=>({...c,expiry:expiry===day?later:day,volume:50}))};
  return data;
}
const frame=c=>describe(liveFrame(c,c.at));

test('concentration ranks paired strikes, excludes a missing leg and supports matched additions',()=>{
  const f=frame(chain());
  f.rows[0].volume=500;
  f.rows[4].volume=null;
  const c=concentration(f,'volume');
  assert.equal(c.total,3400);
  assert.equal(c.count,8);
  assert.equal(c.top[0].amount,600);
  assert.equal(c.share,1400*100/3400);
  assert.equal(concentration(f,'oi').count,9);
  assert.equal(concentration(f,'added'),null);
  const added=concentration(f,'added',{changes:new Map(f.rows.slice(0,5).map(r=>[r.key,{volume:10}]))});
  assert.equal(added.total,40);
  assert.equal(added.count,2);
  for(const r of f.rows)r.volume=0;
  assert.equal(concentration(f,'volume').share,null);
});

test('expiry share always compares the same strike, regardless of which date is selected',()=>{
  const d=chain();
  const result=expiryMatch(d,openAt,'volume');
  assert.equal(result.share,80);
  assert.equal(result.strike,611);
  assert.equal(result.today.pc,1/3);
  assert.equal(expiryMatch(chain(today,later),openAt,'volume').share,20);
  assert.equal(expiryMatch(d,openAt,'oi').share,50);
  d.comparisons.pair[0].strike+=1;
  assert.equal(expiryMatch(d,openAt,'volume'),null);
});

test('skip later-only, unlisted, frozen, stale, skewed or ambiguous expiry snapshots',()=>{
  for(const patch of [{mode:2},{issue:101},{volumeAt:openAt-10001},{expiry:'2026-12-18'},
      {symbol:'SPY'},{right:'P'},{volume:null},{cached:true}]){
    const d=chain();
    Object.assign(d.comparisons.pair[0],patch);
    assert.equal(expiryMatch(d,openAt,'volume'),null);
  }
  const d=chain(today,later);
  d.dates.push('2026-12-18');
  d.comparisons.pair.forEach(c=>c.expiry='2026-12-18');
  assert.equal(expiryMatch(d,openAt,'volume'),null);
  assert.equal(expiryMatch({...chain(),cached:true},openAt,'oi'),null);
});

test('price alignment is independent of volume leadership and uses the previous close',()=>{
  const d=chain();
  let a=alignment(d,openAt);
  assert.equal(a.volume,'Aligned');
  assert.equal(a.prices,'Split');
  assert.equal(a.rows[0].symbol,'SPY');
  assert.equal(a.rows[0].share,60);
  assert.ok(a.spread>0);
  d.stock.callVolume=100;
  d.stock.last=609;
  a=alignment(d,openAt);
  assert.equal(a.prices,'Aligned');
  assert.equal(a.volume,'Split');
  d.stock.last=610;
  assert.equal(alignment(d,openAt).prices,'Even');
});

test('alignment never mixes tickers or timestamps and tolerates unavailable components',()=>{
  const d=chain();
  d.stock.tradeTime-=10001;
  assert.equal(alignment(d,openAt).prices,null);
  assert.equal(alignment(d,openAt).volume,'Aligned');
  d.stock.putVolumeAt-=10001;
  assert.equal(alignment(d,openAt),null);
  for(const patch of [{symbol:'QQQ'},{mode:3},{issue:101},{cached:true}]){
    const c=chain();
    Object.assign(c.comparisons.peer,patch);
    assert.equal(alignment(c,openAt),null);
  }
  assert.equal(alignment(chain(),openAt+15001),null);
});

test('comparison uses distinct days, same NY minute over DST, same spacing and DTE',()=>{
  const f=frame(chain());
  const prior=['2026-10-30','2026-12-10','2026-12-11'].map((day,i)=>{
    const t=Date.parse(day+(i?'T16:00:10Z':'T15:00:35Z'));
    const d=chain(day,day,t);
    d.stock.last+=i;
    d.contracts.forEach(c=>c.volume=[100,200,900][i]);
    return frame(d);
  });
  const result=historyMatch(f,baselineIndex([prior,prior]));
  assert.equal(result.days.length,3);
  assert.equal(result.days[0].strike,613);
  assert.equal(result.median,1200);
  assert.equal(result.multiple,1);
  const older=prior[0];
  const bad=[f,{...older,expiry:later},{...older,at:older.at+60000},{...older,spot:602},
    {...older,rows:older.rows.filter(r=>r.strike%2===1)}];
  assert.equal(historyMatch(f,baselineIndex([bad])).days.length,0);
  assert.equal(historyMatch(f,baselineIndex([prior.slice(0,2)])).multiple,null);
  f.rows[8].volume=null;
  assert.equal(basket(f),null);
});
