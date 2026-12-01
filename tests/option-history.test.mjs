import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createOptionHistory} from '../server/option-history.mjs';
import {createIbkrJournal} from '../server/ibkr-journal.mjs';
import {parseFlexReport,mergeFills} from '../server/ibkr-flex.mjs';
import {executionMarkers} from '../src/data/journal-chart.mjs';
import {execution,report,FLEX_CONFIG} from './fixtures/ibkr-flex.mjs';

const entry=Date.parse('2026-12-01T15:01:40Z'),exit=Date.parse('2026-12-01T15:04:20Z');
const trade={id:'saved',symbol:'QQQ',strike:664,multiplier:100,expiration:'2026-12-01',optionType:'CALL',
  entryAt:new Date(entry).toISOString(),exitAt:new Date(exit).toISOString(),conId:'1234567'};
const minute=Date.parse('2026-12-01T15:00Z')/1000;

test('exact option trades create a shared minute archive that remains available after expiration',async()=>{
  const db=new DatabaseSync(':memory:'),queries=[];
  let now=exit+120_000;
  const load=async query=>{
    queries.push(query);
    return {status:'ok',bars:[
      [minute,1.9,1.95,1.88,2.01,5],
      [minute+60,1.95,1.97,1.90,2.05,8],
      [minute+240,2.10,2.25,2.05,2.27,4],
      [minute+60_000,9,9,9,9,5],
      [minute+360,5,5,8,9,5],
    ]};
  };
  try{
    const service=createOptionHistory({db,now:()=>now,load});
    const results=await Promise.all([service.read(trade,'1m'),service.read(trade,'2m')]);
    assert.deepEqual(queries,[{symbol:'QQQ',expiration:'20261201',strike:664,right:'C',multiplier:100,conId:1234567,end:'',duration:'1 D'}]);
    assert.deepEqual(results[0].candles.map(c=>c.timestamp),[minute,minute+60,minute+240]);
    assert.deepEqual(results[1].candles.map(c=>[c.timestamp,c.ohlc,c.volume]),[
      [minute,[1.9,1.97,1.88,2.05],13],[minute+240,[2.10,2.25,2.05,2.27],4],
    ]);
    assert.ok(executionMarkers(trade,results[1].candles,results[1].observedThrough).every(marker=>marker.available));
    now=Date.parse('2026-12-02T17:00Z');
    const after=createOptionHistory({db,now:()=>now,load:()=>assert.fail('No expired requests')});
    const archived=await after.read(trade,'5m');
    assert.equal(archived.status,'archived');
    assert.equal(archived.candles[0].volume,17);
    assert.equal(archived.message,undefined);
    const absent=await after.read({...trade,strike:665},'5m');
    assert.equal(absent.reason,'expired');
    assert.equal(absent.candles,undefined);
  }finally{db.close();}
});

test('the GET route takes the contract only from the exact saved journal trade',async()=>{
  const db=new DatabaseSync(':memory:'),requests=[];
  const service=createOptionHistory({db,now:()=>exit+200_000,readTrades:journal=>{
    requests.push(journal);
    return journal==='ibkr'?[trade]:[];
  },load:async query=>{
    assert.equal(query.conId,1234567);
    assert.equal(query.strike,664);
    return {status:'entitlement'};
  }});
  async function request(path,method='GET'){
    const res={setHeader(){},end(value){this.body=JSON.parse(value);}};
    await service.middleware({url:'/api/market/option-history'+path,method},res,()=>assert.fail('Route was skipped'));
    return res;
  }
  try{
    assert.equal((await request('?trade=saved&journal=ibkr&interval=3m')).statusCode,400);
    assert.equal((await request('?trade=saved&journal=ibkr&interval=2m','POST')).statusCode,405);
    assert.deepEqual(requests,[]);
    assert.equal((await request('?trade=missing&journal=workspace&interval=2m')).statusCode,404);
    const result=await request('?trade=saved&journal=ibkr&interval=2m&strike=1&conId=2');
    assert.equal(result.statusCode,200);
    assert.equal(result.body.reason,'entitlement');
  }finally{db.close();}
});

