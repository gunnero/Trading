import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createDeskBudget} from '../server/desk-assistant.mjs';
import {deskLibrary} from '../server/desk-library.mjs';
test('library protects concurrent edits and bounds reusable prompts',()=>{
  const library=deskLibrary({});
  const prompt={revision:0,kind:'Prompt',title:'Review',text:'QQQ'};
  const {items}=library.update(prompt);
  assert.throws(()=>library.update(prompt));
  assert.throws(()=>library.update({...prompt,revision:1,text:'a'.repeat(601)}));
  const next=library.update({...items[0],revision:1,text:'SPY'});
  assert.equal(next.items[0].text,'SPY');
  assert.equal(library.update({...items[0],kind:'delete',revision:2}).items.length,0);
});
test('reservation cap covers the first call in each month and charges observed overruns',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    const budget=createDeskBudget(db);
    assert.throws(()=>budget.setLimit(21));
    budget.setLimit(0);
    assert.equal(budget.reserve('2026-11'),false);
    budget.setLimit(.15);
    assert.ok(budget.reserve('2026-11'));
    assert.equal(budget.reserve('2026-11'),false);
    budget.settle('2026-11',{input_tokens:60000,output_tokens:1000});
    assert.equal(budget.info('2026-11').estimated,.13);
    assert.equal(budget.info('2026-11').requests,1);
    assert.equal(budget.info('2026-12').requests,0);
  }finally{db.close();}
});
