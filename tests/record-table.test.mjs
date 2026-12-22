import test from 'node:test';
import assert from 'node:assert/strict';
import {orderedRows} from '../src/data/record-table.mjs';
test('tables sort numeric values, keep unknowns last and never alter source rows',()=>{
  const cols=[['Name',r=>r.name],['Value',r=>r.n]];
  const rows=[{name:'A',n:null},{name:'B',n:10},{name:'C',n:2},{name:'D',n:-2}];
  assert.deepEqual(orderedRows(rows,cols,'',{index:1,desc:false}).map(r=>r.n),[-2,2,10,null]);
  assert.deepEqual(orderedRows(rows,cols,'',{index:1,desc:true}).map(r=>r.n),[10,2,-2,null]);
  assert.deepEqual(orderedRows(rows,cols,'b',null),[rows[1]]);
  assert.deepEqual(rows.map(r=>r.n),[null,10,2,-2]);
});