test('Flex calls and puts are resolved from matched trades and archived without opening the chart',async()=>{
  const db=new DatabaseSync(':memory:'),journal=createIbkrJournal({db}),queries=[];
  let now=exit+200_000;
  const rows=[
    execution({expiry:'20261201',dateTime:'20261201;100140',strike:'664',quantity:'1'}),
    execution({expiry:'20261201',dateTime:'20261201;100420',strike:'664',quantity:'-1',buySell:'SELL',openCloseIndicator:'C',ibExecID:'002.01'}),
    execution({conid:'234567',underlyingSymbol:'SPY',expiry:'20261202',putCall:'P',strike:'580',dateTime:'20261201;100130',ibExecID:'003.01'}),
  ];
  const {fills}=parseFlexReport(report(rows,'activity',{toDate:'20261201'}),FLEX_CONFIG,'activity');
  db.prepare('UPDATE ibkr_journal SET fills=? WHERE id=1').run(JSON.stringify(mergeFills([],fills)));
  const trades=journal.read().journal.trades;
  const service=createOptionHistory({db,now:()=>now,readTrades:source=>source==='ibkr'?journal.optionTrades():[],load:async query=>{
    queries.push([query.symbol,query.right,query.strike,query.conId]);
    return {status:'ok',bars:[[minute+60,1,1,1,1,5],[minute+240,2,2,2,2,5]]};
  }});
  try{
    await service.tick();
    await service.tick();
    assert.equal(service.tick(),undefined);
    assert.deepEqual(queries,[['QQQ','C',664,123456],['SPY','P',580,234567]]);
    now=Date.parse('2026-12-03T17:00Z');
    for(const saved of trades){
      const res={setHeader(){},end(value){this.body=JSON.parse(value);}};
      await service.middleware({method:'GET',url:`/api/market/option-history?trade=${saved.id}&journal=ibkr&interval=1m`},res,()=>assert.fail('Route was skipped'));
      assert.equal(res.statusCode,200);
      assert.equal(res.body.status,'archived');
      assert.equal(res.body.candles.length,2);
      assert.ok(executionMarkers(saved,res.body.candles,res.body.observedThrough).every(marker=>marker.available));
    }
    assert.equal(queries.length,2);
  }finally{service.close();journal.close();db.close();}
});

test('archived U.S. options replay exact contracts from different journals with the Mac offline',async()=>{
  const db=new DatabaseSync(':memory:'),requests=[];
  let configured=true;
  const now=()=>Date.parse('2026-12-03T16:00:00Z');
  const samples=[
    {...trade,id:'spy',symbol:'SPY',strike:770,expiration:'2026-10-27',entryAt:'2026-10-27T15:12:23Z',exitAt:'2026-10-27T15:20:07Z'},
    {...trade,id:'qqq'},
    {...trade,id:'nvda',symbol:'NVDA',strike:190,optionType:'PUT'},
  ];
  const sources={workspace:[samples[0],samples[2]],ibkr:[samples[1]]};
  const service=createOptionHistory({db,now,readTrades:source=>sources[source],massive:{
    configured:()=>configured,
    async load(identity,asOf,from,to){
      requests.push([identity,asOf,from,to]);
      const saved=samples.find(item=>item.symbol===identity.symbol);
      return {status:'ok',bars:[saved.entryAt,saved.exitAt].map(value=>[Math.floor(Date.parse(value)/60_000)*60,0.54,0.79,0.5,0.8,20])};
    },
  }});
  async function request(source,id,interval){
    const output={setHeader(){},end(value){this.body=JSON.parse(value);}};
    await service.middleware({method:'GET',url:`/api/market/option-history?journal=${source}&trade=${id}&interval=${interval}`},output,()=>assert.fail('Route skipped'));
    assert.equal(output.statusCode,200);
    return output.body;
  }
  try{
    for(const [source,trades] of Object.entries(sources)){
      for(const saved of trades){
        const history=await request(source,saved.id,'1m');
        assert.equal(history.status,'archived');
        assert.equal(history.provider,'Massive');
        assert.equal(history.candles.length,2);
        assert.ok(executionMarkers(saved,history.candles,history.observedThrough).every(marker=>marker.available));
        assert.equal((await request(source,saved.id,'2m')).provider,'Massive');
      }
    }
    assert.deepEqual(requests.map(([identity,asOf,from,to])=>[identity.symbol,identity.strike,identity.right,asOf,from,to]),[
      ['SPY',770,'C','2026-10-27','2026-10-27','2026-10-27'],
      ['NVDA',190,'P','2026-12-01','2026-12-01','2026-12-01'],
      ['QQQ',664,'C','2026-12-01','2026-12-01','2026-12-01'],
    ]);
    assert.ok(requests.every(([identity])=>!('conId' in identity)));
    configured=false;
    assert.equal((await request('ibkr','qqq','2m')).reason,'archive-disconnected');
  }finally{service.close();db.close();}
});

