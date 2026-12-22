import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {chainArchive} from '../server/chain-archive.mjs';
import {contractQuery,exposure,expirationRange,rankActivity,changes,exportLegs} from '../src/data/chain-study.mjs';
import {optionListings} from '../src/data/option-listings.mjs';
import {sampleChain,openAt} from './fixtures/chain.mjs';

test('Search requires an eligible listing, a valid unexpired date, positive strike and a side',()=>{
 const listings=optionListings(),find=q=>contractQuery(q,listings,'2026-12-14');
 assert.deepEqual(find('qqq 2026-12-14 612.5call'),{listing:'QQQ',expiry:'2026-12-14',strike:612.5,right:'C'});
 for(const invalid of ['QQQ 2026-02-31 612 C','QQQ 2026-12-13 612 C','QQQ 2026-12-14 612','ABC 2026-12-14 612 C'])assert.equal(find(invalid),null);
});
test('Midpoint range, gamma units and activity rankings require the appropriate current readings',()=>{
 const chain=sampleChain(),rows=chain.contracts;
 const range=expirationRange(chain,chain.clock,openAt);
 assert.equal(range.strike,702);assert.ok(Math.abs(range.premium-9.19)<1e-9);
 assert.equal(expirationRange(chain,chain.clock,openAt+16000),null);
 const one={...rows[0],oi:2,model:{gamma:.01,at:openAt},volumeAt:openAt};
 assert.deepEqual(exposure([one],100,openAt),{count:1,amount:200});
 assert.equal(exposure([one],100,openAt+16000),null);
 const weaker={...one,ask:one.ask+1,askSize:1,volume:0,tradeTime:openAt-70000};
 assert.equal(rankActivity([weaker,one],chain.clock,openAt)[0].points,4);
 assert.equal(rankActivity([weaker,one],chain.clock,openAt+16000).length,0);
 assert.equal(exportLegs([{...one,symbol:'=BAD'}],openAt).includes('=BAD'),false);
});
test('Archive deduplicates a minute, separates exact listings and dates, rejects stale data and preserves qualifying rows',()=>{
 let time=openAt;
 const owner=new DatabaseSync(':memory:'),archive=chainArchive(owner,()=>time);
 try{
   const chain=sampleChain();
   for(const r of chain.contracts)r.volumeAt=time;
   archive.capture(chain);archive.capture(chain);
   time+=61000;archive.capture(chain);
   const next=sampleChain('SPY',undefined,time);
   for(const r of next.contracts){r.volumeAt=time;r.volume+=10;}
   archive.capture(next);
   const {records}=archive.history('SPY');
   assert.equal(records.length,2);
   assert.ok(records[0].rows.some(r=>r.qualified));
   assert.equal(changes(records[1].rows,records[0],'volume')[0].difference,10);
   assert.equal(archive.history('QQQ').records.length,0);
   assert.equal(archive.history('SPY','2026-12-13').records.length,0);
 }finally{archive.close();owner.close();}
});

test('pausing chain capture preserves history and a shorter retention window applies at the next capture',()=>{
  let days=0,time=openAt;
  const db=new DatabaseSync(':memory:'),archive=chainArchive(db,()=>time,{read:()=>({days})});
  try{
    archive.capture(sampleChain());
    assert.deepEqual(archive.history('SPY').dates,[]);
    days=1;archive.capture(sampleChain());
    assert.equal(archive.history('SPY').records.length,1);
    days=0;time+=2*86400000;
    archive.capture(sampleChain('SPY','2026-12-18',time));
    assert.deepEqual(archive.history('SPY').dates,['2026-12-14']);
    days=1;archive.capture(sampleChain('SPY','2026-12-18',time));
    assert.deepEqual(archive.history('SPY').dates,['2026-12-16']);
  }finally{archive.close();db.close();}
});
