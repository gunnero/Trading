import {test} from 'node:test';
import assert from 'node:assert/strict';
import {displayProfile} from '../src/data/display-profile.mjs';
import {providerStatus} from '../server/provider-status.mjs';
import {createOptionFlow} from '../server/option-flow.mjs';

const pages=['options','ask'];
const layout=['markets','move','chart','setup','briefing','watch'].map(id=>({
  id,size:id==='watch'?'5':id==='chart'?'standard':'full',visible:true
}));
const profile={layout,menu:{order:pages,pinned:['ask']},density:'extra'};
const file={format:2,...profile,profiles:{Research:profile},theme:'dark',colors:{green:'',red:'Coral',amber:'Slate',primary:'Ocean'},
  shortcuts:{commands:'K',ask:'7'},displayTime:{timeZone:'Europe/Skopje',hourCycle:'h23'}};

test('Display exports support earlier layouts and explicitly selected preferences',()=>{
  assert.deepEqual(displayProfile(file,pages),file);
  assert.deepEqual(displayProfile({format:1,...profile},pages),{format:1,...profile});
});

test('Existing profiles gain Flow after Options Chain without losing order or pins',()=>{
  const order=['ask','options'],destinations=['options','options/flow','ask'];
  const migrated=displayProfile({...file,menu:{...file.menu,order}},destinations);
  assert.deepEqual(migrated.menu,{order:['ask','options','options/flow'],pinned:['ask']});
  assert.deepEqual(migrated.profiles.Research.menu,{order:destinations,pinned:['ask']});
  assert.throws(()=>displayProfile({...file,menu:{order:['options','options'],pinned:[]}},destinations));
  assert.deepEqual(order,['ask','options']);
});

test('Display imports reject unknown fields, repeated destinations, hidden dashboards and untrusted commands',()=>{
  for(const input of [
    {token:'secret'}, {profiles:{Research:{...profile,account:1}}}, {layout:[{...layout[0],account:1},...layout.slice(1)]},
    {menu:{order:['ask','ask'],pinned:[]}}, {menu:{order:pages,pinned:['bad']}}, {shortcuts:{commands:'K',ask:'K'}},
    {shortcuts:{commands:'Meta+Q'}}, {shortcuts:{'https://example.test':'1'}}, {displayTime:{...file.displayTime,token:'secret'}},
    {layout:layout.map(row=>({...row,visible:false}))}, {colors:{...file.colors,green:'#111'}}, {density:'invalid'},
    {profiles:JSON.parse('{"__proto__":{}}')}
  ])assert.throws(()=>displayProfile({...file,...input},pages));
});

test('Provider summary is read-only, omits financial data and credentials and isolates provider failures',()=>{
  const at='2026-12-21T13:00:00.000Z';
  let reads=0;
  const handler=providerStatus({
    portfolios:{read(){reads++;return {data:{accounts:[
      {platform:'Trading 212',connected:true,lastSuccess:at,error:'secret',label:'secret',snapshot:{secret:true}},
      {platform:'Trading 212',connected:false,lastSuccess:'2026-12-22T13:00:00Z'}]}};}},
    optionChain:{flowStatus:()=>({state:'observed',lastSuccess:at,token:'secret',rows:[{secret:true}]})},
    massive:{providerStatus(){throw Error('secret');}},assistant:{providerStatus:()=>({state:'blocked',message:'secret'})}
  });
  function call(auth,method='GET'){
    const headers={};
    const res={setHeader(k,v){headers[k]=v;},end(s){return {code:this.statusCode||200,headers,body:JSON.parse(s)};}};
    return handler({url:'/api/provider-status',auth,method},res);
  }
  assert.equal(call().code,401);
  assert.equal(call({session:{}},'POST').code,405);
  assert.equal(reads,0);
  const {headers,body}=call({session:{}});
  assert.match(headers['Cache-Control'],/no-store/);
  assert.deepEqual(body,{trading212:{state:'failed',lastSuccess:at},whales:{state:'observed',lastSuccess:at},
    openai:{state:'blocked',lastSuccess:null},massive:{state:'unknown',lastSuccess:null}});
});

test('Checking trade feed access is passive and a denied retry preserves the last successful time',async()=>{
  let now=Date.parse('2026-12-21T13:00:00Z'),calls=0;
  const flow=createOptionFlow({now:()=>now,request:async()=>++calls===1?Response.json({data:[]}):new Response('',{status:403})});
  assert.equal(flow.status().state,'disconnected');
  flow.configure({token:'fake-value'});
  assert.equal(flow.status().state,'configured');
  assert.equal(calls,0);
  const assets=new Map([['QQQ',{symbol:'QQQ'}]]);
  await flow.read(assets);
  assert.equal(flow.status().state,'observed');
  const saved=flow.status().lastSuccess;
  now+=60000;
  await flow.read(assets);
  assert.deepEqual(flow.status(),{state:'denied',lastSuccess:saved,lastFailure:new Date(now).toISOString()});
  assert.equal(calls,2);
  flow.close();
  assert.deepEqual(flow.status(),{state:'disconnected'});
});

test('Provider reads preserve a sanitized issue timestamp without exposing the last provider message',()=>{
  const failed='2026-12-21T16:02:14.000Z',ok='2026-12-21T15:01:00.000Z';
  const summary=providerStatus({
    portfolios:{read:()=>({data:{accounts:[{platform:'Trading 212',connected:true,lastSuccess:ok,lastAttempt:failed,error:'private'}]}})},
    massive:{providerStatus:()=>({state:'denied',lastFailure:failed,lastSuccess:ok,error:'private'})},
    optionChain:{flowStatus:()=>({state:'observed',lastSuccess:ok,lastFailure:'private'})},
    assistant:{providerStatus:()=>({state:'blocked'})}
  });
  const body=summary({url:'/api/provider-status',auth:{session:{}},method:'GET'},{setHeader(){},end:JSON.parse});
  assert.equal(body.massive.lastFailure,failed);
  assert.equal(body.trading212.lastFailure,failed);
  assert.equal(body.trading212.lastSuccess,ok);
  assert.ok(!JSON.stringify(body).includes('private'));
});
