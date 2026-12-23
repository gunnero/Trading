import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PassThrough} from 'node:stream';
import {EventEmitter} from 'node:events';
import {alertSource,contractAlerts} from '../server/contract-alerts.mjs';
import {deskRecord} from '../server/desk-record.mjs';
import {openAt,sampleChain} from './fixtures/chain.mjs';

test('Independent alerts follow verified IDs across restarts and only fire once on fresh live quotes',t=>{
  const dir=mkdtempSync(join(tmpdir(),'desk-alerts-'));
  const db=new DatabaseSync(join(dir,'test.db'));
  let at=openAt,ids=[],ticks={};
  const row={...sampleChain().contracts[8],id:5544};
  const source={enabled:true,read:list=>{ids=list;return ticks;},close(){}};
  const make=()=>contractAlerts({store:deskRecord(db,'alerts',{rules:[]}),now:()=>at,source,
    resolve:key=>{assert.equal(key,row.key);return row;}});
  let alerts=make();
  t.after(()=>{alerts.close();db.close();rmSync(dir,{recursive:true});});
  const input={action:'add',key:row.key,field:'bid',above:true,target:4,conId:99};
  assert.throws(()=>alerts.change({...input,target:-1}));
  const [a]=alerts.change(input).rules;
  assert.deepEqual(ids,[5544]);
  assert.throws(()=>alerts.change(input));
  alerts.close();alerts=make();
  for(const patch of [{mode:3},{mode:2},{issue:101},{askAt:at-16000},{cached:true},{bid:9}]){
    ticks={5544:{...row,...patch}};alerts.tick();
    assert.equal(alerts.read().rules[0].hit,undefined);
  }
  ticks={5544:row};alerts.tick();at+=5000;alerts.tick();
  assert.deepEqual(ids,[]);
  assert.equal(alerts.read().rules[0].hit.at,openAt);
  assert.equal(alerts.read().rules[0].hit.value,row.bid);
  assert.equal(alerts.change({action:'remove',id:a.id}).rules.length,0);
  assert.equal(alerts.read().history[0].hit.value,row.bid);
  ticks={};
  const [again]=alerts.change({action:'rearm',id:a.id}).rules;
  assert.notEqual(again.id,a.id);
  assert.throws(()=>alerts.change({action:'rearm',id:a.id}));
  alerts.change({action:'remove',id:again.id});
  alerts.change({...input,field:'ask',target:99});at+=86400000;alerts.tick();
  assert.equal(alerts.read().rules.length,0);
  assert.equal(alerts.read().archive.length,1);
  assert.equal(alerts.read().archive[0].conId,undefined);
  assert.equal(alerts.read().history[0].hit.value,row.bid);
  alerts.close();alerts=make();
  assert.equal(alerts.read().archive[0].target,99);
  assert.throws(()=>alerts.change({action:'rearm',id:a.id}));
  assert.deepEqual(ids,[]);
});

test('Dedicated quote worker drops superseded requests and stops when no rules are active',()=>{
  const child=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stdin:new PassThrough(),kill(){this.stopped=true;}});
  const feed=alertSource({python:'/example',port:4001,clientId:77,now:()=>openAt,launch:()=>child});
  feed.read([55]);
  assert.deepEqual(JSON.parse(child.stdin.read()).alerts,[55]);
  const quote={55:{bid:2}};
  child.stdout.write(JSON.stringify({selection:'55',quotes:quote})+'\n');
  assert.deepEqual(feed.read([55]),quote);
  assert.deepEqual(feed.read([66]),{});
  child.stdout.write(JSON.stringify({selection:'55',quotes:quote})+'\n');
  assert.deepEqual(feed.read([66]),{});
  feed.read([]);assert.equal(child.stopped,true);feed.close();
});

import {pinQuotes} from '../server/pin-quotes.mjs';
test('verified pins share the bounded worker, yield to alerts, expire and hide broker IDs',()=>{
  const row={...sampleChain().contracts[8],id:55};
  let time=openAt;
  const pins=pinQuotes({store:deskRecord({},'pins',[]),resolve:()=>row,now:()=>time,listed:()=>true});
  assert.equal(pins.read([row.key]).pins[0].reason,'Open to verify');
  pins.register(row.key);
  pins.read([row.key]);
  const ids=new Set(Array.from({length:12},(_,i)=>i));
  pins.allocate(ids,time)({},true);
  assert.equal(ids.size,12);
  assert.equal(pins.read([row.key]).pins[0].reason,'At capacity');
  ids.clear();
  pins.allocate(ids,time)({55:row},true);
  const [quote]=pins.read([row.key]).pins;
  assert.equal(quote.bid,row.bid);
  assert.equal(quote.id,undefined);
  assert.deepEqual([...ids],[55]);
  time+=13000;
  ids.clear();
  pins.allocate(ids,time)({},true);
  assert.equal(ids.size,0);
});

