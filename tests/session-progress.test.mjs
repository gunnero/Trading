import {test} from 'node:test';
import assert from 'node:assert/strict';
import {marketSession} from '../src/data/market-session.mjs';
import {sessionProgress} from '../src/data/session-progress.mjs';

const progress=at=>sessionProgress(marketSession(at));
test('opening range covers the first 30 minutes and power hour follows the scheduled close',()=>{
  assert.equal(progress('2026-12-14T14:29Z').active,0);
  assert.equal(progress('2026-12-14T14:30Z').active,1);
  assert.equal(progress('2026-12-14T15:00Z').active,2);
  assert.equal(progress('2026-12-14T20:00Z').active,3);
  assert.equal(progress('2026-11-27T17:00Z').active,3);
  assert.equal(progress('2026-11-27T18:00Z').percent,100);
  assert.equal(progress('2026-11-27T20:00Z').milestones[4][0],'Early close');
  assert.equal(progress('2026-12-25T15:00Z'),null);
  assert.equal(progress('2026-12-14T08:59Z'),null);
});
