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

import {dailyRisk,riskLimits} from '../src/data/day-recap.mjs';
test('Daily risk preserves a prior loss breach after recovery, ignores invalid limits and withholds unknown fees',()=>{
  const limits={loss:100,closes:2};
  const t={firm:'Test',account:'A',entryAt:day+'T15:00Z',exitAt:day+'T15:20Z',fees:1,quantity:1,multiplier:100,entryPrice:2,exitPrice:1.01};
  const stats=recapResults(day,[t,{...t,exitAt:day+'T15:22Z',exitPrice:4}],[])[0].stats;
  assert.deepEqual(dailyRisk(stats,limits),{low:-100,hit:true,distance:199,closeLimit:true});
  assert.deepEqual(riskLimits({loss:-12,closes:1.3}),{loss:null,closes:null});
  assert.deepEqual(dailyRisk(recapResults(day,[{...t,fees:null}],[])[0].stats,limits),
    {low:null,hit:null,distance:null,closeLimit:false});
});

import {ruleGroups,ruleLimits,reminders} from '../src/data/day-recap.mjs';
test('Personal rules separate accounts, count distinct entries, and aggregate simultaneous exits',()=>{
  const base={firm:'Firm',account:'A',entryAt:new Date(openAt-60000).toISOString(),entryPrice:2,quantity:1,
    multiplier:100,fees:0,exitAt:new Date(openAt).toISOString(),exitPrice:1,position:'long',entryExecutionId:'a'};
  const rows=[base,{...base,exitPrice:2.5},{...base,entryExecutionId:'b',exitAt:new Date(openAt+60000).toISOString()},
    {...base,entryExecutionId:'c',exitAt:null},{...base,account:'B',fees:null}];
  const groups=ruleGroups(day,rows,[{...base,exitAt:null}]);
  const [a,b,sync]=groups.map(g=>g.stats);
  assert.equal(a.entries,3);
  assert.equal(a.streak,2);
  assert.equal(sync.entries,1);
  assert.equal(sync.closed,0);
  const limits={entries:3,streak:2,cooldown:10};
  assert.deepEqual(reminders(a,limits,openAt+120000),{entryLimit:true,streakLimit:true,minutes:9});
  assert.equal(reminders(a,limits,openAt+660000).minutes,0);
  assert.equal(b.streak,null);
  assert.equal(reminders(b,limits,openAt+120000).minutes,0);
  assert.equal(reminders(a,{cooldown:1440},openAt+15*3600000).minutes,0);
  assert.equal(ruleLimits({cooldown:-1}).cooldown,null);
});
