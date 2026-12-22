import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {comparison,latestExpiries,strikeOrder} from '../src/data/expiry-workspace.mjs';
import {filtered} from '../src/data/print-filters.mjs';
import {normalizeTrades} from '../server/option-flow.mjs';
import {livePositions} from '../server/live-positions.mjs';
import {optionRisk} from '../server/option-risk.mjs';
import {sampleChain,openAt} from './fixtures/chain.mjs';

test('ranked strike windows preserve call/put pairs, missing quotes last and original ordering',()=>{
  const {window,contracts,clock}=sampleChain();
  for(const row of contracts)row.volumeAt=openAt;
  const last=contracts.find(c=>c.strike===window.at(-1)&&c.right==='C');
  last.volumeAt=openAt-300001;
  const reversed=[...window].reverse();
  assert.deepEqual(strikeOrder(window,'descending',contracts,clock,openAt),reversed);
  assert.deepEqual(strikeOrder(window,'C-volume',contracts,clock,openAt),[...reversed.slice(1),reversed[0]]);
  assert.deepEqual(strikeOrder(window,'P-volume',contracts,clock,openAt),reversed);
  assert.deepEqual(strikeOrder(window,'P-oi',contracts,clock,openAt+16000),window);
  assert.equal(window[0],698);
});
test('expiry comparison uses the last observed sample and never swaps missing strikes or sides',()=>{
  const older={expiry:'2026-12-14',at:1,spot:698,rows:[]};
  const first={...older,at:2,rows:[{strike:698,right:'C',bid:4,ask:6},{strike:700,right:'P'}]};
  const other={...first,expiry:'2026-12-15',spot:null,rows:[{strike:700,right:'C',bid:7,ask:5}]};
  const samples=[...latestExpiries([first,older,other]).values()];
  assert.equal(samples.length,2);
  assert.equal(comparison(samples,'C','')[0].quote.mid,5);
  assert.equal(comparison(samples,'C','')[1].row,undefined);
  assert.equal(comparison(samples,'C','700')[0].row,undefined);
  assert.equal(comparison(samples,'C','700')[1].quote,null);
  assert.equal(comparison(samples,'P','700')[0].row.right,'P');
});
test('reported execution tags, NY time and relative size refine only qualifying provider prints',()=>{
  const trade={id:'a',underlying_symbol:'SPY',option_type:'call',strike:'620',expiry:'2026-12-14',premium:45000,
    executed_at:new Date(openAt).toISOString(),tags:['ask_side','sweep','arbitrary'],canceled:false,volume:500,open_interest:210,
    size:300,underlying_price:'611.50'};
  const {rows}=normalizeTrades([trade,{...trade,id:'b',tags:['ask_side']},{...trade,id:'c',tags:['bid_side','sweep']}],new Map([['SPY','SPY']]),openAt);
  assert.equal(rows.length,2);
  assert.deepEqual(rows[0].execution,['sweep']);
  assert.equal(filtered(rows,{from:'10:59',until:'11:00',tag:'sweep',share:'60',size:'300'}).length,1);
  for(const filters of [{share:'60.01'},{from:'11:01'},{until:'10:59'},{tag:'arbitrary'},{premium:'45001'}])
    assert.equal(filtered(rows,filters).length,0);
});

