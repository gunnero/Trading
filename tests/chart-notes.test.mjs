import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chartNotes} from '../src/data/chart-notes.mjs';
const date='2026-12-14',start=Date.parse(date+'T14:30:00Z')/1000;
const candles=Array.from({length:13},(_,i)=>({date,timestamp:start+i*120,ohlc:[1,2,1,3],volume:i===10?20:10}));
const setup={key:'QQQ',provider:'IBKR',timeframe:'2m',sessionDate:date,breakAt:start+120,breakClose:2,
  confirmedAt:start+480,confirmClose:2,stage:'invalidated',quote:{observedAt:new Date((start+1500)*1000).toISOString()}};
const marks=(s,through=1560)=>chartNotes(candles,'2m','QQQ','IBKR',s,new Date((start+through)*1000).toISOString()).map(n=>[n.index,n.label]);
test('align closed bars, unusual volume and quote invalidation to exact timestamps',()=>{
  assert.deepEqual(marks(setup),[[0,'B'],[3,'R'],[10,'V'],[12,'X']]);
  assert.deepEqual(marks(setup,475),[[0,'B']]);
  for(const other of [{key:'SPY'},{provider:'Yahoo Finance'},{timeframe:'5m'},{sessionDate:'2026-12-11'}])
    assert.deepEqual(marks({...setup,...other}),[[10,'V']]);
  assert.deepEqual(marks({...setup,breakClose:1},475),[]);
});
