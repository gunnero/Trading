import test from 'node:test';
import assert from 'node:assert/strict';
import {setSessionToken} from '../src/auth-client.js';
import {marketRead} from '../src/market-read.js';

const url='/api/market/chart?symbol=QQQ&interval=2m';
function fixture(t){
  const calls=[];
  setSessionToken('first');
  t.after(()=>setSessionToken(null));
  t.mock.method(globalThis,'fetch',(url,{signal})=>new Promise((resolve,reject)=>{
    calls.push({signal,send:(status=200)=>resolve(Response.json({url},{status}))});
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
  }));
  return calls;
}
test('shared quote reader detaches independently and never reuses a completed snapshot',async t=>{
  const calls=fixture(t),a=new AbortController();
  const first=marketRead(url,a),next=marketRead(url);
  assert.equal(calls.length,1);
  a.abort();
  await assert.rejects(first,{name:'AbortError'});
  assert.equal(calls[0].signal.aborted,false);
  calls[0].send();
  assert.deepEqual(await next,{url});
  const fresh=marketRead(url);
  calls[1].send(503);
  await assert.rejects(fresh,/unavailable/);
  const retry=marketRead(url);
  calls[2].send();
  await retry;
});
test('last departure cancels upstream and replacements survive the old cleanup',async t=>{
  const calls=fixture(t),a=new AbortController();
  const old=marketRead(url,a);
  a.abort();
  await assert.rejects(old);
  assert.ok(calls[0].signal.aborted);
  const fresh=marketRead(url);
  await Promise.resolve();
  const also=marketRead(url);
  assert.equal(calls.length,2);
  calls[1].send();
  await Promise.all([fresh,also]);
});
test('snapshot identity includes login, symbol and interval and excludes selection and orders',async t=>{
  const calls=fixture(t);
  const old=marketRead(url);
  setSessionToken('second');
  const reads=[url,url.replace('QQQ','SPY'),url.replace('2m','5m'),'/api/options/pins?key=x'].map(path=>marketRead(path));
  assert.equal(calls.length,5);
  calls.forEach(c=>c.send());
  await assert.rejects(old,/Session/);
  await Promise.all(reads);
  for(const path of ['chain?select=1','orders?key=x'])await assert.rejects(marketRead('/api/options/'+path),/Unsupported/);
});
