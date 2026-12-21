import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupChecklist} from '../src/data/setup-checklist.mjs';
import {openAt,sampleChain} from './fixtures/chain.mjs';

const data=sampleChain(),leg={...data.contracts[8],volumeAt:openAt};
const setup={sessionDate:data.clock.today,levelDate:data.clock.today,fetchedAt:new Date(openAt).toISOString(),
  through:openAt/1000,stage:'indicator-conflict',breakAt:openAt/1000-120,confirmedAt:openAt/1000,
  direction:'bullish',evidence:{candleStage:'confirmed',quoteOnBreakSide:true},
  checks:[{name:'9 / 21 EMA',passed:true},{name:'Session VWAP',passed:false}]};
test('Checklist separates pattern evidence, indicators and selected option liquidity',()=>{
  const tones=(s,c=leg,t=openAt)=>setupChecklist(s,c,data.clock,t).map(i=>i.tone);
  assert.deepEqual(tones(setup),['pass','pass','pass','fail','pass','pass']);
  assert.deepEqual(tones({...setup,stage:'expired'}).slice(0,4),['fail','fail','pending','pending']);
  assert.ok(tones(setup,leg,openAt+125000).every(t=>t==='pending'));
  assert.deepEqual(tones(setup,{...leg,mode:2}).slice(4),['pending','pending']);
  assert.equal(tones({...setup,levelDate:'2026-11-30'})[0],'pending');
});
