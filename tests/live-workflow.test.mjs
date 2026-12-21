import test from 'node:test';
import assert from 'node:assert/strict';
import {contractSnapshot,contractDelta} from '../src/data/desk-contract.mjs';
import {openAt,sampleChain} from './fixtures/chain.mjs';

test('follow-ups require the same contract, session, ordered live quotes and current model',()=>{
  const c=contractSnapshot(sampleChain().contracts[0],'2m',openAt);
  assert.equal(contractDelta(c,{...c,key:'other'}),null);
  assert.equal(contractDelta(c,{...c,expiry:'2026-12-15'}),null);
  assert.ok(contractDelta(c,{...c,at:openAt+16000}).reason);
  assert.ok(contractDelta(c,{...c,mode:3}).reason);
  const fresh={...c,at:openAt+20000,bidAt:openAt+20000,askAt:openAt+20000,ask:c.ask+1};
  const rows=contractDelta(c,fresh).rows;
  assert.equal(rows.find(r=>r.label==='Delta').value,null);
  assert.equal(rows.find(r=>r.label==='Premium mid').value,(c.bid+fresh.ask)/2);
});

import {comparisonSource} from '../src/data/desk-contract.mjs';
test('comparison filters unusable prices, distinct contracts only',()=>{
  const legs=sampleChain().contracts.slice(0,4).map(r=>contractSnapshot(r,'2m',openAt));
  assert.equal(comparisonSource([legs[0],legs[0]]),null);
  assert.equal(comparisonSource(legs).rows.length,4);
  assert.match(comparisonSource(legs).rows[0].detail,/Theta/);
  assert.doesNotMatch(comparisonSource([legs[1],{...legs[0],cached:true}]).rows[1].detail,/Bid/);
});

import {DatabaseSync} from 'node:sqlite';
import {createDeskMemory} from '../server/desk-memory.mjs';
test('message search handles answers, contract details and dates without returning entire chats',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    const memory=createDeskMemory(db,()=>openAt);
    const chat=memory.append(null,{question:'first',data:{day:'2026-12-14',answer:{text:'Held at demand'},sources:[{title:'QQQ 612 Call',rows:[]}]}});
    for(const q of ['held at','qqq 612','2026-12-14'])assert.equal(memory.search(q)[chat.id][0].index,0);
    assert.deepEqual(memory.search('unrelated'),{});
    assert.throws(()=>memory.search(''));
  }finally{db.close();}
});

import {alertTarget} from '../src/data/desk-inbox.mjs';
import {optionListings} from '../src/data/option-listings.mjs';
test('legacy alerts require an unexpired verified target and matching listing',()=>{
  const a={symbol:'QQQ',key:'exact',expiry:'2026-12-14',label:'QQQ 612 Call · 2026-12-14 · long entry'};
  const items=optionListings();
  assert.deepEqual(alertTarget(a,items,openAt),{selected:'exact',center:612,marketKey:'QQQ',expiry:a.expiry});
  assert.equal(alertTarget(a,items,openAt+86400000).reason,'Expired');
  assert.ok(alertTarget({...a,listing:'SPY'},items,openAt).reason);
  assert.ok(alertTarget({...a,label:'SPY 612 Call · 2026-12-14'},items,openAt).reason);
});
