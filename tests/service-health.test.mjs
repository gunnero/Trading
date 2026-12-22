import assert from 'node:assert/strict';
import {test} from 'node:test';
import {EventEmitter} from 'node:events';
import {serviceHealth} from '../server/service-health.mjs';

test('service monitor bounds its window and excludes content and credentials',async()=>{
  const monitor=serviceHealth('.');
  for(let i=0;i<550;i++){
    const res=Object.assign(new EventEmitter(),{writableFinished:i!==2,statusCode:i===1?503:200});
    monitor.observe({url:'/api/private?account=example'},res);
    res.emit('close');
  }
  const result=await monitor.snapshot();
  assert.equal(result.completed,549);
  assert.equal(result.active,0);
  assert.equal(result.samples,512);
  assert.equal(result.failed,1);
  assert.equal(result.interrupted,1);
  assert.ok(result.disk.freeMiB>0);
  assert.doesNotMatch(JSON.stringify(result),/private|account|example/);
});
