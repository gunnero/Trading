import test from 'node:test';
import assert from 'node:assert/strict';
import {tradeNotes} from '../server/trade-notes.mjs';
import {openAt,sampleChain} from './fixtures/chain.mjs';

test('live notes use verified identities, match only within the holding period and can be removed',()=>{
  const leg={...sampleChain().contracts[0],id:900};
  let data=[];
  const store={read:()=>data,save:d=>{data=d;}};
  const book=tradeNotes({store,resolve:key=>key===leg.key?leg:null,now:()=>openAt});
  const input={action:'add',key:leg.key,reason:' Waiting ',waiting:'',mood:'Calm',at:0,symbol:'Wrong'};
  for(const invalid of [{key:'another'},{reason:' '.repeat(310)},{reason:'',mood:''},{mood:[]}])
    assert.throws(()=>book.change({...input,...invalid}));
  const {note}=book.change(input);
  assert.equal(note.at,openAt);
  assert.equal(note.reason,'Waiting');
  assert.equal(note.symbol,leg.symbol);
  const trade={conId:900,multiplier:100,symbol:leg.symbol,expiration:leg.expiry,strike:leg.strike,optionType:'CALL',
    entryAt:new Date(openAt-10).toISOString(),exitAt:new Date(openAt+10).toISOString()};
  assert.deepEqual(book.list(trade),[note]);
  assert.deepEqual(book.list({...trade,conId:1}),[]);
  assert.deepEqual(book.list({...trade,exitAt:trade.entryAt}),[]);
  book.change({action:'delete',id:note.id});
  assert.deepEqual(book.list(),[]);
});
