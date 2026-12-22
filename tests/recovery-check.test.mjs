import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,writeFile,readFile,symlink,cp,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openWorkspaceStore} from '../server/workspace.mjs';
import {openAuthStore} from '../server/auth.mjs';
import {createDeskMemory} from '../server/desk-memory.mjs';
import {createIbkrJournal} from '../server/ibkr-journal.mjs';
import {createPortfolioService} from '../server/portfolio.mjs';
import {openTrading212Cfd} from '../server/trading212-cfd.mjs';
import {openTransfersStore} from '../server/transfers-store.mjs';
import {chainArchive} from '../server/chain-archive.mjs';
import {rehearse} from '../server/recovery-check.mjs';
import {mergeReceipts} from '../src/data/recovery-receipts.mjs';

const receipt={backupAt:'2026-01-01T00:00:00.000Z',checkedAt:'2026-01-01T00:00:31.000Z',
  release:'ab12'.repeat(10),backupVerifiedAtRelease:true,ageHours:0};
test('release confirmations merge without dropping history or trusting extra fields',()=>{
  const now=Date.parse('2026-01-10');
  const original=mergeReceipts([],[receipt],now);
  assert.deepEqual(original,[{backupAt:receipt.backupAt,checkedAt:receipt.checkedAt,release:receipt.release.slice(0,12)}]);
  const newer={...receipt,backupAt:'2026-01-02T00:00:00.000Z',checkedAt:'2026-01-02T00:01:00.000Z'};
  const all=mergeReceipts(original,[newer,receipt],now);
  assert.equal(all.length,2);
  assert.equal(all[0].backupAt,newer.backupAt);
  for(const bad of [{token:'unknown'},{release:'f'.repeat(12)},{release:'invalid'},{backupVerifiedAtRelease:false},
    {checkedAt:'2026-01-11T00:00:00.000Z'},{backupAt:'2026-01-05T00:00:00.000Z'},{checkedAt:'bad'}]){
    assert.equal(mergeReceipts(original,[newer,{...receipt,...bad}],now),null);
  }
  assert.equal(original.length,1);
});

async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'desk-recovery-test-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const directory=join(root,'state');
  const workspace=openWorkspaceStore({directory});
  const account=openAuthStore({directory});
  const journal=createIbkrJournal(account);
  createDeskMemory(account.db,Date.now);
  const portfolio=createPortfolioService(account,directory),ledger=openTransfersStore(directory),cfd=openTrading212Cfd(directory);
  const chain=chainArchive(account.db,Date.now);
  chain.history('QQQ');
  account.db.prepare('UPDATE owner SET totp=? WHERE id=1').run(account.encrypt('fixture-only'));
  const id='01234567-89ab-4cde-a001-23456789abcd',folder=join(directory,'records-journal'),file=join(folder,id);
  const bytes=Buffer.from('%PDF-1.7\nreview-fixture');
  await mkdir(folder);
  await writeFile(file,bytes);
  await writeFile(join(folder,'index.json'),JSON.stringify({revision:1,entries:[],files:[{id,size:bytes.length,ext:'pdf',label:'private name'}]}));
  await writeFile(join(directory,'trade-notes.json'),JSON.stringify([{text:'private text'}]));
  const close=()=>[chain,cfd,ledger,portfolio,journal,account,workspace].forEach(store=>store.close());
  return {root,directory,workspace,account,file,close};
}

test('live copies include all six stores with uncheckpointed data and private attachments',async t=>{
  const {root,directory,workspace,file,close}=await fixture(t);
  try{
    const {revision}=workspace.save(workspace.read().data,0);
    const state=await rehearse(workspace.filename);
    assert.equal(state.failed,undefined);
    assert.deepEqual(state,{checked:state.checked,databases:6,revision,records:2,observations:true,charts:0,attachments:1});
    assert.equal(workspace.read().revision,revision);
  }finally{close();}
  // Exercise a full stopped fixture restore without starting any connector or external feed.
  const restored=join(root,'isolated');
  await cp(directory,restored,{recursive:true});
  const check=await rehearse(join(restored,'workspace.sqlite'));
  assert.equal(check.databases,6);
  const account=openAuthStore({directory:restored});
  try{assert.equal(account.decrypt(account.owner().totp),'fixture-only');}finally{account.close();}
  const restoredFile=join(restored,'records-journal',file.split('/').at(-1));
  assert.deepEqual(await readFile(restoredFile),await readFile(file));
  await writeFile(restoredFile,'truncated');
  const failed=await rehearse(join(restored,'workspace.sqlite'));
  assert.deepEqual(failed,{failed:'attachments',checked:failed.checked});
  assert.equal((await readFile(file)).toString(),'%PDF-1.7\nreview-fixture');
});

test('broken structured data and links fail closed with category-only reports',async t=>{
  const {directory,workspace,account,close}=await fixture(t);
  try{
    const path=join(directory,'trade-notes.json');
    await unlink(path);
    await symlink(join(directory,'auth.key'),path);
    assert.equal((await rehearse(workspace.filename)).failed,'records');
    await unlink(path);
    account.db.exec("UPDATE ibkr_journal SET notes='broken private data'");
    const failure=await rehearse(workspace.filename);
    assert.deepEqual(failure,{failed:'account',checked:failure.checked});
  }finally{close();}
});
