import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyFigures,ruleCheck} from '../server/desk-reasoning.mjs';

const expiry='2026-11-27', at=Date.parse(expiry+'T15:00:00Z');
const first={key:'a',symbol:'QQQ',strike:602,right:'C',expiry,at,mode:1,premiumFrame:'2m',
  bid:1,ask:1.1,bidAt:at,askAt:at,iv:.2,delta:.45,modelAt:at,volume:1200,volumeAt:at,oi:300,oiAt:at};
const second={...first,key:'b',strike:603,bid:.8,ask:.9,iv:.22,volume:800};
const comparison={sources:[],trackedComparison:[first,second]};
const results=(text,evidence=comparison)=>verifyFigures(text,evidence).map(check=>check.passed);

test('comparison checks preserve leg identity, sign and percentage-point units',()=>{
  const checks=verifyFigures('Contract A midpoint = $1.05, B midpoint = 0.85. A minus B midpoint = 0.20. A minus B IV = −2 pp. B minus A spread = 2.24 percentage points. A volume = 1,200. B volume/OI = 2.67×.',comparison);
  assert.equal(checks.length,7);
  assert.ok(checks.every(c=>c.passed&&c.sourceId==='comparison'));
  assert.deepEqual(results('A midpoint = .85. B minus A midpoint = 0.20. A minus B IV = -2%. C bid = 1.00. Ask = 1.10. A spread = 0.10×.'),Array(6).fill(false));
  assert.deepEqual(results('A IV = 20%. B IV = 22%. B minus A IV = 2 pp. B volume = 800.',{trackedComparison:[first,{...second,modelAt:at-20000,volumeAt:at-400000}]}),[true,false,false,false]);
  assert.deepEqual(results('A bid = 1.00.',{sources:[{id:'comparison'}]}),[false]);
});

test('completed candles require a unique matching symbol and interval and do not borrow contract volume',()=>{
  const candles=[{status:'completed',open:100,close:105,high:106,low:99,volume:3500},{status:'unconfirmed',close:107}];
  const evidence={...comparison,chartSnapshots:[{id:'a',symbol:'QQQ',timeframe:'2m',candles},{id:'b',symbol:'QQQ',timeframe:'5m',candles}]};
  assert.deepEqual(results('QQQ 2m latest completed candle volume = 3,500. QQQ 5m last closed bar range = 7. QQQ 2m latest completed candle open to close = 5%.',evidence),[true,true,true]);
  assert.deepEqual(results('QQQ latest completed candle close = 105. QQQ 2m latest completed candle close = 107. SPY 5m last closed bar range = 7.',evidence),[false,false,false]);
});

test('explicit playbook checks distinguish thresholds, configured rules, stale facts and mixed scopes',()=>{
  const rules=['window <= 12','fresh ≤ 2','A volume >= 1000','B volume >= 1000','volume >= 1000','A volume/oi >= 4','A IV <= 20%','A delta >= 0.5','C oi >= 10','B stage = confirmed','A invalid >= 10'].map(s=>'Check '+s).join('\n');
  const row={setup:{marketKey:'QQQ',stage:'confirmed',rules:{window:12,fresh:3}}};
  const report=rows=>ruleCheck({rules},{...comparison,sources:[{id:'setups',rows}]}).rows.map(x=>x.title.split(' · ')[0]);
  assert.deepEqual(report([row]),['Match','Conflict','Match','Conflict','Unavailable','Match','Match','Conflict','Unavailable','Unrecognized','Unrecognized']);
  assert.equal(report([row,row])[0],'Unavailable');
  assert.equal(report([{setup:{marketKey:'SPY'}}])[2],'Unavailable');
});
