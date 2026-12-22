import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeLevelSheets} from '../src/data/market.js';
import {levelWarnings} from '../src/data/level-warnings.mjs';
test('Import warnings retain intentional zones and cover reversed duplicates, nesting, edge contact and future dates',()=>{
  const text='LVLS 2026-11-04\nQQQ|1hR|D 10-15|D 15-10|S 11-12|G 10-9';
  const merged=mergeLevelSheets('LVLS 2026-11-03\nSPY|1HR|D 10-15',text);
  const warnings=levelWarnings(text,merged,Date.parse('2026-11-04T01:00Z'));
  assert.deepEqual(warnings.map(w=>w.split(' ')[0]),['Future','QQQ','QQQ','QQQ']);
  assert.match(warnings[1],/duplicate/);assert.match(warnings[2],/overlaps/);assert.match(warnings[3],/touches/);
  assert.equal(merged.added[0].zones.length,3);
});
