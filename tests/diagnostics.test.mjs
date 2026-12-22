import test from 'node:test';
import assert from 'node:assert/strict';
import {diagnostics} from '../src/data/diagnostics.mjs';

test('export uses only fixed labels, known build shapes and numeric aggregates',()=>{
  const privateText='private-example';
  const result=diagnostics({build:'/api/'+privateText,agent:'Safari/123 '+privateText,online:true,
    navigation:{name:privateText,loadEventEnd:12.6},info:{account:privateText,completed:42,
      disk:{name:privateText,freeMiB:456},p95Ms:privateText,failed:{token:privateText},interrupted:-1}});
  assert.equal(result.browser,'WebKit');
  assert.equal(result.loadMs,13);
  assert.equal(result.server.storageFreeMiB,456);
  assert.equal(result.server.completed,42);
  assert.equal(result.server.interrupted,null);
  assert.equal(result.build,null);
  assert.doesNotMatch(JSON.stringify(result),/private-example/);
});
