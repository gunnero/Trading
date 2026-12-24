import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createInternalsEndpoint} from '../server/market-internals.mjs';
import {exchangeCheck,exchangeSummary} from '../src/data/provider-access.mjs';

test('Only an explicit authenticated market request changes indicator status and cached checks never start a stream',async()=>{
  let calls=0;
  const stream=createInternalsEndpoint({read(exchange){
    assert.equal(exchange,'NYSE');
    calls++;
    return {status:'denied',issues:{add:354,tick:354,trin:354},token:'private',history:[{source:'private'}]};
  }});
  const request={url:'/api/market/internals/ibkr?exchange=NYSE',method:'POST',headers:{'x-desk-internals':'stream'}};
  const response={writeHead(code){this.status=code},end(){}};
  await stream(request,response);
  assert.equal(response.status,401);
  assert.deepEqual(stream.observedAccess(),{});
  assert.equal(exchangeSummary(stream.observedAccess().NYSE).label,'Not checked');
  assert.equal(calls,0);
  await stream({...request,auth:{session:{}}},response);
  const statuses=stream.observedAccess();
  assert.deepEqual(statuses.NYSE.values,{add:'denied',tick:'denied',trin:'denied'});
  assert.equal(statuses.NASDAQ,undefined);
  assert.equal(statuses.NYSE.lastSuccess,null);
  assert.equal(exchangeSummary(statuses.NYSE).label,'Access denied');
  assert(!JSON.stringify(statuses).includes('private'));
  assert.equal(calls,1);
});

test('A previous success stays dated when access changes. Non-live, pending and ordinary TWS errors differ from permission errors',()=>{
  const at='2026-12-21T16:01:00Z',later='2026-12-21T16:02:00Z';
  const some=exchangeCheck({status:'receiving',point:{observedAt:at,tick:0},issues:{add:354,trin:'non-live'}},null,at);
  assert.equal(exchangeSummary(some).label,'Partial');
  assert.deepEqual(some.values,{add:'denied',tick:'observed',trin:'delayed'});
  const next=exchangeCheck({status:'denied',issues:{add:200,tick:200,trin:200}},some,later);
  assert.equal(next.state,'unavailable');
  assert.equal(next.lastSuccess,at);
  assert.equal(next.lastFailure,later);
  assert.equal(exchangeCheck({status:'closed'},next,later).state,'closed');
  assert.equal(exchangeCheck({status:'waiting'},next,later).state,'waiting');
});
