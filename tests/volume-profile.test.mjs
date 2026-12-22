import {test} from 'node:test';
import assert from 'node:assert/strict';
import {volumeProfile} from '../src/data/volume-profile.mjs';

test('volume bins preserve total shares, including flat prices and the upper edge',()=>{
  const row={volume:4,ohlc:[10,10,10,10]};
  const mixed=volumeProfile([row,{volume:12,ohlc:[11,11,11,11]}]);
  assert.equal(mixed.bins.reduce((sum,bin)=>sum+bin.volume,0),16);
  assert.equal(mixed.bins[0].volume,12);
  assert.equal(mixed.peak,12);
  assert.equal(volumeProfile([row]).bins.length,1);
  assert.equal(volumeProfile([{...row,volume:null},row]),null);
  assert.equal(volumeProfile([{...row,volume:0}]),null);
});
