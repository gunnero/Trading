import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,mkdir,writeFile,rm,symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {workspaceArchive} from '../server/workspace-export.mjs';
import {tarFile,tarJSON,browserPreferences} from '../src/data/desk-archive.mjs';

async function fixture(t){
  const directory=await mkdtemp(join(tmpdir(),'archive-'));
  const db=new DatabaseSync(':memory:');
  t.after(async()=>{db.close();await rm(directory,{recursive:true,force:true});});
  db.exec(`CREATE TABLE ibkr_journal(credential TEXT,config TEXT,fills TEXT,notes TEXT,revision INTEGER);
    INSERT INTO ibkr_journal VALUES ('never-export','never-export','[]','{"fill":"recorded"}',3);
    CREATE TABLE sessions(id TEXT);
    INSERT INTO sessions VALUES ('never-export');
    CREATE TABLE desk_conversations(id TEXT,title TEXT,updated_at TEXT,turns TEXT)`);
  for(let i=0;i<21;i++)db.prepare('INSERT INTO desk_conversations VALUES(?,?,?,?)').run(String(i),'Review','2026-01-01','[]');
  const read=async()=>{
    const chunks=[];
    for await(const chunk of workspaceArchive({directory,db},{read:()=>({revision:5,data:{preferences:{}}})}))chunks.push(chunk);
    return Buffer.concat(chunks);
  };
  return {directory,read};
}
test('private export uses an allowlist, includes journal attachments and paginates user rows',async t=>{
  const {directory,read}=await fixture(t);
  const dir=join(directory,'records-journal'),id='61da7b8a-1671-48a9-8bfb-b8f71d66fbfc';
  await mkdir(dir);
  await writeFile(join(dir,'index.json'),JSON.stringify({files:[{id,ext:'pdf',size:6}]}));
  await writeFile(join(dir,id),'%PDF-1');
  await writeFile(join(directory,'owner-setup.json'),'never-export');
  await mkdir(join(directory,'records-costs'));
  await writeFile(join(directory,'records-costs/index.json'),'never-export');
  const bytes=await read();
  assert.equal(bytes.length%512,0);
  const text=bytes.toString();
  assert.match(text,/desk_conversations-00002.json/);
  assert.match(text,/"desk_conversations":21/);
  assert.match(text,/recorded/);
  assert.match(text,/%PDF-1/);
  assert.doesNotMatch(text,/never-export/);
});
test('archives reject unsafe filenames, unrelated local settings and linked records',async t=>{
  const {directory,read}=await fixture(t);
  await symlink('not-a-record',join(directory,'contract-plans.json'));
  await assert.rejects(read);
  assert.throws(()=>tarFile('../test',new Uint8Array()));
  const keys=['trading-desk.compact.v1','session','trading-desk.api-key.v1','some-other-app'];
  assert.deepEqual(browserPreferences({length:keys.length,key:i=>keys[i],getItem:()=>42}),{[keys[0]]:42});
  assert.equal(Buffer.concat(tarJSON('browser-preferences',{color:'紫'})).length,1024);
});
