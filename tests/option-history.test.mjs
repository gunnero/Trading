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
