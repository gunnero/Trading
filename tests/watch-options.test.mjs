import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOptionFlow,normalizeTrades} from '../server/option-flow.mjs';
import {parseSelection} from '../server/chain-feed.mjs';
import {createWallScan} from '../server/option-walls.mjs';
import {activeContracts,totals,volumeChanges,windowActivity} from '../src/data/option-flow.mjs';
import {chainClock} from '../src/data/option-chain.mjs';
import {optionListings,restoreChain} from '../src/data/option-listings.mjs';
import {parseWatchlist} from '../src/data/market.js';
import {sampleChain,openAt} from './fixtures/chain.mjs';

const listing='NASDAQ:NVDA',symbol='NVDA',expiry='2026-12-18';
const listings=optionListings(parseWatchlist('NASDAQ:NVDA,###FUND,AMEX:IWM,###DEPOSITARY RECEIPT,NYSE:TSM,###CRYPTO,BITSTAMP:BTCUSD,###FUTURES,CME_MINI:ES1!'));
const view=parseSelection(new URLSearchParams({symbol,listing}),listings);

test('Watchlist eligibility requires exact listing and venue, and respects the regular and early close',()=>{
  assert.deepEqual([...listings.keys()],['SPY','QQQ',listing,'AMEX:IWM','NYSE:TSM']);
  assert.equal(view.venue,'NASDAQ');
  assert.equal(parseSelection(new URLSearchParams({symbol:'IWM',listing:'AMEX:IWM'}),listings).venue,'ARCA');
  for(const input of [{symbol},{symbol:'AMD',listing},{symbol,listing:'NYSE:NVDA'},{symbol:'BTCUSD',listing:'BITSTAMP:BTCUSD'}])
    assert.throws(()=>parseSelection(new URLSearchParams(input),listings),{status:400});
  for(const t of ['2026-12-14T21:01Z','2026-12-24T18:01Z']){
    assert.equal(chainClock(Date.parse(t),symbol).open,false);
    assert.equal(chainClock(Date.parse(t),'QQQ').open,true);
  }
});

test('Restore only current display preferences for an eligible listing and honor direct links',()=>{
  const saved={marketKey:listing,expiry,center:611,mode:'Greeks',frame:'5m',selected:'contract',ticket:{quantity:1}};
  assert.deepEqual(restoreChain(saved,listings,'',openAt),{
    view:{symbol,listing,expiry,center:611},mode:'Greeks',frame:'5m',selected:'contract'
  });
  assert.equal(restoreChain(saved,listings,'QQQ',openAt),null);
  assert.equal(restoreChain(saved,optionListings(),'',openAt),null);
  assert.equal(restoreChain(null,listings,'',openAt),null);
  assert.deepEqual(restoreChain({...saved,mode:'bad',frame:'bad'},listings,listing,Date.parse('2026-12-18T21:01Z')),{
    view:{symbol,listing,expiry:'',center:0},mode:'Quotes',frame:'2m',selected:''
  });
});

function stockChain(){
  const chain=sampleChain(symbol,expiry);
  chain.contracts.forEach(c=>Object.assign(c,{listing,volumeAt:openAt}));
  Object.assign(chain.stock,{iv30:.27,iv30At:openAt});
  return {...chain,listing,dates:[expiry]};
}

test('Selected stock joins the bounded ETF wall rotation and is evicted on removal',()=>{
  const calls=[];
  const scan=createWallScan({read:(request,claim,background)=>{
    assert.equal(claim,false);
    assert.equal(background,true);
    calls.push(request.symbol);
    return request.listing?stockChain():sampleChain(request.symbol,request.expiry||undefined);
  }},()=>openAt);
  const entry=scan.read(view).cache[listing];
  assert.equal(entry.stock.iv30,.27);
  assert.equal(entry.windows[expiry].count,9);
  scan.read(view);
  scan.read(view);
  assert.deepEqual(calls,['NVDA','SPY','QQQ']);
  assert.equal(scan.read().cache[listing],undefined);
});

test('Local activity requires recent live OTM volume and OI and never implies individual premium',()=>{
  const chain=stockChain();
  const rows=activeContracts(chain,openAt);
  assert.equal(rows.length,9);
  assert.ok(rows.every(c=>!c.premium));
  rows[0].volumeAt-=300001;
  rows[1].mode=2;
  rows[2].volume=rows[2].oi;
  rows[3].issue=123;
  assert.equal(activeContracts(chain,openAt).length,5);
  chain.stock.tradeTime-=16000;
  assert.deepEqual(activeContracts(chain,openAt),[]);
});

const trade={id:'a',underlying_symbol:symbol,option_type:'call',strike:'620',expiry,
  executed_at:new Date(openAt).toISOString(),tags:['ask_side'],canceled:false,volume:500,open_interest:210,
  premium:'45000',size:300,underlying_price:'611.50'};
