import test from 'node:test';
import assert from 'node:assert/strict';
import {testRuntime} from '../scripts/qa-runtime.mjs';

test('Offline Desk without a snapshot monitor exits cleanly and can reopen its disposable stores', async()=>{
  const runtime=await testRuntime({authenticated:false});
  try{
    for(let attempt=0;attempt<2;attempt++){
      if(attempt)await runtime.start();
      const response=await fetch(runtime.url+'/api/auth/session');
      assert.equal(response.status,200);
      assert.equal((await response.json()).authenticated,false);
      assert.equal(await runtime.stop(),0);
    }
  }finally{await runtime.close();}
});
