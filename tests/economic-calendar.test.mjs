import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarRows,calendarDays,impactMatches,supplied,releaseCountdown} from '../src/data/economic-calendar.mjs';
import {nextHighImpact} from '../src/data/calendar.mjs';
import {defaultRelease, macroReleases, playbookZones, releaseReaction} from '../src/data/event-playbook.mjs';
const range={from:'2026-10-25',to:'2026-10-31'},now=Date.parse('2026-10-29T22:37:00Z');
test('range and upcoming filters keep source civil dates, date-only events, zero actuals and order',()=>{
 const rows=[{id:1,title:'After midnight locally',date:'2026-10-29T23:30:00Z',calendarDate:'2026-10-29',actual:0},{id:2,title:'Past',date:'2026-10-28T12:00:00Z'},{id:3,title:'Tentative',calendarDate:'2026-10-30'},{id:4,title:'Other range',calendarDate:'2026-11-02'}];
 assert.deepEqual(calendarRows(rows,range,now,true).map(e=>e.id),[1,3]);assert.equal(supplied(0),true);assert.equal(supplied(''),false);assert.equal(supplied(null),false);
});
test('weekday view retains weekends containing holiday events and the current weekend day',()=>{
 assert.deepEqual(calendarDays(range,[], '2026-10-29'),['2026-10-26','2026-10-27','2026-10-28','2026-10-29','2026-10-30']);
 assert.ok(calendarDays(range,[{calendarDate:'2026-10-25'}],'2026-10-31').includes('2026-10-25'));assert.ok(calendarDays(range,[],'2026-10-31').includes('2026-10-31'));
});
test('high + medium and exclusive filters do not relabel source impact',()=>{
 const events=['High','Medium','Low','Holiday','Other'].map(impact=>({impact}));
 assert.deepEqual(events.filter(e=>impactMatches(e,'important')).map(e=>e.impact),['High','Medium']);assert.equal(events.filter(e=>impactMatches(e,'all')).length,5);assert.deepEqual(events.filter(e=>impactMatches(e,'Holiday')),[{impact:'Holiday'}]);
});
test('countdown rolls forward without promoting cancelled or untimed events',()=>{
 const events=[{id:1,impact:'High',date:'2026-10-29T22:38:00Z',status:'cancelled'},{id:2,impact:'High',calendarDate:'2026-10-30'},{id:3,impact:'High',date:'2026-11-02T15:00:00Z'}];
 assert.equal(nextHighImpact(events,now).id,3);assert.equal(nextHighImpact(events,Date.parse('2026-11-02T15:01:00Z')),null);assert.equal(releaseCountdown('2026-11-02T15:00:00Z',now),'in 3d 16h');assert.equal(releaseCountdown('2026-10-29T22:37:01Z',now),'in 1m');
});

test('macro playbook groups related releases and preserves untimed and estimated entries', () => {
  const day = '2026-12-10', date = day + 'T13:30:00Z';
  const row = (title, extra) => ({title, country: 'US', date, ...extra});
  const releases = macroReleases([
    row('CPI m/m', {actual: '0.0%'}), row('Core CPI y/y'),
    row('CPI y/y', {date: null, calendarDate: day, forecast: '3.0%'}),
    row('Federal Funds Rate', {date: day + 'T19:00:00Z'}),
    row('FOMC Statement', {date: day + 'T19:00:00Z'}),
    row('FOMC Press Conference', {date: day + 'T19:30:00Z', status: 'estimated'}),
    row('FOMC Meeting Minutes'), row('CPI q/q', {country: 'NZ'}), row('Producer Price Index'),
    row('Core CPI m/m', {date: '2026-12-11T13:30:00Z', status: 'cancelled'}),
    row('Consumer Price Index', {date: null, calendarDate: '2026-12-15'}),
  ], day, '2026-12-20');
  assert.deepEqual(releases.map(({label, rows, estimated}) => [label, rows.length, estimated]), [
    ['CPI', 3, false], ['FOMC decision', 2, false], ['FOMC press conference', 1, true], ['CPI', 1, false],
  ]);
  assert.equal(releases.at(-1).at, null);
  assert.equal(defaultRelease(releases, day, Date.parse(day + 'T14:00Z')).label, 'FOMC decision');
  assert.equal(defaultRelease(releases, '2026-12-11', Date.parse('2026-12-11T14:00Z')).day, '2026-12-15');
});

test('playbook selects nearby supply and demand only from the matching ETF level date', () => {
  const day = '2026-12-10';
  const zones = [{type:'S',low:605,high:607}, {type:'S',low:601,high:602}, {type:'D',low:596,high:598}, {type:'G',low:599,high:601}];
  const instrument = {sourceDate:day, zones};
  assert.deepEqual(playbookZones(instrument,day,600), {supply:zones[1], demand:zones[2]});
  for (const [item, price] of [[{...instrument,sourceDate:'2026-12-09'},600], [{...instrument,futures:true},600], [instrument,undefined]]) {
    assert.deepEqual(playbookZones(item,day,price), {supply:null,demand:null});
  }
});

test('release reaction requires the exact prior close and consecutive completed bars in one session', () => {
  const day = '2026-12-10', at = Date.parse(day + 'T13:30Z'), second = at / 1000;
  const bar = (offset, price, extra) => ({timestamp:second+offset, end:second+offset+300, sessionDate:day, complete:true,
    sessionType:'pre', ohlc:[price,price,price,price], ...extra});
  const candles = [bar(-300,600), bar(0,603), bar(300,605), bar(600,606)];
  const history = {symbol:'SPY', timeframe:'5m', from:day, to:day, status:'ok', observedThrough:second+900, candles};
  const release = {day, at, estimated:false};
  const reading = releaseReaction(history, 'SPY', release);
  assert.equal(reading.marker.timestamp, second);
  assert.equal(reading.previous, 600);
  assert.equal(reading.after5.toFixed(2), '0.50');
  assert.equal(reading.after15.toFixed(2), '1.00');
  assert.equal(reading.gap, false);
  const missing = releaseReaction({...history, candles:candles.filter((_,i)=>i!==2)},'SPY',release);
  assert.equal(missing.after15, null);
  assert.equal(missing.gap, true);
  assert.equal(releaseReaction({...history, observedThrough:second+899},'SPY',release).after15, null);
  assert.equal(releaseReaction({...history, candles:[bar(-300,600), bar(0,603,{sessionType:'regular'}), ...candles.slice(2)]},'SPY',release).after5, null);
  assert.equal(releaseReaction({...history, candles:candles.slice(1)},'SPY',release).after5, null);
  assert.equal(releaseReaction(history,'QQQ',release), null);
  assert.equal(releaseReaction(history,'SPY',{...release,estimated:true}), null);
});
