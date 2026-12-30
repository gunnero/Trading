import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {createOptionPaper,createOptionsChain} from '../server/options-chain.mjs';
import {createChainFeed,parseSelection} from '../server/chain-feed.mjs';
import {quoteState,spread,chainClock,daysToExpiry,closest} from '../src/data/option-chain.mjs';
import {openAt,sampleChain} from './fixtures/chain.mjs';

test('New York option sessions, early close, actual calendar days and strike choice',()=>{
  assert.equal(chainClock(Date.parse('2026-11-27T18:10Z')).open,true);
  assert.equal(chainClock(Date.parse('2026-11-27T18:15Z')).open,false);
  assert.equal(chainClock(Date.parse('2026-12-12T10:00Z')).open,false);
  assert.equal(daysToExpiry('2026-12-12','2026-12-14'),2);
  assert.equal(closest([701,702,703],702.35),702);
  assert.equal(spread({bid:4,ask:3}),null);
  assert.equal(spread({bid:4,ask:6}).percent,40);
  for(const q of ['symbol=TSLA','symbol=QQQ&expiry=2026-02-29','symbol=SPY&center=NaN'])
    assert.throws(()=>parseSelection(new URLSearchParams(q)),{status:400});
});

function rig(t){
  const db=new DatabaseSync(':memory:');
  const row=sampleChain().contracts[8];
  let time=openAt;
  const feed={resolve(key){assert.equal(key,row.key);return row;}};
  const book=createOptionPaper(db,feed,()=>time);
  const buy={revision:0,action:'buy',key:row.key,quantity:2,price:row.ask,confirm:true,fee:.65};
  t.after(()=>db.close());
  return {db,row,feed,book,buy,setTime:n=>time=n};
}

test('Offline picks persist, unconfirmed, frozen, stale, delayed or too large fills fail closed',t=>{
  const {book,row,feed,db,buy}=rig(t);
  for(const patch of [{confirm:false},{quantity:0},{quantity:16},{quantity:.1},{fee:-1},{price:4}]){
    assert.throws(()=>book.change({...buy,...patch}));
  }
  for(const patch of [{mode:2},{mode:3},{mode:4},{mode:null},{issue:354},{askAt:openAt-16000},
    {bidAt:null},{askSize:null},{askSizeAt:openAt-16000},{bid:10}]){
    const original={...row};
    Object.assign(row,patch);
    assert.throws(()=>book.change(buy),{status:409});
    Object.assign(row,original);
    delete row.issue;
  }
  row.mode=2;
  book.change({...buy,action:'save'});
  assert.equal(createOptionPaper(db,feed,Date.now).read().picks.length,1);
  assert.throws(()=>book.change({...buy,action:'remove'}),{status:409});
  assert.equal(book.change({...buy,action:'remove',revision:1}).picks.length,0);
});

test('A long option fills at ask, closes once at bid, and charges per-contract fees on each side',t=>{
  const {book,row,buy}=rig(t);
  const entry=book.change(buy).positions[0];
  assert.equal(entry.entry.price,4.61);
  assert.throws(()=>book.change(buy),{status:409});
  row.bid=5.10;row.ask=5.16;
  const exit={...buy,action:'sell',position:entry.id,revision:1,price:5.10};
  assert.throws(()=>book.change({...exit,quantity:1}),{status:409});
  assert.equal(book.change(exit).positions[0].net,95.4);
  assert.throws(()=>book.change({...exit,revision:2}),{status:409});
});

test('Expired, weekend and late quotes cannot produce a simulated execution',t=>{
  const {book,row,buy,setTime}=rig(t);
  for(const time of [Date.parse('2026-12-12T16:00Z'),Date.parse('2026-12-15T16:00Z')]){
    setTime(time); row.bidAt=time;row.askAt=time;
    assert.throws(()=>book.change(buy),{status:409});
  }
  assert.equal(quoteState(row,chainClock(openAt),openAt),'Stale');
});

test('One TWS worker switches generations, hides internal IDs and rejects late or disconnected replies',t=>{
  const child=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stdin:new PassThrough(),kill(){}});
  const feed=createChainFeed({python:'/test',port:'17496',clientId:75,now:()=>openAt,launch:()=>child});
  t.after(feed.close);
  const view={symbol:'SPY',center:0,expiry:''},other={...view,symbol:'QQQ'};
  const emit=(generation,id)=>child.stdout.write(JSON.stringify({generation,expiry:'20261214',dates:['20261214'],
    window:[702],strikes:[702],contracts:[{id,right:'C',strike:702}],at:openAt})+'\n');
  feed.read(view,true);emit(1,9);
  const row=feed.read(view).contracts[0];
  assert.equal(row.id,undefined);
  assert.equal(feed.resolve(row.key).id,9);
  assert.equal(feed.read(other).status,'other');
  feed.read(other,true);emit(1,9);
  assert.equal(feed.read(other).status,'loading');
  assert.throws(()=>feed.resolve(row.key),{status:409});
  emit(2,10);
  assert.equal(feed.read(other).contracts[0].symbol,'QQQ');
  child.emit('close');
  assert.equal(feed.read(other).status,'offline');
});

