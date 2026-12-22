import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,rm,writeFile,symlink} from 'node:fs/promises';
import {readInternals,marketInternals} from '../server/market-internals.mjs';
import {normalizeInternals} from '../src/data/market-internals.mjs';

const snapshot={source:'QA Fixture',exchange:'NYSE',observedAt:'2026-12-10T15:00:00Z',sessionDate:'2026-12-10',
  authorized:true,mapped:true,delaySeconds:0,tick:0,add:-10,trin:1.01,
  breadth:{total:100,advancing:40,declining:50,unchanged:10,vwap:{covered:50,above:30},ema21:{covered:60,above:0},frame:'2m'}};
const now=Date.parse(snapshot.observedAt)+1000;
test('Only supplied exchange counts, with precise coverage, reference time and source',()=>{
  const data=normalizeInternals({...snapshot,additional:'redacted'},now);
  assert.deepEqual(data.breadth,snapshot.breadth);
  assert.equal(data.tick,0);
  assert.equal(data.add,-10);
  assert.equal(data.additional,undefined);
  assert.equal(data.status,'recent');
  assert.equal(normalizeInternals({...snapshot,delaySeconds:15},now).status,'delayed');
  assert.equal(normalizeInternals(snapshot,now+120000).status,'stale');
  assert.equal(normalizeInternals(snapshot,now+7*3600000).status,'closed');
  assert.equal(normalizeInternals({...snapshot,add:null},now).add,null);
  assert.throws(()=>normalizeInternals(snapshot,now+86400000));
  assert.throws(()=>normalizeInternals(snapshot,now-5000));
});
test('Missing rights, mapping, coverage, malformed times and inconsistent readings are rejected',()=>{
  for(const invalid of [{source:'a@b'},{exchange:'unknown'},{authorized:false},{mapped:undefined},{trin:0},
    {tick:1.1},{tick:'0'},{add:0},{tick:101},{observedAt:'2026-12-10T14:00:00Z'},{sessionDate:'2026-12-09'},
    {breadth:{...snapshot.breadth,total:110}},{breadth:{...snapshot.breadth,frame:undefined}},
    {breadth:{...snapshot.breadth,vwap:{above:30,covered:29}}},
    {breadth:null,add:null,tick:null,trin:null}])assert.throws(()=>normalizeInternals({...snapshot,...invalid},now));
});
test('Endpoint checks authentication and verb before reading, exposes no file details',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'desk-exchange-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'exchange.json'),link=path+'.linked';
  const url='/api/market/internals';
  for(const [req,expected] of [[{url},401],[{url,auth:{session:true},method:'POST'},405]]){
    await marketInternals(req,{writeHead:status=>assert.equal(status,expected),end:value=>assert.equal(value,'{}')});
  }
  assert.deepEqual(await readInternals(null,now),{status:'unconfigured'});
  assert.deepEqual(await readInternals(path,now),{status:'unavailable'});
  await writeFile(path,JSON.stringify(snapshot));
  assert.equal((await readInternals(path,now)).tick,0);
  await symlink(path,link);
  assert.deepEqual(await readInternals(link,now),{status:'unavailable'});
  await writeFile(path,' '.repeat(8200)+JSON.stringify(snapshot));
  assert.deepEqual(await readInternals(path,now),{status:'unavailable'});
});
