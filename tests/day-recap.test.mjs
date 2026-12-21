import {test} from 'node:test';
import assert from 'node:assert/strict';
import {activityLeaders,observedActivity} from '../src/data/activity-records.mjs';
import {recapDate,recapResults} from '../src/data/day-recap.mjs';
import {openAt,sampleChain} from './fixtures/chain.mjs';

const day='2026-12-14';
test('Recap uses New York dates and the latest opened session across weekends and holidays',()=>{
  assert.equal(recapDate(openAt),day);
  assert.equal(recapDate(Date.parse('2026-12-14T13:00Z')),'2026-12-11');
  assert.equal(recapDate(Date.parse('2026-12-26T19:00Z')),'2026-12-24');
});
test('Journal results stay separate by source and account and preserve missing fees',()=>{
  const trade={firm:'IBKR',account:'A',entryAt:'2026-12-14T15:00:00Z',exitAt:'2026-12-15T00:30:00Z',
    entryPrice:2,exitPrice:2.5,multiplier:100,quantity:1,position:'long',fees:1};
  const groups=recapResults(day,[trade,{...trade,exitAt:null},{...trade,exitAt:'2026-12-15T15:00:00Z'},
    {...trade,account:'B',fees:null}],[trade]);
  assert.deepEqual(groups.map(g=>[g.source,g.account,g.stats.net,g.stats.gross]),
    [['Workspace','A',49,50],['Workspace','B',null,50],['IBKR sync','A',49,50]]);
});
test('Activity stores only aggregate fields and never adds repeated or lower volume readings',()=>{
  const leg=sampleChain().contracts[0];
  const first=activityLeaders([],day,[leg],openAt);
  assert.equal(first.length,1);
  assert.equal('bid' in first[0],false);
  const more=activityLeaders(first,day,[leg,{...leg,volume:leg.volume-1}],openAt+10000);
  assert.deepEqual(first,more);
  assert.equal(activityLeaders(first,day,[{...leg,volume:5000}],openAt+10000)[0].volume,5000);
  assert.deepEqual(activityLeaders(first,'2026-12-15'),[]);
  assert.equal(activityLeaders([],day,Array.from({length:65},(_,i)=>({...leg,key:String(i)})),openAt).length,60);
  assert.equal(observedActivity(day),null);
});

import {performanceMap} from '../src/data/day-recap.mjs';
test('Entry hours follow display time, exits follow New York and all cells use the same fee basis',()=>{
  const t={entryAt:'2026-12-14T23:10Z',exitAt:'2026-12-15T00:30Z',fees:1,quantity:1,multiplier:100,entryPrice:2,exitPrice:2.5,tags:['Opening']};
  const trades=[t,{...t,entryAt:'2026-12-14T15:00Z',exitPrice:1,fees:null,tags:[]},{...t,exitAt:null},{...t,exitAt:'2026-12-15T05:30Z'}];
  const map=performanceMap(trades,day,30,'Europe/Skopje');
  assert.equal(map.total,-50);
  assert.deepEqual(map.cells.get('Tue00'),{result:50,count:1});
  assert.equal(map.cells.get('Mon16').result,-100);
  assert.equal(performanceMap(trades,day,0,'America/New_York','tag:Opening').cells.get('Mon18').result,49);
  assert.equal(performanceMap(trades,day,0,'UTC','checks').count,0);
});