test('Trade filters reject ambiguous, stale, multi-leg or incomplete prints and count unique repeats by expiry and side',()=>{
  const invalid=[{tags:['bid_side']},{tags:['ask_side','multi_leg_trade']},{tags:['ask_side','index']},
    {canceled:true},{is_agg:true},{is_multi_leg:true},{strike:'610'},{volume:210},{open_interest:null},
    {premium:'44999.99'},{underlying_symbol:'SPX'},{executed_at:new Date(openAt+5000).toISOString()},{expiry:'2026-12-10'}];
  const {rows}=normalizeTrades([trade,trade,{...trade,id:'b'},{...trade,id:'c',option_type:'put',strike:'600'},
    {...trade,id:'d',expiry:'2027-01-15'},...invalid.map((r,i)=>({...trade,id:'bad'+i,...r}))],new Map([[symbol,listing]]),openAt);
  const {premium,count}=totals(rows);
  assert.equal(rows.length,4);
  assert.deepEqual(premium,{C:135000,P:45000});
  assert.deepEqual(rows.map(count),[2,2,1,1]);
});

test('Optional trade connection is private, deduplicates requests, clears changes, and backs off on throttling',async()=>{
  const token='only-a-test-value';
  let at=openAt,status=200,calls=0;
  const feed=createOptionFlow({now:()=>at,request:async(url,init)=>{
    calls++;
    assert.equal(init.redirect,'error');
    assert.equal(init.headers.Authorization,'Bearer '+token);
    assert.ok(!url.includes(token));
    const q=new URL(url).searchParams;
    assert.equal(q.get('tags[]'),'ask_side');
    assert.equal(q.get('is_multi_leg'),'false');
    assert.equal(q.get('min_premium'),'45000');
    assert.ok(!q.get('ticker_symbol').includes('BTCUSD'));
    return Response.json({data:[trade]},{status});
  }});
  assert.equal((await feed.read(listings)).connected,false);
  assert.equal(calls,0);
  assert.throws(()=>feed.configure({token:'\ninvalid'}),{status:400});
  feed.configure({token});
  const [r]=await Promise.all([feed.read(listings),feed.read(listings)]);
  assert.equal(r.rows[0].key,listing);
  assert.ok(!JSON.stringify(r).includes(token));
  assert.equal(calls,1);
  assert.equal((await feed.read(optionListings())).rows,undefined);
  at+=60000;status=429;
  assert.equal((await feed.read(listings)).status,'unavailable');
  at+=60000;
  await feed.read(listings);
  assert.equal(calls,2);
  feed.close();
  assert.equal((await feed.read(listings)).connected,false);
});

test('Volume alerts require both thresholds, new readings and a continuous five-minute window',()=>{
  let samples=new Map();
  function observe(seconds,volume,key='C'){
    const now=openAt+seconds*1000;
    const next=volumeChanges(samples,volume?[{key,volume,volumeAt:now}]:[],now);
    samples=next.samples;
    return next.alerts.map(a=>a.delta);
  }
  assert.deepEqual(observe(0,10000),[]);
  assert.deepEqual(observe(20,11999),[]);
  assert.deepEqual(observe(30,12000),[2000]);
  assert.deepEqual(observe(30,12000),[]);
  assert.deepEqual(observe(31,15000),[]);
  assert.deepEqual(observe(332,20000),[]);
  assert.deepEqual(observe(333,3000),[]);
  assert.deepEqual(observe(334,3900),[]);
  assert.deepEqual(observe(335,4000),[1000]);
  assert.deepEqual(observe(336,10000,'P'),[]);
  assert.deepEqual(observe(337,null),[]);
  assert.deepEqual(observe(338,50000,'P'),[]);
  const chain=stockChain();
  assert.deepEqual(activeContracts({...chain,cached:true},openAt),[]);
  assert.deepEqual(activeContracts({...chain,contracts:chain.contracts.map(c=>({...c,cached:true}))},openAt),[]);
});

test('Comparison covers all displayed strikes, including ATM and ITM, with independent fresh pairs',()=>{
  const chain=stockChain();
  for(const c of chain.contracts)Object.assign(c,{volume:c.right==='C'?100:200,oi:0});
  const result=windowActivity(chain,openAt);
  assert.deepEqual(result.volume,{calls:900,puts:1800,count:9,oldest:openAt});
  assert.deepEqual(result.oi,{calls:0,puts:0,count:9,oldest:openAt});
  chain.contracts[0].volumeAt=openAt-300001;
  chain.contracts[2].oiAt=openAt+2000;
  chain.contracts[4].mode=3;
  chain.contracts[6].listing='wrong';
  chain.contracts[8].expiry='wrong';
  chain.contracts[10].volume=null;
  chain.contracts.pop();
  assert.deepEqual(windowActivity(chain,openAt).volume,{calls:300,puts:600,count:3,oldest:openAt});
  assert.equal(windowActivity(chain,openAt).oi.count,4);
  assert.equal(windowActivity({...chain,contracts:[]},openAt).volume,null);
  assert.equal(windowActivity({...chain,cached:true},openAt),null);
  assert.equal(windowActivity(chain,openAt+15001),null);
});
