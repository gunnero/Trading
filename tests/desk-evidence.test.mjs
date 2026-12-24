import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ruleCheck,verifyFigures} from '../server/desk-reasoning.mjs';
import {reviewRules,parseCheck} from '../src/data/desk-playbook.mjs';
import {figureCoverage} from '../src/data/desk-coverage.mjs';
import {microphoneIssue,recordVoice} from '../src/data/desk-microphone.mjs';

const expiry='2026-11-27',at=Date.parse(expiry+'T15:00:00Z');
const leg={key:'a',symbol:'QQQ',strike:602,right:'C',expiry,at,mode:1,premiumFrame:'2m',
  bid:1,ask:1.1,bidAt:at,askAt:at,iv:.2,delta:.45,modelAt:at,volume:1200,volumeAt:at,oi:300,oiAt:at};
const comparison={sources:[{id:'comparison',rows:[{title:'A'},{title:'B'}]}],trackedComparison:[leg,{...leg,key:'b',strike:603,bid:.8,ask:.9}]};

test('a check applies to its actual occurrence and preserves the supporting records',()=>{
  const text='A minus B midpoint = 0.20. The next value may be 0.20. A volume = 1,200.';
  const figureChecks=verifyFigures(text,comparison);
  const {matched,unverified}=figureCoverage({text,figureChecks});
  assert.equal(matched.length,2);
  assert.deepEqual(matched.map(x=>x.records),[[0,1],[0]]);
  assert.equal(unverified.length,1);
  assert.equal(unverified[0].start,text.lastIndexOf('0.20'));
  assert.equal(figureCoverage({text,checked:['midpoint']}).matched.length,0);
  for(const invalid of ['A volume = 1200K','A volume = 1200e4','A volume = 1,200.0.1']){
    assert.equal(verifyFigures(invalid,comparison)[0].passed,false);
  }
});

test('scenario results are recomputed from a named midpoint, with the assumed move still unverified',()=>{
  const text='A midpoint after +10% = $1.155. B midpoint after −20% = $0.68.';
  const figureChecks=verifyFigures(text,comparison);
  assert.deepEqual(figureChecks.map(x=>[x.scenario,x.passed]),[[true,true],[true,true]]);
  assert.deepEqual(figureCoverage({text,figureChecks}).unverified.map(x=>x.value),['+10','−20']);
  for(const invalid of ['B midpoint after +10% = $1.155','midpoint after +10% = 1.155','A midpoint after -101% = 0.00']){
    assert.equal(verifyFigures(invalid,comparison)[0].passed,false);
  }
  assert.equal(verifyFigures('midpoint after +10% = 1.155',{trackedContract:leg,contractDelta:{reason:'missing'}})[0].passed,false);
});

test('quote changes require dated observation records, unique symbols and percentage-point units',()=>{
  const rows=[{observation:{symbol:'QQQ',price:600,changePercent:1.7}},{observation:{symbol:'SPY',price:550,changePercent:-.3}},{title:'No observation'}];
  const evidence={sources:[{id:'quotes',rows}]};
  const result=verifyFigures('QQQ quote = $600.00. SPY quote change = -0.30%. QQQ minus SPY quote change = 2.00 pp. SPY minus QQQ quote = -50.',evidence);
  assert.deepEqual(result.map(x=>x.passed&&x.records),[[0],[1],[0,1],[1,0]]);
  for(const invalid of ['QQQ minus SPY quote change = 2%','SPY quote change = -0.3 pp','TSLA quote = 100','SPY quote = 550%']){
    assert.equal(verifyFigures(invalid,evidence)[0].passed,false);
  }
  rows.push(rows[0]);
  assert.equal(verifyFigures('QQQ quote = 600.',evidence)[0].passed,false);
});

test('free-text suggestions need approval, preserve manual conditions and use the same grammar as the server',()=>{
  const prose=['Use a 2 minute chart.','Wait for a confirmed retest.','EMA 9/21 must align.',
    'Require at least 2 confirmation closes','Contract A volume at least 1,000','Spread no more than 5%',
    'Never take bullish setups','Avoid choppy markets','Spread at most 5% except on Friday','Volume at least 1,00'].join('\n');
  assert.equal(ruleCheck({rules:prose},comparison),null);
  const {proposals,manual}=reviewRules(prose);
  assert.deepEqual(proposals.map(x=>x.check),['Check frame = 2m','Check stage = confirmed','Check ema = aligned','Check closes >= 2','Check a volume >= 1000','Check spread <= 5%']);
  assert.ok(proposals.every(x=>parseCheck(x.check)));
  assert.equal(manual.length,4);
  const approved=prose+'\nCheck A volume ≥ 1000';
  assert.equal(reviewRules(approved).proposals.length,5);
  assert.equal(ruleCheck({rules:approved},comparison).rows[0].title,'Match · a volume >= 1000');
});

function fakeBrowser(){
  let stops=0,requests=0;
  const stream={getTracks:()=>[{stop(){stops++;}}]};
  const browser={isSecureContext:true,document:{featurePolicy:{allowsFeature:()=>true}},
    navigator:{mediaDevices:{getUserMedia:async options=>{
      assert.deepEqual(options,{audio:true,video:false});requests++;
      return stream;
    }}},
    MediaRecorder:class{
      start(){this.state='recording';}
      stop(){this.state='inactive';queueMicrotask(()=>{
        this.ondataavailable({data:new Blob(['test'],{type:'audio/webm'})});
        this.onstop();
      });}
    }};
  return {browser,calls:()=>[requests,stops]};
}
const next=()=>new Promise(resolve=>setImmediate(resolve));

test('recording respects the host policy and denial, with no device prompt on a blocked host',async()=>{
  const {browser,calls}=fakeBrowser();
  const messages=[];
  const sink={failed:msg=>messages.push(msg)};
  browser.document.featurePolicy.allowsFeature=()=>false;
  assert.match(microphoneIssue(browser),/blocks/);
  assert.equal(recordVoice(browser,sink),null);
  assert.deepEqual(calls(),[0,0]);
  browser.document.featurePolicy.allowsFeature=()=>true;
  browser.navigator.mediaDevices.getUserMedia=async()=>{throw Object.assign(Error(),{name:'NotAllowedError'});};
  recordVoice(browser,sink);
  await next();
  assert.match(messages[1],/denied/);
  browser.navigator.mediaDevices.getUserMedia=()=>{throw Error('device unavailable');};
  assert.equal(recordVoice(browser,sink),null);
  assert.match(messages[2],/Recording failed/);
});

test('recording releases the track and returns only a local blob, discarding pending or cancelled clips',async()=>{
  for(const mode of ['stop','cancel','pending']){
    const {browser,calls}=fakeBrowser(),clips=[];
    const api=recordVoice(browser,{started(){},complete:clip=>clips.push(clip),failed:assert.fail});
    if(mode!=='pending')await next();
    if(mode==='stop')api.stop();else api.cancel();
    await next();
    assert.deepEqual(calls(),[1,1]);
    assert.equal(clips.length,mode==='stop'?1:0);
    if(clips.length)assert.equal(await clips[0].text(),'test');
  }
});
