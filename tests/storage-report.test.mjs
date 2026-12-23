import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,symlinkSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {storageReport,retentionUpdate} from '../server/storage-report.mjs';
import {executionReview} from '../server/execution-review.mjs';
import {createDeskMemory} from '../server/desk-memory.mjs';
import {openAt,sampleChain} from './fixtures/chain.mjs';

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'storage-test-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return root;
}

test('storage totals split history, chart images, attachments and caches without disclosing any contents',async t=>{
  const directory=fixture(t),cache=join(directory,'test-cache'),execution=join(cache,'execution-review');
  const add=(name,n)=>writeFileSync(join(directory,name),Buffer.alloc(n));
  for(const dir of ['records-journal','records-costs','journal-charts','unrelated','backups','test-cache','test-cache/execution-review']){
    mkdirSync(join(directory,dir));
  }
  for(const [name,size] of Object.entries({
    'auth.sqlite':10,'portfolio.sqlite-shm':3,'workspace.sqlite-wal':4,'chain-observations.sqlite':38,
    'auth.key':180,'owner-setup.json':999,'account-backup.json':123,'backups/auth.sqlite':912,
    'records-journal/index.json':5,'scan-rules.json':7,'journal-charts/secret.png':77,
    'records-costs/01234567-0123-4567-abcd-012345678901':33,'unrelated/extra.json':78,
    'test-cache/market-data.json':12,'test-cache/ignore-me.json':19,'nbrm-history-2026-11.json':4,
    'test-cache/execution-review/12345.jsonl':6,'test-cache/execution-review/12346-1d.jsonl':4
  }))add(name,size);
  symlinkSync(join(directory,'auth.key'),join(directory,'journal-charts','linked.png'));
  symlinkSync(join(directory,'unrelated'),join(directory,'records-news'));
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec("CREATE TABLE desk_conversations(turns); INSERT INTO desk_conversations VALUES ('private'),('€'); CREATE TABLE option_chart_history(bars); INSERT INTO option_chart_history VALUES ('data');");
  const report=await storageReport({directory,db},{cache,execution});
  assert.deepEqual(report,{databases:17,chain:38,documents:33,charts:77,recordFiles:12,feeds:16,quotes:10,
    historyBytes:4,chatBytes:10,chats:2,attachmentCount:1,chartCount:1,incomplete:false});
  db.exec('DROP TABLE option_chart_history');
  const partial=await storageReport({directory,db},{cache,execution});
  assert.equal(partial.incomplete,true);
  assert.equal(partial.historyBytes,null);
});

test('validated retention preferences preserve the AI switch and accept old desk tabs without clobbering newer choices',()=>{
  const old={block:true,days:30,archiveDays:90,reviewDays:30,quoteDays:3};
  const change=part=>retentionUpdate(old,{type:'retention',...part});
  assert.deepEqual(change({days:null,archiveDays:0}),{...old,days:null,archiveDays:0});
  assert.deepEqual(change({reviewDays:180}),{...old,reviewDays:180});
  assert.deepEqual(change({quoteDays:0}),{...old,quoteDays:0});
  for(const invalid of [{},{days:-1},{days:'1'},{days:7,block:false},{archiveDays:1},{reviewDays:1.5},{quoteDays:30},{quoteDays:null},{delete:true}]){
    assert.equal(change(invalid),null);
  }
});

test('chat retention review includes archived chats, excludes pins, and keeps all messages',()=>{
  const db=new DatabaseSync(':memory:');
  let at=openAt,reviewDays=30;
  const memory=createDeskMemory(db,()=>at,{read:()=>({reviewDays,archiveDays:30})});
  try{
    const chat=memory.append(null,{question:'Keep this conversation',data:{}});
    at+=31*86400000;
    assert.equal(memory.list()[0].reviewDue,true);
    assert.equal(memory.list()[0].archived,true);
    memory.manage({id:chat.id,action:'pin',value:true});
    assert.ok(!memory.list()[0].reviewDue);
    memory.manage({id:chat.id,action:'pin',value:false});
    reviewDays=0;
    assert.ok(!memory.list()[0].reviewDue);
    assert.equal(memory.get(chat.id).turns[0].question,'Keep this conversation');
  }finally{db.close();}
});

test('retention changes affect new quote recordings only, including multiple settings within the same bucket',t=>{
  const dir=fixture(t);
  let at=openAt,quoteDays;
  const open=()=>executionReview(dir,()=>at,{read:()=>({quoteDays})});
  let review=open();
  t.after(()=>review.close());
  const trade={id:'trade',symbol:'SPY',expiration:'2026-12-14',strike:698,conId:17,optionType:'CALL',
    entryAt:new Date(at+3500).toISOString(),entryPrice:3,position:'long',multiplier:100,quantity:1};
  const capture=()=>{
    const chain=sampleChain('SPY',undefined,at);
    review.capture(chain,()=>({id:17}));
  };
  capture();at+=1000;quoteDays=3;capture();at+=1000;quoteDays=1;capture();
  at+=1000;quoteDays=0;capture();at+=1000;
  assert.equal(readdirSync(dir).length,3);
  assert.equal(review.review(trade).entry.observed,openAt+2000);
  at+=2*86400000;
  review.close();review=open();
  assert.equal(review.review(trade).entry.observed,openAt+1000);
  assert.equal(readdirSync(dir).length,2);
  at+=2*86400000;
  review.close();review=open();
  assert.equal(review.review(trade).entry.observed,openAt);
  assert.equal(readdirSync(dir).length,1);
  at+=4*86400000;
  review.close();review=open();
  assert.equal(review.review(trade).entry,null);
  assert.equal(readdirSync(dir).length,0);
});

test('only opt-in, explicitly dated unpinned archives expire and recordings require separate consent',t=>{
  assert.equal(retentionUpdate({},{type:'retention',deleteArchivedDays:90}),null);
  assert.equal(retentionUpdate({},{type:'retention',limitPreviousQuotes:true}),null);
  let at=openAt;
  const policy=retentionUpdate({archiveDays:30},{type:'retention',deleteArchivedDays:30,confirmExpiry:true});
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const memory=createDeskMemory(db,()=>at,{read:()=>policy});
  for(const question of ['manual','pinned','restored','automatic','active']){
    const chat=memory.append(null,{question});
    if(question==='automatic')continue;
    memory.manage({id:chat.id,action:'archive',value:true});
    if(question==='pinned')memory.manage({id:chat.id,action:'pin',value:true});
    if(question==='restored')memory.manage({id:chat.id,action:'archive',value:false});
    if(question==='active'){
      at+=28*86400000;
      memory.append(chat,{question:'recent'});
    }
  }
  assert.equal(memory.expireArchived(),0);
  at+=4*86400000;
  assert.equal(memory.expireArchived(),1);
  assert.deepEqual(memory.list().map(c=>c.title).sort(),['active','automatic','pinned','restored']);
  const folder=fixture(t);
  writeFileSync(join(folder,Math.floor((at-2*86400000)/300000)+'.jsonl'),'');
  const review=executionReview(folder,()=>at,{read:()=>({quoteDays:1,limitPreviousQuotes:true})});
  review.close();
  assert.equal(readdirSync(folder).length,0);
});
