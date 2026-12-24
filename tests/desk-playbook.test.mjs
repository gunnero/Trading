import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCheck,reviewRules} from '../src/data/desk-playbook.mjs';
import {ruleCheck} from '../server/desk-reasoning.mjs';
import {createDeskContext} from '../server/desk-context.mjs';

const day='2026-11-27',at=Date.parse(day+'T15:00:00Z');
const put={symbol:'QQQ',expiry:day,strike:602,right:'P',at,mode:1,bid:1,ask:1.1,
  bidAt:at,askAt:at,volume:300,volumeAt:at,modelAt:at,delta:-.4};
const evidence={sources:[{id:'comparison'}],trackedComparison:[{...put,right:'C'},put],
  generatedAt:new Date(at).toISOString()};
const report=(rules,input=evidence)=>ruleCheck({rules},input,{includeManual:true});

test('newly supported phrases require explicit user approval and exceptions stay manual',()=>{
  const rules='Only trade puts\nAt most 2 bars since confirmation\nWithin 1.5 zone widths of the break edge\n'+
    'B delta below -0.3\nNever trade puts\nWithin 1 zone width of the break edge unless volatile';
  const before=report(rules);
  assert.equal(before.rows.length,0);
  assert.equal(before.summary.skipped,6);
  const {proposals,manual}=reviewRules(rules);
  assert.deepEqual(proposals.map(x=>x.check),[
    'Check side = put','Check age <= 2','Check distance <= 1.5','Check b delta < -0.3']);
  assert.equal(manual.length,2);
  const after=report(rules+'\nCheck B delta < -0.3');
  assert.equal(after.summary.matched,1);
  assert.equal(after.summary.skipped,5);
  assert.equal(after.rows[0].number,7);
  assert.equal(after.rows[0].record,1);
  assert.equal(after.rows[0].sourceId,'comparison');
  for(const invalid of ['Check side <= call','Check age = 2m','Check A distance < 1','Check spread < 3','Check direction > bullish']){
    assert.equal(parseCheck(invalid),null);
  }
});

test('incompatible explicit thresholds and categorical rules are flagged separately from observed conflicts',()=>{
  const rules='Check direction = bullish\n\nCheck direction = bearish\nCheck A volume > 300\nCheck B volume < 301\nCheck A volume < 301';
  const {summary,rows}=report(rules);
  assert.equal(summary.issues.length,2);
  assert.match(summary.issues[0],/Lines 1 and 3/);
  assert.match(summary.issues[1],/Lines 4 and 6/);
  assert.equal(summary.matched,2);
  assert.equal(summary.conflicts,1);
  assert.equal(summary.skipped,2);
  assert.equal(rows[2].result,'conflict');
  assert.deepEqual(reviewRules('Check A delta >= -0.4\nCheck A delta <= -0.40\nCheck B delta > 0').issues,[]);
  assert.equal(reviewRules('Check A spread >= 5%\nCheck A spread < 5%').issues.length,1);
});

test('no stale quote, absent slot, different session or disabled indicator becomes a trading conflict',()=>{
  const setup={marketKey:'QQQ',sessionDate:'2026-11-25',rules:{vwap:false}};
  const different=report('Check VWAP = aligned\nCheck B side = put',{...evidence,sources:[{id:'setups',rows:[{setup}]}]});
  assert.match(different.rows[0].detail,/disabled/);
  assert.match(different.rows[1].detail,/sessions differ/);
  assert.equal(different.summary.skipped,2);
  const stale=report('Check B side = put\nCheck volume > 1\nCheck D delta < 0',{...evidence,generatedAt:new Date(at+16000).toISOString()});
  assert.equal(stale.summary.skipped,3);
  assert.match(stale.rows[0].detail,/stale/);
  assert.match(stale.rows[1].detail,/slot/);
  assert.match(stale.rows[2].detail,/missing/);
});

test('actual break and retest observations remain separate from configured scan settings',async()=>{
  const lesson={id:'rules',rules:'  Check stage = confirmed\nCheck age < 1\nCheck distance <= 0.5\nCheck widths <= 0.5'};
  const context=price=>createDeskContext({
    lessons:()=>[lesson],now:()=>at,
    workspace:()=>({levelText:'LVLS '+day+'\nQQQ|4h|S 602-601\n',watchText:'###FUND,NASDAQ:QQQ',preferences:{setupInterval:'2m'}}),
    market:{setupHistory:async(symbol,timeframe,from)=>({symbol,timeframe,from,status:'ok',through:at/1000,
      quote:{sessionDate:day,price},bars:[0,1].map(i=>({end:at/1000-120*(1-i),closed:true,sessionDate:day,
        open:601.8,low:601.75,high:602.7,close:price,indicators:{ema9:602,ema21:601.85,vwap:601.8}}))})},
  })('Check my playbook for QQQ',{lessonId:lesson.id,chartView:{key:'QQQ',frame:'4h'}});
  const result=report(lesson.rules,await context(602.4));
  assert.deepEqual(result.rows.map(row=>row.result),['matched','matched','matched','conflict']);
  assert.match(result.rows[1].detail,/0 bars/);
  assert.match(result.rows[2].detail,/0.4 zone widths/);
  assert.match(result.rows[3].detail,/configured/);
  const waiting=report(lesson.rules,await context(601.95));
  assert.equal(waiting.rows[0].result,'conflict');
  assert.equal(waiting.rows[0].detail,'waiting-break');
  assert.equal(waiting.rows[1].result,'skipped');
});

test('unsupported checks and overflow remain visible with their original line numbers',()=>{
  const result=report(['Check invalid >= 1',...Array(19).fill('Check A side = call'),'Check B side = put','Check C side = call'].join('\n'));
  assert.equal(result.summary.matched,19);
  assert.equal(result.summary.skipped,3);
  assert.deepEqual(result.summary.manual.map(x=>x.number),[21,22]);
  assert.equal(result.limited,true);
  assert.equal(result.status,'partial');
});