test('Premium history uses only the selected verified contract and a separate ephemeral cache',async t=>{
  const {db,row}=rig(t);
  const service=createOptionsChain({db,now:()=>openAt,feed:{close(){},resolve(key){
    assert.equal(key,row.key);return {...row,id:888};}},load:async query=>{
      assert.equal(query.conId,888);assert.equal(query.multiplier,100);assert.equal(query.right,'C');
      return {status:'ok',bars:[[openAt/1000-120,3,4,2,5,30]]};
    }});
  t.after(service.close);
  let data;
  await service.middleware({url:'/api/options/history?key='+row.key+'&frame=2m',method:'GET'},
    {setHeader(){},end(raw){data=JSON.parse(raw);}},assert.fail);
  assert.equal(data.candles[0].ohlc[1],4);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name='option_chart_history'").get(),undefined);
});

test('An incomplete window can be retried and the same selection reopens in frozen mode after close',t=>{
  const child=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stdin:new PassThrough(),kill(){}});
  let now=Date.parse('2026-12-14T21:14:59Z');
  const feed=createChainFeed({python:'/test',port:'17496',clientId:75,now:()=>now,launch:()=>child});
  t.after(feed.close);
  const view={symbol:'SPY',center:0,expiry:''};
  const commands=[];
  child.stdin.on('data',line=>commands.push(JSON.parse(line)));
  feed.read(view,true);
  assert.equal(commands[0].mode,1);
  child.stdout.write(JSON.stringify({generation:1,error:'listing'})+'\n');
  assert.equal(feed.read(view).status,'unavailable');
  assert.equal(feed.read(view,true).status,'loading');
  assert.equal(commands.length,2);
  child.stdout.write(JSON.stringify({generation:2,expiry:'20261214',dates:['20261214'],
    window:[702],strikes:[702],contracts:[{id:9,right:'C',strike:702}],at:now})+'\n');
  const row=feed.read(view).contracts[0];
  now+=1000;
  assert.equal(feed.read(view).status,'loading');
  assert.equal(commands[2].mode,2);
  assert.equal(commands[2].first,'20261215');
  assert.throws(()=>feed.resolve(row.key),{status:409});
});

test('Paper changes require JSON, the current revision and a verified contract from the server',async t=>{
  const {db,row}=rig(t);
  const service=createOptionsChain({db,now:()=>openAt,feed:{close(){},resolve(key){
    if(key!==row.key)throw Object.assign(Error('Select a contract'),{status:409});
    return row;
  }}});
  t.after(service.close);
  async function post(body,type='application/json'){
    const req=Object.assign(new PassThrough(),{url:'/api/options/paper',method:'POST',headers:{'content-type':type}});
    req.end(body);
    const res={setHeader(){},end(raw){this.data=JSON.parse(raw);}};
    await service.middleware(req,res,assert.fail);
    return res;
  }
  assert.equal((await post('[]')).statusCode,400);
  assert.equal((await post('{}','text/plain')).statusCode,415);
  assert.equal((await post('x'.repeat(4097))).statusCode,413);
  const pick={action:'save',revision:0,key:row.key,symbol:'QQQ',strike:100};
  assert.equal((await post(JSON.stringify({...pick,key:'unverified'}))).statusCode,409);
  const result=await post(JSON.stringify(pick));
  assert.equal(result.statusCode,200);
  assert.equal(result.data.picks[0].symbol,'SPY');
  assert.equal(result.data.picks[0].strike,702);
  assert.equal((await post(JSON.stringify(pick))).statusCode,409);
});

test('TWS worker validates legs, separates OI and frozen quotes, releases lines and retries missing legs',t=>{
  const path=fileURLToPath(new URL('./fixtures/chain-worker.py',import.meta.url));
  const result=spawnSync('python3',['-I','-B',path],{encoding:'utf8',timeout:5000});
  if(result.error?.code==='ENOENT')return t.skip('Python 3 is unavailable');
  assert.ifError(result.error);
  assert.equal(result.status,0,result.stderr);
});

test('comparison data is separate from actionable contracts and rejects mismatched legs',t=>{
  const child=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stdin:new PassThrough(),kill(){}});
  const feed=createChainFeed({python:'/test',port:'17496',clientId:75,now:()=>openAt,launch:()=>child});
  t.after(feed.close);
  const view={symbol:'SPY',center:0,expiry:'',aggregate:true};
  const C={symbol:'SPY',strike:702,right:'C',id:888,key:'excluded',mode:1,volume:4,expiry:'20261215'};
  const P={...C,right:'P',id:889};
  const peer={symbol:'QQQ',mode:1,last:611,id:900};
  const emit=comparisons=>child.stdout.write(JSON.stringify({generation:1,expiry:'20261214',dates:['20261214','20261215'],
    window:[702],strikes:[702],contracts:[{id:8,right:'C',strike:702}],at:openAt,comparisons})+'\n');
  feed.read(view,true);
  emit({C,P,peer});
  const {comparisons,contracts}=feed.read(view);
  assert.equal(comparisons.pair[0].expiry,'2026-12-15');
  assert.equal(comparisons.pair[1].volume,4);
  assert.equal(comparisons.peer.last,611);
  assert.equal(comparisons.peer.id,undefined);
  assert.equal(comparisons.pair[0].id,undefined);
  assert.equal(comparisons.pair[0].key,undefined);
  assert.deepEqual(feed.currentKeys(),[contracts[0].key]);
  assert.throws(()=>feed.resolve('excluded'),{status:409});
  emit({C,P:{...P,strike:703},peer:{...peer,mode:3}});
  assert.deepEqual(feed.read(view).comparisons,{});
  assert.equal(feed.read(view).status,'ready');
});
