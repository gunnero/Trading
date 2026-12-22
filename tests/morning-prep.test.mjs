import {test} from 'node:test';
import assert from 'node:assert/strict';
import {morningSession,premarketChange,overnightNews} from '../src/data/morning-prep.mjs';
test('morning prep requires today’s premarket and the previous full session close',()=>{
  const now=Date.parse('2026-12-14T13:00:00Z'),day=morningSession(now);
  const quote={sessionDate:day.day,observedAt:now,sessionType:'pre',price:105,
    regularReference:{sessionDate:'2026-12-11',observedAt:'2026-12-11T21:00:00Z',price:100}};
  quote.observedAt=new Date(now).toISOString();
  const read=(patch={},time=now)=>premarketChange({status:'ok',quote:{...quote,...patch}},day,time);
  assert.equal(read().percent.toFixed(1),'5.0');
  assert.equal(read({},now+121000),null);
  assert.equal(read({sessionType:'regular'}),null);
  assert.equal(read({regularReference:{...quote.regularReference,sessionDate:'2026-12-10'}}),null);
  assert.equal(morningSession(Date.parse('2026-12-24T18:01Z')).day,'2026-12-28');
});

test('overnight headlines cover Friday close to Monday open without lookahead',()=>{
  const now=Date.parse('2026-12-14T15:00:00Z'),day=morningSession(now);
  const data=['2026-12-11T20:59Z','2026-12-11T21:00Z','2026-12-13T14:00Z','2026-12-14T14:30Z','2026-12-14T14:31Z']
    .map((publishedAt,i)=>({title:String(i),publishedAt,url:'https://example.org/'}));
  assert.deepEqual(overnightNews(data,day,now).items.map(x=>x.title),['2','1']);
  assert.deepEqual(overnightNews(data,day,Date.parse('2026-12-13T10:00Z')).items.map(x=>x.title),['1']);
  assert.equal(overnightNews(data,null,now),null);
});
