import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {gracefulServer} from '../server/shutdown.mjs';

test('drain stalled reads, protect pending writes and close once on repeated signals',async()=>{
  const server=createServer(),events=[];
  const allStarted=Promise.withResolvers(),done=Promise.withResolvers();
  let started=0;
  const close=gracefulServer(server,async(req,res)=>{
    if(++started===2)allStarted.resolve();
    if(req.method==='GET')return;
    await delay(160);
    events.push('write');
    res.end('saved');
  },async()=>events.push('cleanup'),{readMs:25,limitMs:2500,exit:done.resolve});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port;
  const read=fetch(url).catch(()=>null);
  const saved=fetch(url,{method:'PUT',body:'example'}).then(r=>r.text());
  await allStarted.promise;
  close();close();
  assert.equal(await done.promise,0);
  assert.equal(await read,null);
  assert.equal(await saved,'saved');
  assert.deepEqual(events,['write','cleanup']);
});
test('disconnected clients cannot trigger early teardown of a pending save',async()=>{
  const server=createServer(),events=[],done=Promise.withResolvers(),started=Promise.withResolvers();
  const close=gracefulServer(server,async(req,res)=>{
    started.resolve();
    res.destroy();
    await delay(80);
    events.push('committed');
  },async()=>events.push('cleanup'),{exit:done.resolve});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const request=fetch('http://127.0.0.1:'+server.address().port,{method:'POST'}).catch(()=>null);
  await started.promise;
  close();
  assert.equal(await done.promise,0);
  await request;
  assert.deepEqual(events,['committed','cleanup']);
});
