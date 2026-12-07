import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import {openTrading212Cfd} from '../server/trading212-cfd.mjs';

const header='Record Type,Date (UTC),Account currency,Symbol,Position ID,Order ID,Transaction ID,Total result (account currency),Amount (account currency),Date opened (UTC),Date closed (UTC),Info';
const at='2025-09-30 14:30:00+00:00', opened='2025-09-30 13:30:00+00:00';
const closed=(id,result)=>`Closed position,${at},USD,SAMPLE,42,${id},,${result},,${opened},${at},`;
const order=id=>`Order,${at},USD,SAMPLE,42,${id},,,,,,`;
const deposit=`Transaction,${at},USD,,,,,,-12.34,,,"Cash, \"test\""`.replace('"test"','""test""');
const report=(...rows)=>[header,...rows].join('\r\n')+'\r\n';

test('CFD imports keep closes and orders distinct, preserve partial closes and deduplicate overlapping files',()=>{
  const directory=mkdtempSync(join(tmpdir(),'cfd-journal-'));
  const store=openTrading212Cfd(directory);
  try{
    const first=report(closed('61','10.01'),order('61'),deposit);
    const next=report(closed('61','10.01'),closed('62','-0.02'));
    const receipt=store.importReports([first,first,next]);
    assert.deepEqual([receipt.added,receipt.duplicates,receipt.repeatedFiles],[4,1,1]);
    assert.equal(receipt.summary.find(row=>row.type==='Closed position').result,999);
    assert.equal(store.read(new URLSearchParams({query:'sample'})).items.length,2);
    assert.equal(store.read(new URLSearchParams({type:'Transaction'})).items[0].fields.Info,'Cash, "test"');
    assert.equal(store.importReports([first,next]).added,0);
    assert.throws(()=>store.importReports([report(order('63'),closed('61','10.02'))]),/conflicting values/);
    assert.equal(store.read(new URLSearchParams({type:'Order'})).total,1);
  }finally{store.close();rmSync(directory,{recursive:true,force:true});}
});