test('Massive validates the exact listed contract, limits requests, and never returns the key',async()=>{
  const db=new DatabaseSync(':memory:'),calls=[];
  let clock=Date.parse('2026-12-01T17:00:00Z'),upstreamStatus=200;
  const key='a-valid-isolated-test-api-key';
  const basic={symbol:'SPY',expiration:'20261027',strike:770,right:'C',multiplier:100};
  const row={ticker:'O:SPY261027C00770000',underlying_ticker:'SPY',expiration_date:'2026-10-27',strike_price:770,contract_type:'call',shares_per_contract:100};
  const {createMassiveOptions}=await import('../server/massive-option-history.mjs');
  const service=createMassiveOptions({db,encrypt:value=>Buffer.from(value).toString('hex'),decrypt:value=>Buffer.from(value,'hex').toString()},{
    now:()=>clock,
    async fetcher(url,options){
      const target=new URL(url);
      assert.equal(target.origin,'https://api.massive.com');
      assert.equal(options.headers.Authorization,'Bearer '+key);
      assert.equal(options.redirect,'error');
      assert.ok(!url.includes(key));
      calls.push(target);
      if(upstreamStatus!==200)return new Response('upstream '+key,{status:upstreamStatus,headers:{'Retry-After':'70'}});
      if(target.pathname.includes('/reference/')){
        return Response.json({status:'OK',results:[row]});
      }
      assert.equal(target.pathname,'/v2/aggs/ticker/O:SPY261027C00770000/range/1/minute/2026-10-27/2026-10-27');
      assert.equal(target.searchParams.get('adjusted'),'false');
      return Response.json({status:'OK',ticker:row.ticker,adjusted:false,resultsCount:1,results:[
        {t:Date.parse('2026-10-27T15:12:00Z'),o:.54,c:.55,h:.58,l:.52,v:6},
      ]});
    },
  });
  async function settings(method){
    const res={setHeader(){},end(value){this.body=JSON.parse(value);}};
    const headers={'content-type':'application/json','x-opening-bell-client':'web'};
    const req={method,url:'/api/settings/massive-options',headers,async *[Symbol.asyncIterator](){yield Buffer.from(JSON.stringify({apiKey:key}));}};
    await service.middleware(req,res,()=>assert.fail('Route skipped'));
    return res;
  }
  const load=(identity=basic)=>service.load(identity,'2026-10-27','2026-10-27','2026-10-27');
  try{
    assert.deepEqual((await settings('GET')).body,{configured:false});
    assert.equal((await load()).status,'archive-disconnected');
    assert.deepEqual((await settings('POST')).body,{configured:true});
    assert.ok(!db.prepare('SELECT credential FROM massive_options_connection').get().credential.includes(key));
    assert.deepEqual(await load(),{status:'ok',bars:[[Date.parse('2026-10-27T15:12:00Z')/1000,.54,.55,.52,.58,6]]});
    assert.equal(calls[1].searchParams.get('as_of'),'2026-10-27');
    assert.equal((await load({...basic,strike:771})).status,'archive-contract');
    upstreamStatus=429;
    assert.equal((await load()).status,'archive-limit');
    assert.equal(calls.length,5);
    clock+=60_001;
    assert.equal((await load()).status,'archive-limit');
    assert.equal(calls.length,5);
    clock+=10_000;upstreamStatus=401;
    const failure=await settings('POST');
    assert.equal(failure.statusCode,400);
    assert.ok(!JSON.stringify(failure.body).includes(key));
    assert.deepEqual((await settings('GET')).body,{configured:true});
    assert.deepEqual((await settings('DELETE')).body,{configured:false});
  }finally{db.close();}
});
