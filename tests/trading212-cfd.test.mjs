import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import {openTrading212Cfd} from '../server/trading212-cfd.mjs';
import {cfdPerformance} from '../src/data/trading212-cfd.mjs';
import {journalDay} from '../src/data/journal.mjs';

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

test('CFD charts use reported close results and the record filter follows Skopje exit dates',()=>{
  const directory=mkdtempSync(join(tmpdir(),'cfd-journal-'));
  const store=openTrading212Cfd(directory);
  try{
    const late=closed('71','-5.01').replaceAll(at,'2025-09-30 22:30:00+00:00');
    const differentCurrency=closed('72','25.00').replace(',USD,',',EUR,');
    store.importReports([report(closed('70','12.34'),late,differentCurrency,order('70'),deposit)]);
    const performance=store.read(new URLSearchParams({view:'performance'}));
    assert.equal(performance.closes.length,3);
    assert.equal(performance.closes[0].orderId,undefined);
    const labeled=store.read(new URLSearchParams({view:'performance',journal:'1'}));
    assert.equal(labeled.closes[0].orderId,'70');
    assert.equal(labeled.closes[0].account,'');
    assert.equal(new Set(labeled.closes.map(c=>c.reference)).size,3);
    assert.deepEqual(performance.symbols,['SAMPLE']);
    const usd=performance.closes.filter(row=>row.currency==='USD').map(row=>({...row,date:journalDay(row.at)}));
    const summary=cfdPerformance(usd);
    assert.equal(summary.reported,7.33);
    assert.equal(summary.wins,1);
    assert.equal(summary.losses,1);
    assert.deepEqual(summary.series,[
      {date:'2025-09-30',reported:12.34,count:1},{date:'2025-10-01',reported:-5.01,count:1},
    ]);
    assert.equal(summary.drawdown.at(-1).y,-5.01);
    const selected=store.read(new URLSearchParams({currency:'USD',symbol:'SAMPLE',from:'2025-10-01',to:'2025-10-01'}));
    assert.equal(selected.total,1);
    assert.equal(selected.items[0].fields['Order ID'],'71');
    assert.equal(store.read(new URLSearchParams({from:'2025-10-01',to:'2025-09-30'})),null);
  }finally{store.close();rmSync(directory,{recursive:true,force:true});}
});
