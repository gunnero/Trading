import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rangeAlerts} from '../server/range-alerts.mjs';
import {deskRecord} from '../server/desk-record.mjs';

test('opening alerts resume across restarts and only notify once on a fresh post-arm close',async()=>{
  const day='2026-12-14',open=Date.parse(day+'T14:30Z'),store=deskRecord({},'ranges',[]);
  let at=open+300000,status='ok';
  const candles=[10,15,8].map((close,i)=>({timestamp:open/1000+i*300,end:open/1000+(i+1)*300,
    sessionDate:day,complete:true,ohlc:[10,close,Math.min(close,9),Math.max(close,11)]}));
  const make=()=>rangeAlerts({store,now:()=>at,workspace:()=>({watchText:''}),
    market:{intraday:async symbol=>({symbol,status,candles})}});
  let worker=make();
  const arm={action:'range-watch',listing:'QQQ',minutes:5};
  assert.throws(()=>worker.change({...arm,minutes:30}));
  worker.change(arm);
  assert.throws(()=>worker.change(arm));
  worker.close();worker=make();
  at+=300000;
  status='stale';await worker.tick();assert.equal(worker.read()[0].hit,undefined);
  status='ok';await worker.tick();assert.equal(worker.read()[0].hit.side,'above');
  at+=300000;await worker.tick();assert.equal(worker.read()[0].hit.side,'above');
  worker.change({action:'range-remove',id:worker.read()[0].id});
  assert.deepEqual(worker.read(),[]);
  worker.change(arm);
  await worker.tick();assert.equal(worker.read()[0].hit,undefined);
  worker.close();
});

test('idle range monitor retires outdated watches without discarding hits',async()=>{
  const store=deskRecord({},'ranges',[{id:'pending',until:1},{id:'fresh',until:1000},{id:'history',hit:{at:1},until:1}]);
  const monitor=rangeAlerts({store,now:()=>86400002});
  await monitor.tick();
  assert.deepEqual(monitor.read().map(r=>r.id),['fresh','history']);
  monitor.close();
});
