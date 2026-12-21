import test from 'node:test';
import assert from 'node:assert/strict';
import {sessionRows,relativeVolume} from '../src/data/intraday.mjs';
import {createMarketService} from '../server/market-data.mjs';
import {yahooPayload} from './fixtures/market.mjs';

const now=Date.parse('2026-12-14T15:00Z');
const bars=['08','09','10','11','14'].flatMap(day=>Array.from({length:6},(_,i)=>{
  const sessionDate='2026-12-'+day,timestamp=Date.parse(sessionDate+'T14:30Z')/1000+i*300;
  return {timestamp,sessionDate,end:timestamp+300,complete:true,volume:day==='14'?200:100,ohlc:[10,11,9-i,12+i]};
}));
test('RVOL requires contiguous completed buckets and three same-time samples',()=>{
  const rows=sessionRows(bars,now);
  assert.deepEqual(relativeVolume(rows,now),{total:1200,mean:600,ratio:2,sessions:4,through:now});
  assert.ok(relativeVolume(rows.slice(0,3),now).reason);
  assert.ok(relativeVolume(rows,now+300000).reason);
  assert.ok(relativeVolume(sessionRows(bars.filter((b,i)=>i!==26)),now).reason);
  assert.equal(relativeVolume(sessionRows(bars.filter((b,i)=>i!==3)),now).sessions,3);
  assert.ok(relativeVolume(sessionRows([...bars.slice(0,-1),{...bars.at(-1),volume:null}]),now).reason);
});
test('intraday history never promotes developing bars past source observation',async()=>{
  const payload=yahooPayload('QQQ',{step:5,start:now/1000-1800});
  Object.assign(payload.chart.result[0].meta,{dataGranularity:'5m',regularMarketTime:now/1000-10});
  const service=createMarketService({now:()=>now,fetcher:async()=>Response.json(payload)});
  assert.equal((await service.intraday('QQQ')).candles.length,5);
  assert.equal((await service.intraday('ES')).status,'unavailable');
});

import {openingRanges,openingBreak} from '../src/data/opening-range.mjs';
test('range boundaries stay frozen and alerts require a new fresh crossing after arming',()=>{
  const day=sessionRows(bars,now)[0];
  assert.deepEqual(openingRanges(day).map(r=>[r.minutes,r.high,r.low]),[[5,12,9],[15,14,7],[30,17,4]]);
  assert.equal(openingRanges(sessionRows(bars,now-1000)[0]).length,2);
  const range=openingRanges(day)[1];
  day.bars.at(-1).ohlc[1]=15;
  assert.equal(openingBreak(day,range,now-2000,now).side,'above');
  assert.equal(openingBreak(day,range,now,now),null);
  assert.equal(openingBreak(day,range,now-2000,now+121000),null);
  day.bars.at(-2).ohlc[1]=15;
  assert.equal(openingBreak(day,range,now-2000,now),null);
});
