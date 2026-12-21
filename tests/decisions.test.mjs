import test from 'node:test';
import assert from 'node:assert/strict';
import {decisions} from '../server/decisions.mjs';
import {deskRecord} from '../server/desk-record.mjs';
import {sampleChain,openAt} from './fixtures/chain.mjs';
import {decisionEvents} from '../src/data/decision-events.mjs';

test('timeline uses verified selections, matching dates and distinct broker executions',()=>{
  const day='2026-12-14',row=sampleChain().contracts[0];
  const log=decisions({store:deskRecord({},'test',[]),resolve:()=>row,now:()=>openAt});
  log.record(row.key);log.record(row.key);
  assert.equal(log.read(day).length,1);
  assert.match(log.read(day)[0].detail,/Bid/);
  assert.equal(log.read(day)[0].key,undefined);
  const t={entryAt:new Date(openAt+1000).toISOString(),entryExecutionId:'e',id:'t'};
  const events=decisionEvents(day,{trades:[t,t],matched:[{id:'t',matches:1}],selections:log.read(day),
    strategy:[{qualified:true,confirmedAt:openAt/1000-60},{qualified:true,confirmedAt:openAt/1000-86400}]});
  assert.deepEqual(events.map(e=>e.kind),['Setup','Selected','IBKR']);
  assert.match(events.at(-1).detail,/One prior plan/);
});

import {createOptionsChain} from '../server/options-chain.mjs';
import {DatabaseSync} from 'node:sqlite';
import {PassThrough} from 'node:stream';
test('selection recording only trusts current server contract identities',async t=>{
  const db=new DatabaseSync(':memory:'),row=sampleChain().contracts[8];
  const service=createOptionsChain({db,now:()=>openAt,feed:{close(){},resolve(key){
    if(key!==row.key)throw Object.assign(Error('Unknown'),{status:409});
    return row;
  }}});
  t.after(()=>{service.close();db.close();});
  async function call(key){
    const req=Object.assign(new PassThrough(),{url:'/api/desk/decisions?day=2026-12-14',method:key?'POST':'GET',headers:{'content-type':'application/json'}});
    req.end(JSON.stringify({key,symbol:'Wrong',bid:20}));
    const res={setHeader(){},end(raw){this.data=JSON.parse(raw);}};
    await service.middleware(req,res,assert.fail);
    return res;
  }
  assert.equal((await call('invalid')).statusCode,409);
  assert.equal((await call(row.key)).statusCode,200);
  const {selections}= (await call()).data;
  assert.equal(selections.length,1);
  assert.equal(selections[0].label,'SPY 702 Call · 2026-12-14');
  assert.ok(!selections[0].detail.includes('$20'));
});
