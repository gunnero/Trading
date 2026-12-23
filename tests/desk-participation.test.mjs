import assert from 'node:assert/strict';
import {test} from 'node:test';
import {PassThrough} from 'node:stream';
import {EventEmitter} from 'node:events';
import {spawnSync} from 'node:child_process';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readInternals,createInternalsEndpoint} from '../server/market-internals.mjs';
import {internalState,ibkrInternals} from '../server/ibkr-internals.mjs';
import {addObservations,normalizeSeries} from '../src/data/market-internals.mjs';
import {participationSeries} from '../src/data/participation.mjs';
import {tradingDay} from '../src/data/market-session.mjs';

const sessionDate='2026-12-10',day=tradingDay(sessionDate);
const at=Date.parse(day.open)+300000;
function sample(position,tick,extra={}){
  return {source:'Test provider',exchange:'NYSE',sessionDate,observedAt:new Date(at+position*1000).toISOString(),
    tick,authorized:true,mapped:true,delaySeconds:0,breadth:{advancing:40,declining:30,unchanged:30,total:100},...extra};
}
test('series require coherent authorization, mappings, source, date, exchange, counts, frame and unique timestamps',()=>{
  const first=sample(0,0);
  const values=normalizeSeries([sample(60,-7),first,sample(30,1)],at+61000);
  assert.deepEqual(values.map(x=>x.tick),[0,1,-7]);
  for(const bad of [{authorized:false},{mapped:false},{exchange:'NASDAQ'},{source:'Other'},{observedAt:first.observedAt},
    {sessionDate:'2026-12-09'},{add:3}])assert.throws(()=>normalizeSeries([first,sample(60,1,bad)],at+61000));
  assert.throws(()=>normalizeSeries([first],at+86400000));
  assert.equal(normalizeSeries([first],at+86400000,true)[0].status,'closed');
  assert.throws(()=>normalizeSeries(Array(1601).fill(first),at));
  const buckets=addObservations([],values);
  assert.deepEqual(buckets.map(x=>x.tick),[1,-7]);
  assert.deepEqual(addObservations(buckets,[values[0]]),buckets);
  assert.equal(addObservations(buckets,[{...values[0],source:'New'}]).length,1);
});

test('server accepts bounded arrays larger than a single object and strips unrelated data',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'desk-history-'));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  const path=join(dir,'history.json');
  const data=Array.from({length:60},(_,i)=>sample(i,2,{untrusted:'ignored'}));
  await writeFile(path,JSON.stringify(data));
  const result=await readInternals(path,at+61000);
  assert.equal(result.history.length,60);
  assert.equal(result.history[0].untrusted,undefined);
  await writeFile(path,' '.repeat(1024*1024)+JSON.stringify(data));
  assert.equal((await readInternals(path,at+61000)).status,'unavailable');
});

test('chart uses actual session times, separate coverage and no made-up zeros',()=>{
  const samples=normalizeSeries([sample(0,0),sample(60,null),sample(300,-1)],at+301000);
  const points=participationSeries(samples,'tick').points;
  assert.equal(points.length,2);
  assert.equal(points[1].at-points[0].at,300000);
  assert.equal(points[0].y,0);
  assert.equal(participationSeries(samples,'rising').max,40);
  assert.equal(participationSeries(samples,'vwap'),null);
  assert.equal(participationSeries([{day:sessionDate,last:at,used:25,up:10,total:100}],'rising').max,40);
});

test('TWS requires a live subscription mode for each request and rejects stale, invalid and wrong-side ticks',()=>{
  const state=internalState('NYSE',day);
  const price=(request,tick,value,received=at)=>state.ingest({event:'price',request,tick,value,received},at);
  price(2,4,99);
  assert.equal(state.read(at).point,null);
  for(const request of [1,2,3])state.ingest({event:'mode',request,mode:1},at);
  price(1,1,1500);price(1,2,1200);price(2,4,-44);price(3,4,.81);
  price(1,0,99);price(2,1,999);price(3,9,99);
  const point=state.read(at).point;
  assert.deepEqual(point.issuesCount,{advancing:1500,declining:1200});
  assert.equal(point.breadth,null);
  assert.deepEqual([point.add,point.tick,point.trin],[300,-44,.81]);
  assert.equal(state.read(at+91000).point,null);
  state.ingest({event:'mode',request:2,mode:3},at);
  price(2,4,6);
  price(1,1,-1);price(3,4,0);
  assert.equal(state.read(at).point,null);
});

test('authenticated opt-in only, request errors stop the worker and do not retry that session',async()=>{
  let time=at,kills=0,starts=0;
  const out=new PassThrough();
  const provider=ibkrInternals({python:'/mock-python',port:'4001',clientId:79,now:()=>time,launch:(_python,args)=>{
    assert.deepEqual(args.slice(-3),['4001','79','NYSE']);
    starts++;
    return Object.assign(new EventEmitter(),{stdout:out,kill:()=>kills++});
  }});
  const endpoint=createInternalsEndpoint(provider);
  const req={method:'POST',url:'/api/market/internals/ibkr?exchange=NYSE',auth:{session:true},headers:{'x-desk-internals':'stream'}};
  async function call(extra,status){
    let result;
    await endpoint({...req,...extra},{writeHead:code=>assert.equal(code,status),end:value=>result=JSON.parse(value)});
    return result;
  }
  try{
    await call({method:'GET'},405);
    await call({auth:null},401);
    await call({headers:{}},400);
    await call({url:req.url+'-unknown'},400);
    assert.equal(starts,0);
    assert.equal((await call({},200)).status,'connecting');
    const event=message=>out.write(JSON.stringify(message)+'\n');
    event({event:'ready'});
    for(const request of [1,2,3])event({event:'issue',request,code:354,unexpected:'discard'});
    const denied=await call({},200);
    assert.deepEqual(denied.issues,{add:354,tick:354,trin:354});
    assert.equal(denied.status,'denied');
    assert.equal(kills,1);
    time+=600000;
    assert.equal((await call({},200)).status,'denied');
    assert.equal(starts,1);
    time=Date.parse(day.close);
    assert.equal((await call({},200)).status,'closed');
  }finally{endpoint.close();}
});

test('Python bridge requests only fixed, non-regulatory, streaming indicator contracts',()=>{
  const result=spawnSync('python3',['-I','-B','-c',String.raw`
import contextlib, io, sys, types, runpy
class Client:
    def __init__(self, _): self.sent=[]
    def reqMarketDataType(self, mode): assert mode==1
    def reqMktData(self, request, contract, tick, snapshot, regulatory, options):
        assert snapshot is False and regulatory is False and not tick and not options
        assert contract.secType=='IND' and contract.currency=='USD'
        self.sent.append((request,contract.symbol,contract.exchange))
for mod in ('ibapi','ibapi.client','ibapi.contract','ibapi.wrapper'):
    sys.modules[mod]=types.ModuleType(mod)
sys.modules['ibapi.client'].EClient=Client
sys.modules['ibapi.wrapper'].EWrapper=type('Wrapper',(),{})
sys.modules['ibapi.contract'].Contract=type('Contract',(),{})
bridge=runpy.run_path('server/ibkr-internals.py')['Internals']
for exchange,suffix in [('NYSE','NYSE'),('NASDAQ','NASD')]:
    worker=bridge(exchange)
    with contextlib.redirect_stdout(io.StringIO()):
        worker.nextValidId(42)
        worker.nextValidId(43)
    assert worker.sent==[(1,'AD-'+suffix,exchange),(2,'TICK-'+suffix,exchange),(3,'TRIN-'+suffix,exchange)]
`],{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
});