const leg={key:'contract',id:44,symbol:'SPY',right:'C',strike:700,expiry:'2026-12-14'};
const input={keys:['contract'],confirm:true};
const row={...leg,expiration:'20261214',type:'OPT',currency:'USD',multiplier:'100',quantity:-2,account:'must-not-leak'};
const monitor=(load,now=()=>openAt)=>livePositions({load,python:'/fake',port:4001,clientId:78,now,resolve:key=>key===leg.key?leg:null});
test('TWS snapshot requires explicit consent and exact contracts, masks accounts and never nets opposing positions',async()=>{
  let readings=0;
  const service=monitor(async ids=>{
    assert.deepEqual(ids,[leg.id]);
    readings++;
    return {complete:true,rows:[row,{...row,quantity:2}]};
  });
  await assert.rejects(service.read({keys:[leg.key]}),{status:400});
  await assert.rejects(service.read({...input,keys:['missing']}),{status:409});
  assert.equal(readings,0);
  assert.deepEqual(await service.read(input),{at:openAt,rows:[{key:leg.key,quantities:[-2,2]}]});
  await assert.rejects(service.read(input),{status:429});
  assert.equal(readings,1);
});
test('incomplete, delayed, conflicting, disconnected and malformed snapshots are withheld',async()=>{
  for(const invalid of [{id:45},{right:'P'},{strike:701},{quantity:0.2},{symbol:'QQQ'},{expiration:'20261215'},{currency:'EUR'},{multiplier:'10'},{type:'FOP'}])
    await assert.rejects(monitor(()=>({complete:true,rows:[{...row,...invalid}]})).read(input),{status:503});
  await assert.rejects(monitor(()=>({complete:false,rows:[row]})).read(input),{status:503});
  await assert.rejects(monitor(()=>{throw Error('Private error');}).read(input),e=>e.status===503&&!e.message.includes('Private'));
  let now=openAt;
  await assert.rejects(monitor(()=>{now+=12000;return {complete:true,rows:[row]};},()=>now).read(input),{status:503});
  const service=monitor((_,{signal})=>new Promise((_,reject)=>signal.addEventListener('abort',reject)));
  const pending=service.read(input);
  service.close();
  await assert.rejects(pending,{status:503});
});
test('Python position bridge uses only local fixtures and cancels after positionEnd',()=>{
  const output=execFileSync('python3',['-I','-B','-c',`
import json, runpy, sys, types
from decimal import Decimal
class Wrapper: pass
class Client:
    def __init__(self, delegate): self.events=[]
    def reqPositions(self): self.events.append("read")
    def cancelPositions(self): self.events.append("cancel")
    def disconnect(self): self.events.append("disconnect")
sys.modules["ibapi.client"]=types.SimpleNamespace(EClient=Client)
sys.modules["ibapi.wrapper"]=types.SimpleNamespace(EWrapper=Wrapper)
client=runpy.run_path('server/ibkr-positions.py')["PositionSnapshot"]([44])
client.nextValidId(1)
client.nextValidId(2)
client.position('private',types.SimpleNamespace(conId=1),Decimal(123),999)
leg=types.SimpleNamespace(conId=44,secType='OPT',currency='USD',symbol='SPY',right='C',lastTradeDateOrContractMonth='20261214',strike=700,multiplier='100')
client.position('private',leg,Decimal(-3),999)
assert not client.result()['complete']
client.positionEnd()
assert client.events==['read','cancel','disconnect']
print(json.dumps(client.result()))
`],{encoding:'utf8'});
  assert.equal(output.includes('private'),false);
  assert.equal(output.includes('999'),false);
  assert.deepEqual(JSON.parse(output).rows.map(r=>r.quantity),[-3]);
});

test('risk combines open Flex costs and allocated plans without reusing exited lots or merging accounts',()=>{
  const plan={...leg,id:'p',conId:44,side:'long',quantity:5,created:openAt-5000,risk:505,note:'private'};
  const fill={id:'f',conId:'44',symbol:'SPY',strike:700,expiration:'2026-12-14',optionType:'CALL',multiplier:100,account:'A',quantity:2,
    position:'long',entryPrice:3,entryAt:new Date(openAt-4000).toISOString(),exitAt:null};
  const closed={...fill,id:'closed',quantity:1,exitAt:new Date(openAt-1000).toISOString(),exitPrice:2,fees:1};
  const short={...fill,id:'other',account:'B',position:'short'};
  const links=['f','closed'].map(tradeId=>({planId:'p',tradeId,key:leg.key}));
  const result=optionRisk([fill,closed,short],[plan,{...plan,id:'expired',expiry:'2026-12-01'}],links,openAt);
  assert.deepEqual(result.accounts.map(a=>[a.account,a.long,a.premium,a.net,a.short]),[['A',2,600,-101,0],['B',0,0,0,2]]);
  assert.deepEqual(result.open.map(p=>[p.id,p.quantity,p.risk]),[['p',2,202]]);
  assert.equal(JSON.stringify(result).includes('private'),false);
  assert.equal(result.unmatched,0);
  const revised=optionRisk([{...closed,fees:null}],[plan],links,openAt);
  assert.equal(revised.accounts[0].net,null);
  assert.equal(revised.unmatched,1);
});
