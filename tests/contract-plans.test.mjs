import {test} from 'node:test';
import assert from 'node:assert/strict';
import {contractPlans} from '../server/contract-plans.mjs';
import {planTerms} from '../src/data/contract-plan.mjs';
import {openAt,sampleChain} from './fixtures/chain.mjs';
const row={...sampleChain().contracts[8],id:100};
const input={action:'create',key:row.key,entry:2.50,stop:2,target:3.5,fees:.65,quantity:3,side:'long',note:'test'};
test('Plan estimates include round-trip costs and require consistent prices on either side',()=>{
  assert.equal(planTerms(input).risk,151.95);
  assert.equal(planTerms(input).reward,298.05);
  assert.equal(planTerms({...input,side:'short',stop:3,target:1}).risk,151.95);
  for(const patch of [{side:'short'},{quantity:1.5},{quantity:0},{entry:0},{fees:-1},{target:2},{stop:null},{stop:2.5}])
    assert.equal(planTerms({...input,...patch}),null);
});
test('Plans resolve identity server-side and reject expired contracts',()=>{
  let data=[],at=openAt;
  const book=contractPlans({store:{read:()=>data,save:d=>{data=d;}},resolve:key=>{assert.equal(key,row.key);return row;},now:()=>at});
  const [plan]=book.change({...input,risk:0,symbol:'OTHER'}).plans;
  assert.equal(plan.symbol,row.symbol);
  assert.equal(plan.risk,151.95);
  assert.equal(data[0].conId,100);
  at+=86400000;
  assert.throws(()=>book.change(input));
  assert.deepEqual(book.change({action:'delete',id:plan.id}).plans,[]);
});

test('Matching requires exact verified identity, direction and an earlier plan, including string Flex IDs',()=>{
  let plans=[];
  const book=contractPlans({store:{read:()=>plans,save:d=>{plans=d;}},resolve:()=>row,now:()=>openAt});
  book.change(input);
  const trade={symbol:row.symbol,conId:String(row.id),strike:row.strike,expiration:row.expiry,optionType:'CALL',
    position:'long',multiplier:100,entryAt:new Date(openAt+1000).toISOString()};
  assert.equal(book.candidates(trade).length,1);
  for(const patch of [{symbol:'QQQ'},{conId:'101'},{strike:1},{expiration:'2027-01-01'},{optionType:'PUT'},
    {position:'short'},{multiplier:10},{entryAt:new Date(openAt).toISOString()}])
    assert.deepEqual(book.candidates({...trade,...patch}),[]);
  book.change({...input,entry:2.55});
  assert.equal(book.candidates(trade).length,2);
});

test('chat plans retain a bounded reference and discard arbitrary chat payloads',()=>{
  let data=[];
  const book=contractPlans({store:{read:()=>data,save:d=>{data=d;}},resolve:()=>row,now:()=>openAt});
  const discussion={id:'12345678-1234-1234-1234-123456789abc',index:0};
  const saved=book.change({...input,discussion:{...discussion,answer:'private'}}).plans[0];
  assert.deepEqual(saved.discussion,discussion);
  assert.throws(()=>book.change({...input,discussion:{...discussion,index:-1}}));
});
