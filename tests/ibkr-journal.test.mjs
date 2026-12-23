import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {openAuthStore,authMiddleware,authConfig} from '../server/auth.mjs';
import {createIbkrJournal} from '../server/ibkr-journal.mjs';
import {FLEX_BASE,flexInstant,flexXml,parseFlexReport,mergeFills,matchFills} from '../server/ibkr-flex.mjs';
import {validateJournal,validateTrade,tradeResult,journalStats} from '../src/data/journal.mjs';
import {execution,report,accepted,FLEX_TOKEN,FLEX_CONFIG} from './fixtures/ibkr-flex.mjs';

const parse=(rows,kind='activity')=>parseFlexReport(report(rows,kind),FLEX_CONFIG,kind).fills;
const exit=(overrides={})=>execution({ibExecID:'002.01',ibOrderID:'101',quantity:'-1',buySell:'SELL',openCloseIndicator:'C',dateTime:'20261124;105215',tradePrice:'2.80',ibCommission:'-0.50',...overrides});
function setup(t,fetcher){
  const directory=mkdtempSync(join(tmpdir(),'desk-ibkr-'));let clock=Date.parse('2026-11-24T16:00Z');
  const account=openAuthStore({directory}),options={fetcher:fetcher|| (async url=>new Response(url.includes('SendRequest')?accepted:report())),now:()=>clock,delay:async()=>{}};
  const service=createIbkrJournal(account,options);
  t.after(async()=>{service.close();await service.settled();account.close();rmSync(directory,{recursive:true,force:true});});
  return {service,account,directory,options,advance:(ms=16*60000)=>clock+=ms};
}
test('report timestamps preserve seconds and use the configured report timezone through DST',()=>{
  assert.equal(flexInstant('20261124;104615','America/New_York'),'2026-11-24T15:46:15.000Z');
  assert.equal(flexInstant('20261024;104615','America/New_York'),'2026-10-24T14:46:15.000Z');
  assert.equal(flexInstant('20261027;164615','Europe/Skopje'),'2026-10-27T15:46:15.000Z');
  assert.throws(()=>flexInstant('20261101;013000','America/New_York'),/ambiguous/);
  assert.throws(()=>flexInstant('20260308;023000','America/New_York'),/nonexistent/);
  assert.throws(()=>flexInstant('20261124;1046','UTC'),/seconds/);
});
test('FIFO matches partial exits, accounts/contracts and short options with exact timestamps and allocated fees',()=>{
  const fills=mergeFills([],parse([execution(),exit(),exit({ibExecID:'003.01',quantity:'-2',tradePrice:'2.00',ibCommission:'-1',dateTime:'20261124;110000'})]));
  const result=matchFills(fills);assert.equal(result.journal.trades.length,2);assert.equal(result.unmatched.length,0);
  assert.deepEqual(result.journal.trades.map(t=>t.quantity),[1,2]);assert.deepEqual(result.journal.trades.map(t=>t.fees),[1,2]);
  assert.deepEqual(result.journal.trades.map(t=>tradeResult(t).gross),[46,-68]);validateJournal(result.journal);
  const partial=matchFills(fills.slice(0,2)).journal.trades;assert.equal(partial.find(t=>!t.exitAt).quantity,2);
  const short=matchFills(mergeFills([],parse([execution({buySell:'SELL',quantity:'-3'}),exit({buySell:'BUY',quantity:'3',tradePrice:'1'})]))).journal.trades[0];
  assert.equal(short.position,'short');assert.equal(tradeResult(short).gross,402);
  const missing=matchFills(parse([exit(),exit({conid:'999',ibExecID:'different'})]));assert.equal(missing.journal.trades.length,0);assert.equal(missing.unmatched.length,2);
});
test('execution identity distinguishes identical fills and rejects changed prices while activity fees win',()=>{
  const a=parse([execution(),execution({ibExecID:'001.02'})]);const merged=mergeFills(a,a);assert.equal(merged.length,2);validateJournal(matchFills(merged).journal);
  assert.throws(()=>mergeFills(a,parse([execution({tradePrice:'2.50'})])),/changed/);
  const confirmation=parse([execution({ibCommission:'-2'})],'confirmation');assert.equal(mergeFills(a,confirmation)[0].fees,1.5);
  assert.equal(mergeFills(confirmation,a)[0].fees,1.5);
});
test('incomplete opening history never creates a partial FIFO basis; a later backfill resolves it',()=>{
  const incomplete=mergeFills([],parse([execution(),exit({quantity:'-4'})]));
  assert.equal(matchFills(incomplete).journal.trades.length,0);assert.equal(matchFills(incomplete).unmatched[0].quantity,4);
  const filled=mergeFills(incomplete,parse([execution({ibExecID:'000.01',quantity:'1',dateTime:'20261124;103000'})]));
  assert.equal(matchFills(filled).unmatched.length,0);assert.equal(matchFills(filled).journal.trades.length,2);
});
test('scheduled sync runs without any journal or settings read and stops after disconnect',async t=>{
  let calls=0;const a=setup(t,async url=>{calls++;return new Response(url.includes('SendRequest')?accepted:report());});
  a.service.start(FLEX_CONFIG);await a.service.settled();assert.equal(calls,2);
  a.service.tick();assert.equal(calls,2);a.advance();a.service.tick();await a.service.settled();assert.equal(calls,4);
  a.service.disconnect();a.advance();a.service.tick();assert.equal(calls,4);
});
test('missing fees remain unknown; malformed, unsupported and corrected option reports are not silently imported',()=>{
  assert.equal(parse([execution({ibCommission:undefined})])[0].fees,null);
  assert.equal(parse([execution({ibCommissionCurrency:'EUR'})])[0].fees,null);
  assert.equal(parse([execution({taxes:'invalid'})])[0].fees,null);
  assert.equal(parse([execution({taxes:'-2000000'})])[0].fees,null);
  assert.equal(parseFlexReport(report([execution({assetCategory:'STK'})]),FLEX_CONFIG).skipped,1);
  for(const change of [{currency:'EUR'},{ibExecID:undefined},{openCloseIndicator:undefined},{levelOfDetail:'ORDER'},{origTradeID:'42'},{transactionType:'BookTrade'},{quantity:'1.5'},{tradePrice:'NaN'},{dateTime:'bad'},{putCall:'X'}])assert.throws(()=>parse([execution(change)]));
  assert.throws(()=>parseFlexReport(report([], 'activity',{accountId:'other'}),FLEX_CONFIG),/account/);
  assert.throws(()=>parseFlexReport(report().replace('count="1"','count="2"'),FLEX_CONFIG),/incomplete/);
  assert.throws(()=>flexXml('<!DOCTYPE x [<!ENTITY x SYSTEM "file:///etc/passwd">]><x>&x;</x>'),/XML/);
  assert.throws(()=>flexXml('<broken>'),/XML/);
});
test('signed IBKR fees preserve commission rebates, tax costs and tax credits through partial fills',()=>{
  const fills=parse([
    execution({ibCommission:'0.90',taxes:'-0.30'}),
    exit({ibCommission:'-0.10',taxes:'0.40'}),
  ]);
  assert.deepEqual(fills.map(fill=>Number(fill.fees.toFixed(8))),[-0.6,-0.3]);
  const journal=matchFills(mergeFills([],fills)).journal;
  const closed=journal.trades.find(trade=>trade.exitAt);
  const open=journal.trades.find(trade=>!trade.exitAt);
  assert.equal(open.fees,-0.4);
  assert.equal(closed.fees,-0.5);
  assert.equal(tradeResult(closed).net,46.5);
  assert.equal(journalStats(journal.trades).net,46.5);
  assert.deepEqual(validateJournal(journal),journal);
  assert.throws(()=>validateTrade({...closed,firm:'Vanquish'}),/fees/);
  assert.throws(()=>validateTrade({...closed,source:'manual'}),/fees/);
});
test('Trade Confirmation field aliases and codes normalize to the same activity execution identity',()=>{
  const confirmation=execution({tradePrice:undefined,price:'2.34',ibExecID:undefined,execID:'001.01',ibOrderID:undefined,orderID:'100',openCloseIndicator:undefined,code:'O;P',ibCommission:undefined,commission:'-1.50',ibCommissionCurrency:undefined,commissionCurrency:'USD',taxes:undefined,tax:'0'});
  const fills=parse([confirmation],'confirmation');assert.equal(fills[0].fees,1.5);assert.equal(fills[0].openClose,'O');
  assert.equal(mergeFills(fills,parse([execution()])).length,1);
  for(const code of ['Ca;O','Co;O','O;C'])assert.throws(()=>parse([{...confirmation,code}],'confirmation'));
  for(const [code,event] of [['A;C','Assignment'],['Ep','Expiration'],['Ex;C','Exercise']]){
    const result=parseFlexReport(report([{...confirmation,code}],'confirmation'),FLEX_CONFIG,'confirmation');
    assert.deepEqual(result.fills,[]);
    assert.deepEqual(result.lifecycleReview,[{contractId:confirmation.conid,symbol:confirmation.underlyingSymbol,events:[event]}]);
  }
});
test('a first sync holds identifiable lifecycle contracts, imports unrelated trades and remembers the hold',async t=>{
  const affected=execution(),ordinary=execution({conid:'999',ibExecID:'004.01',ibOrderID:'104',underlyingSymbol:'SPY',ibCommission:'0.90'});
  const expired=exit({notes:'Ep;C',transactionType:'BookTrade',ibExecID:undefined,ibOrderID:undefined});
  let rows=[affected,ordinary,expired,expired];
  const a=setup(t,async url=>new Response(url.includes('SendRequest')?accepted:report(rows)));
  a.service.start(FLEX_CONFIG);await a.service.settled();
  const original=a.service.read();
  assert.equal(original.configured,true);
  assert.equal(original.state,'attention');
  assert.equal(original.executionCount,2);
  assert.deepEqual(original.journal.trades.map(trade=>trade.symbol),['SPY']);
  assert.equal(original.journal.trades[0].fees,-0.9);
  assert.deepEqual(original.unmatched,[]);
  assert.deepEqual(original.lifecycleReview,[{contractId:'123456',symbol:'QQQ',events:['Expiration']}]);

  // The event may roll out of the next report before the earlier fill does.
  rows=[affected,ordinary];
  a.advance();a.service.start();await a.service.settled();
  assert.deepEqual(a.service.read().journal,original.journal);
  assert.deepEqual(a.service.read().lifecycleReview,original.lifecycleReview);
  a.service.disconnect();
  assert.deepEqual(a.service.read().lifecycleReview,original.lifecycleReview);
});
test('a newly reported lifecycle event holds earlier saved records and corrections still stop the sync',async t=>{
  let rows=[execution()];
  const a=setup(t,async url=>new Response(url.includes('SendRequest')?accepted:report(rows)));
  a.service.start(FLEX_CONFIG);await a.service.settled();
  const trade=a.service.read().journal.trades[0];
  a.service.saveNote({id:trade.id,revision:a.service.read().revision,notes:'Review afterward',tags:[],review:{},risk:null});

  rows=[...rows,exit({transactionType:'Expiration'})];
  a.advance();a.service.start();await a.service.settled();
  const held=a.service.read();
  assert.equal(held.journal.trades.length,0);
  assert.equal(held.executionCount,1);
  assert.equal(held.lifecycleReview.length,1);
  assert.equal(JSON.parse(a.account.db.prepare('SELECT notes FROM ibkr_journal').get().notes)[trade.id].notes,'Review afterward');

  rows=[execution({notes:'Ep',code:'Co'})];
  a.advance();a.service.start();await a.service.settled();
  assert.equal(a.service.read().state,'error');
  assert.match(a.service.read().message,/correction.*Original Trade ID/);
  assert.deepEqual(a.service.read().lifecycleReview,held.lifecycleReview);
  assert.throws(()=>parse([execution({notes:'Ep',conid:'0'})]),/Conid/);
});
test('an Activity expiration closes only the matching balance at the broker-reported zero value',()=>{
  const expiration=exit({quantity:'-2',notes:'C;Ep',tradePrice:'0',proceeds:'0',ibCommission:'0',dateTime:'20261127;162000',ibExecID:undefined,ibOrderID:undefined,buySell:undefined});
  const rows=[execution(),exit(),expiration];
  const result=parseFlexReport(report(rows),FLEX_CONFIG);
  assert.deepEqual(result.lifecycleReview,[]);
  const merged=mergeFills([],result.fills);
  assert.equal(mergeFills(merged,parse(rows)).length,3);
  const expiry=matchFills(merged).journal.trades.find(trade=>trade.exitPrice===0);
  assert.equal(expiry.quantity,2);
  assert.equal(expiry.exitAt,'2026-11-27T21:20:00.000Z');
  assert.equal(expiry.exitExecutionId,'');
  assert.match(expiry.sourceLabel,/zero-value expiration/);
  assert.deepEqual([tradeResult(expiry).gross,tradeResult(expiry).net],[-468,-469]);
  assert.equal(journalStats(matchFills(merged).journal.trades).net,-424);

  const short=mergeFills([],parse([execution({buySell:'SELL',quantity:'-3'}),{...expiration,quantity:'3'}]));
  assert.equal(tradeResult(matchFills(short).journal.trades[0]).gross,702);
  for(const change of [{proceeds:undefined},{proceeds:'5'},{tradePrice:'1'},{notes:'C;Ep;A'},{openCloseIndicator:'O'},{dateTime:'20261126;162000'}]){
    const held=parseFlexReport(report([execution(),{...expiration,...change}]),FLEX_CONFIG);
    assert.equal(held.fills.length,1);
    assert.equal(held.lifecycleReview.length,1);
  }
  const duplicate=parseFlexReport(report([...rows,expiration]),FLEX_CONFIG);
  assert.equal(duplicate.fills.length,2);
  assert.deepEqual(duplicate.lifecycleReview[0].events,['Multiple expiration rows']);
  const partial=matchFills(mergeFills([],parse([execution(),expiration])));
  assert.equal(partial.journal.trades.length,0);
  assert.equal(partial.unmatched.length,1);
});
test('a resync resolves old expiration holds when the report supplies explicit zero proceeds',async t=>{
  const expiration=exit({quantity:'-3',notes:'C;Ep',tradePrice:'0',ibCommission:'0',dateTime:'20261127;162000',ibExecID:undefined,ibOrderID:undefined});
  let rows=[execution(),expiration];
  const a=setup(t,async url=>new Response(url.includes('SendRequest')?accepted:report(rows)));
  a.service.start(FLEX_CONFIG);await a.service.settled();
  assert.equal(a.service.read().lifecycleReview.length,1);
  assert.equal(a.service.read().journal.trades.length,0);
  rows=[execution(),{...expiration,proceeds:'0'}];
  a.advance();a.service.start();await a.service.settled();
  const data=a.service.read();
  assert.deepEqual(data.lifecycleReview,[]);
  assert.equal(data.expirationCount,1);
  assert.equal(data.executionCount,1);
  assert.equal(data.journal.trades[0].exitPrice,0);
  assert.equal(journalStats(data.journal.trades).net,-703.5);
});
test('automatic connection encrypts its token, uses only the fixed endpoint and survives restart/disconnect',async t=>{
  const urls=[],a=setup(t,async(url,options)=>{urls.push(url);assert.equal(options.redirect,'error');assert.ok(options.headers['User-Agent']);return new Response(url.includes('SendRequest')?accepted:report());});
  a.service.start(FLEX_CONFIG);await a.service.settled();assert.equal(a.service.status().configured,true);assert.equal(a.service.read().journal.trades.length,1);
  assert.ok(urls.every(url=>url.startsWith(FLEX_BASE)));assert.equal(JSON.stringify(a.service.read()).includes(FLEX_TOKEN),false);
  a.account.db.exec('PRAGMA wal_checkpoint(FULL)');assert.equal(readFileSync(join(a.directory,'auth.sqlite')).includes(Buffer.from(FLEX_TOKEN)),false);
  assert.throws(()=>a.service.start(),/wait/);
  const restored=createIbkrJournal(a.account,a.options);assert.equal(restored.read().journal.trades.length,1);assert.throws(()=>restored.start(),/wait/);
  a.advance();restored.start();await restored.settled();assert.equal(restored.read().journal.trades.length,1);
  restored.disconnect();assert.equal(restored.status().configured,false);assert.equal(restored.read().journal.trades.length,1);restored.close();
});
test('bad credentials, provider errors, oversized reports and failed replacements preserve trades and conceal upstream secrets',async t=>{
  let mode='ok';const a=setup(t,async url=>{
    if(mode==='network')throw Error(FLEX_TOKEN);
    if(mode==='oversize')return new Response('x'.repeat(8_000_001));
    if(mode==='token')return new Response(`<FlexStatementResponse><Status>Fail</Status><ErrorCode>1012</ErrorCode><ErrorMessage>${FLEX_TOKEN}</ErrorMessage></FlexStatementResponse>`);
    return new Response(url.includes('SendRequest')?accepted:report());
  });
  a.service.start(FLEX_CONFIG);await a.service.settled();const original=a.service.read().journal;
  for(mode of ['network','oversize','token']){a.advance();a.service.start({...FLEX_CONFIG,token:'999999999999'});await a.service.settled();assert.equal(a.service.status().configured,true);assert.deepEqual(a.service.read().journal,original);assert.equal(a.service.status().state,'error');assert.equal(JSON.stringify(a.service.status()).includes(FLEX_TOKEN),false);}
});
test('a failed first connection uses a one-minute manual retry and then keeps the automatic sync interval',async t=>{
  let calls=0;
  let ready=false;
  const a=setup(t,async url=>{
    calls++;
    return new Response(url.includes('SendRequest')?accepted:ready?report():'"Account ID","Quantity"\n"U1234567","3"');
  });
  a.service.start(FLEX_CONFIG);await a.service.settled();
  const status=a.service.status();
  assert.equal(status.configured,false);
  assert.match(status.message,/Activity Flex Query.*non-XML report.*Format to XML/);
  assert.equal(Date.parse(status.nextAt)-Date.parse(status.lastAttempt),60_000);
  a.advance(59_999);assert.throws(()=>a.service.start(FLEX_CONFIG),/wait/);
  a.advance(1);a.service.tick();
  assert.equal(calls,2);
  ready=true;a.service.start(FLEX_CONFIG);await a.service.settled();
  const connected=a.service.status();
  assert.equal(connected.configured,true);
  assert.equal(Date.parse(connected.nextAt)-Date.parse(connected.lastSuccess),15*60_000);
});
test('disconnect after automatic failure allows manual reconnect one minute after that attempt',async t=>{
  let rejected=false;
  const a=setup(t,async url=>new Response(rejected
    ?`<FlexStatementResponse><Status>Fail</Status><ErrorCode>1013</ErrorCode><ErrorMessage>${FLEX_TOKEN}</ErrorMessage></FlexStatementResponse>`
    :url.includes('SendRequest')?accepted:report()));
  a.service.start(FLEX_CONFIG);await a.service.settled();
  const original=a.service.read().journal;
  rejected=true;a.advance();a.service.tick();await a.service.settled();
  const failed=a.service.status(),at=Date.parse(failed.lastAttempt);
  assert.match(failed.message,/Activity Flex Query.*1013.*IP restriction/);
  assert.ok(!JSON.stringify(failed).includes(FLEX_TOKEN));
  assert.equal(Date.parse(failed.nextAt),at+900_000);
  a.advance(35_000);
  assert.equal(Date.parse(a.service.disconnect().nextAt),at+60_000);
  a.advance(24_999);assert.throws(()=>a.service.start(FLEX_CONFIG),/wait/);
  rejected=false;a.advance(1);a.service.start(FLEX_CONFIG);await a.service.settled();
  assert.equal(a.service.status().configured,true);
  assert.equal(a.service.status().flexCode,undefined);
  assert.deepEqual(a.service.read().journal,original);
});
test('explicit Flex limits stop polling, preserve the longer wait and never echo provider text',async t=>{
  let code,calls=0;
  const a=setup(t,async url=>{
    calls++;
    return new Response(url.includes('SendRequest')?accepted:
      `<FlexStatementResponse><Status>Fail</Status><ErrorCode>${code}</ErrorCode><ErrorMessage>${FLEX_TOKEN}</ErrorMessage></FlexStatementResponse>`);
  });
  for(code of ['1018','1025',FLEX_TOKEN]){
    calls=0;a.service.start(FLEX_CONFIG);await a.service.settled();
    const status=a.service.disconnect();
    assert.equal(calls,2);
    assert.ok(!JSON.stringify(status).includes(FLEX_TOKEN));
    if(code!==FLEX_TOKEN){
      assert.equal(status.flexCode,code);
      assert.equal(Date.parse(status.nextAt)-Date.parse(status.lastAttempt),900_000);
      a.advance(60_000);assert.throws(()=>a.service.start(FLEX_CONFIG),/wait/);
    }else assert.equal(status.flexCode,undefined);
    a.advance();
  }
});
test('the shorter first-connection retry also applies to a failure saved by the previous release',async t=>{
  const a=setup(t),failedAt=a.options.now();
  a.account.db.prepare('UPDATE ibkr_journal SET result=?,next_at=?').run(JSON.stringify({state:'error',lastAttempt:new Date(failedAt).toISOString()}),failedAt+15*60_000);
  assert.equal(Date.parse(a.service.status().nextAt),failedAt+60_000);
  a.advance(60_000);a.service.start(FLEX_CONFIG);await a.service.settled();
  assert.equal(a.service.status().configured,true);
});
test('report diagnostics distinguish an optional query failure from Activity and keep upstream data private',async t=>{
  let body;
  const a=setup(t,async url=>{
    const {pathname,searchParams}=new URL(url);
    if(pathname.endsWith('SendRequest'))return new Response(searchParams.get('q')==='222'?accepted.replace('12345','67890'):accepted);
    return new Response(searchParams.get('q')==='67890'?body:report());
  });
  a.service.start(FLEX_CONFIG);await a.service.settled();
  const original=a.service.read().journal;
  for(const [response,diagnostic] of [
    [`<!DOCTYPE html><html>${FLEX_TOKEN}</html>`,/web page/],
    [`PK\x03\x04${FLEX_TOKEN}`,/ZIP file/],
    [`<FlexQueryResponse>${FLEX_TOKEN}`,/unreadable XML/],
    ['x'.repeat(8_000_001),/exceeds 8 MB/],
  ]){
    body=response;
    a.advance();a.service.start({...FLEX_CONFIG,confirmationQueryId:'222'});await a.service.settled();
    const status=a.service.status();
    assert.match(status.message,/^Trade Confirmation Flex Query/);
    assert.match(status.message,diagnostic);
    assert.equal(status.message.includes(FLEX_TOKEN),false);
    assert.deepEqual(a.service.read().journal,original);
  }
});
test('notes use revision checks and survive sync, partial closure and reconnect',async t=>{
  let rows=[execution()];const a=setup(t,async url=>new Response(url.includes('SendRequest')?accepted:report(rows)));
  a.service.start(FLEX_CONFIG);await a.service.settled();let data=a.service.read(),trade=data.journal.trades[0];
  const input={id:trade.id,revision:data.revision,notes:'Waited for retest',tags:['Followed plan'],review:{break:true},risk:null};
  a.service.saveNote(input);assert.throws(()=>a.service.saveNote(input),/changed/);
  rows.push(exit());a.advance();a.service.start();await a.service.settled();data=a.service.read();assert.equal(data.journal.trades.length,2);assert.ok(data.journal.trades.every(t=>t.notes===input.notes));
  assert.throws(()=>a.service.start({...FLEX_CONFIG,accountId:'UOTHER'}),/wait/);a.advance();assert.throws(()=>a.service.start({...FLEX_CONFIG,accountId:'UOTHER'}),/identity/);
});
test('owner authentication, origin and CSRF gate all connection and note mutations',async t=>{
  const a=setup(t,async url=>new Response(url.includes('SendRequest')?accepted:report([execution(),exit({quantity:'-3'})])));
  const gate=authMiddleware(a.account),server=createServer((req,res)=>gate(req,res,()=>a.service.middleware(req,res,()=>{res.statusCode=404;res.end();})));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
  const origin=`http://127.0.0.1:${server.address().port}`,endpoint=origin+'/api/settings/ibkr-journal';
  assert.equal((await fetch(endpoint)).status,401);assert.equal((await fetch(origin+'/api/journal/ibkr')).status,401);
  const session=a.account.newSession(),headers={Cookie:authConfig().cookieName+'='+session.token,Origin:origin,'Content-Type':'application/json','X-Opening-Bell-Client':'web'};
  assert.equal((await fetch(endpoint,{method:'POST',headers,body:JSON.stringify(FLEX_CONFIG)})).status,403);
  headers['X-CSRF-Token']=a.account.csrf(session.row.id);
  assert.equal((await fetch(endpoint,{method:'POST',headers:{...headers,Origin:'https://other.invalid'},body:JSON.stringify(FLEX_CONFIG)})).status,403);
  assert.equal((await fetch(endpoint,{method:'POST',headers,body:JSON.stringify({...FLEX_CONFIG,timeZone:'Europe/Skopje'})})).status,202);await a.service.settled();
  const result=await(await fetch(origin+'/api/journal/ibkr',{headers})).json();assert.equal(result.journal.trades.length,1);assert.equal(JSON.stringify(result).includes(FLEX_TOKEN),false);
  const [original]=result.journal.trades;
  a.service.saveNote({id:original.id,revision:result.revision,notes:'Saved review',tags:['Followed plan'],review:{break:true},risk:null});
  const revision=a.service.status().revision,patch=(overrides={},requestHeaders=headers)=>fetch(endpoint,{method:'PATCH',headers:requestHeaders,
    body:JSON.stringify({revision,timeZone:'America/New_York',confirmed:true,...overrides})});
  assert.equal((await patch({},{})).status,401);
  assert.equal((await patch({},{...headers,'X-CSRF-Token':'invalid'})).status,403);
  assert.equal((await patch({revision:revision-1})).status,409);
  assert.equal((await patch({confirmed:false})).status,400);
  const correction=await patch();
  assert.equal(correction.status,200);
  assert.equal((await correction.json()).config.timeZone,'America/New_York');
  const [corrected]=a.service.read().journal.trades;
  assert.deepEqual([original.entryAt,corrected.entryAt,corrected.exitAt],['2026-11-24T09:46:15.000Z','2026-11-24T15:46:15.000Z','2026-11-24T15:52:15.000Z']);
  assert.equal(corrected.id,original.id);
  assert.equal(corrected.notes,'Saved review');
  assert.deepEqual(tradeResult(corrected),tradeResult(original));
  a.advance();a.service.start();await a.service.settled();
  assert.equal(a.service.status().state,'ok');
  assert.deepEqual(a.service.read().journal.trades,[corrected]);
});

test('risk coverage excludes unmatched exits, withheld contracts and disconnected accounts',t=>{
  const {service,account}=setup(t);
  assert.equal(service.optionSnapshot().coverage.complete,false);
  const insert=account.db.prepare('UPDATE ibkr_journal SET credential=?, result=?, fills=? WHERE id=1');
  insert.run('fixture',JSON.stringify({state:'ok'}),JSON.stringify(parse([exit()])));
  assert.deepEqual(service.optionSnapshot().coverage,{unmatched:1,withheld:0,complete:false});
  insert.run('fixture',JSON.stringify({state:'ok',lifecycleReview:[{contractId:42}]}),'[]');
  assert.deepEqual(service.optionSnapshot().coverage,{unmatched:0,withheld:1,complete:false});
  insert.run('fixture',JSON.stringify({state:'ok'}),JSON.stringify(parse([execution()])));
  assert.equal(service.optionSnapshot().coverage.complete,true);
  assert.deepEqual(service.optionTrades(),service.optionSnapshot().trades);
});