test('plan alerts use only saved terms, correct side of the spread and matching direction',t=>{
  const leg={...sampleChain().contracts[8],conId:77,id:'verified',entry:4,stop:3,target:5,side:'long'};
  const alerts=contractAlerts({store:deskRecord({},'plans',{rules:[]}),now:()=>openAt,
    source:{enabled:true,read:()=>({}),close(){}},findPlan:id=>id===leg.id?leg:null});
  t.after(()=>alerts.close());
  const add=level=>alerts.change({action:'plan',id:'verified',level,target:99}).rules.at(-1);
  for(const [level,field,above] of [['entry','ask',false],['stop','bid',false],['target','bid',true]]){
    const r=add(level);
    assert.deepEqual([r.field,r.above,r.target,r.conId],[field,above,leg[level],undefined]);
    assert.throws(()=>add(level));
  }
  Object.assign(leg,{side:'short',stop:5,target:3});
  assert.equal(add('entry').above,true);
  assert.equal(add('stop').field,'ask');
  assert.equal(add('target').above,false);
  assert.throws(()=>add('unknown'));
});

test('central controls pause and edit verified rules without accepting replacement contract metadata',t=>{
  let ids=[];
  const row={...sampleChain().contracts[8],id:5544};
  const alerts=contractAlerts({store:deskRecord({},'alerts',{rules:[]}),now:()=>openAt,resolve:()=>row,
    source:{enabled:true,read:list=>{ids=list;return {};},close(){}}});
  t.after(()=>alerts.close());
  const add=target=>alerts.change({action:'add',key:row.key,field:'bid',above:true,target});
  const {id}=add(1).rules[0];
  const result=alerts.change({action:'pause',id});
  assert.equal(result.rules[0].state,'Paused by owner');
  assert.deepEqual(ids,[]);
  add(2);
  assert.throws(()=>alerts.change({action:'edit',id,target:2}));
  assert.throws(()=>alerts.change({action:'edit',id,target:-1}));
  const edited=alerts.change({action:'edit',id,target:3,field:'ask',key:'replacement',conId:1000}).rules[0];
  assert.equal(edited.paused,true);
  assert.equal(edited.field,'bid');
  assert.equal(edited.key,row.key);
  assert.equal(edited.target,3);
  assert.throws(()=>alerts.change({action:'resume',id}));
  assert.equal(alerts.change({action:'resume',id:edited.id}).rules[0].paused,false);
  assert.deepEqual(ids,[5544]);
});

test('inbox choices use verified identities only and editing never overrides saved plan levels',t=>{
  const leg={...sampleChain().contracts[0],id:94};
  const active={...sampleChain().contracts[1],id:95};
  const pins={historyLeg:key=>key===leg.key?leg:null,allocate:()=>()=>{}};
  const source={enabled:true,read:()=>({}),close(){}};
  const book=contractAlerts({store:deskRecord({},'rules',{rules:[]}),now:()=>openAt,pins,source,
    findPlan:()=>({...active,id:'plan-id',conId:active.id,side:'long',stop:2.1}),
    resolve:key=>{if(key!==active.key)throw Error('Inactive');return active;}});
  t.after(()=>book.close());
  const {choices}=book.choices([active.key,'stale'],[leg.key,'unknown']);
  assert.equal(choices.length,2);
  assert.equal(choices[0].pin,true);
  assert.deepEqual(Object.keys(choices[0]).sort(),['expiry','key','listing','pin','right','strike','symbol']);
  assert.throws(()=>book.choices([],Array(9).fill('x')));
  const input={action:'add',field:'bid',above:false,target:4,key:leg.key,pin:true};
  assert.throws(()=>book.change({...input,key:'invalid'}));
  const [a]=book.change(input).rules;
  assert.equal(a.key,leg.key);
  assert.throws(()=>book.change({...input,action:'condition',field:'unsupported',id:a.id}));
  assert.throws(()=>book.change({...input,action:'condition',above:1,id:a.id}));
  const [edited]=book.change({action:'condition',field:'spread',above:true,id:a.id,target:3}).rules;
  assert.equal(edited.field,'spread');
  assert.equal(edited.above,true);
  assert.notEqual(edited.id,a.id);
  assert.throws(()=>book.change({...input,action:'condition',id:a.id}));
  const plan=book.change({action:'plan',level:'stop',id:'plan-id'}).rules.at(-1);
  assert.throws(()=>book.change({action:'condition',id:plan.id,field:'ask',target:1}));
});
