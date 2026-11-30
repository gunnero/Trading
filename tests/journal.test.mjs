import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {emptyJournal,validateTrade,validateJournal,localToInstant,localStamp,journalDay,journalPeriodRange,journalDateInRange,parseJournalImport,planJournalImport,tradeResult,journalStats,journalDrawdown} from '../src/data/journal.mjs';
import {journalScore} from '../src/data/journal-score.mjs';
import {journalRecaps,recapEntryTiming,recapInsights} from '../src/data/journal-recaps.mjs';
import {compareReportGroups,groupReport,previousReportRange,reportCalendarWeeks,reportRows,reportSeries,reportStreaks,summarizeReport} from '../src/data/journal-reports.mjs';
import {initialWorkspace,openWorkspaceStore} from '../server/workspace.mjs';
import {journalDraftsMiddleware} from '../server/journal-drafts.mjs';
import {fixture,screenshotFixtures} from './fixtures/journal.mjs';
test('Three screenshot round trips reconcile to 307 gross, preserve unknown fees and unreviewed conditions',()=>{
 const rows=screenshotFixtures(),stats=journalStats(rows);assert.deepEqual(rows.map(t=>tradeResult(t).gross),[54,188,65]);assert.deepEqual(rows.map(t=>tradeResult(t).seconds),[168,640,93]);assert.equal(stats.gross,307);assert.equal(stats.net,null);assert.equal(stats.missingFees,3);assert.equal(stats.winRate,100);assert.equal(stats.profitFactor,null);assert.deepEqual(Object.values(rows[0].review),[null,null,null,null]);assert.equal(rows[0].risk,null);assert.equal(stats.series[0].cumulative,307);
});
test('Net uses explicit fees only; gross statistics exclude opens and keep zero/losses; R needs supplied risk',()=>{
 const a=fixture({fees:4,risk:30}),b=fixture({id:'loss',entryPrice:2.96,exitPrice:2.42,fees:0}),c=fixture({id:'flat',exitPrice:2.42,fees:0}),d=fixture({id:'open',exitPrice:null,exitAt:null});
 assert.equal(tradeResult(a).net,50);assert.equal(tradeResult(a).r,1.8);assert.equal(tradeResult(d).gross,null);const stats=journalStats([a,b,c,d]);assert.equal(stats.gross,0);assert.equal(stats.net,-4);assert.equal(stats.profitFactor,1);assert.equal(stats.closed,3);assert.equal(stats.open,1);assert.equal(stats.breakeven,1);assert.ok(Math.abs(stats.winRate-100/3)<1e-10);
 assert.equal(tradeResult(fixture({position:'short',entryPrice:2.96,exitPrice:2.42})).gross,54);assert.equal(tradeResult(fixture({position:'short'})).returnPct,null);
});
test('DESK Score uses closed trades after fees and exposes the six equally weighted inputs',()=>{
 const win=fixture({fees:4}),loss=fixture({entryPrice:2.96,exitPrice:2.42,fees:0,exitAt:'2026-10-26T16:25:00+01:00'});
 const flat=fixture({exitPrice:2.42,fees:0}),open=fixture({exitPrice:null,exitAt:null});
 const trades=[loss,win,flat,open],score=journalScore(trades,journalStats(trades));
 assert.equal(score.score,29);
 assert.deepEqual(score.metrics.map(metric=>metric.value),[100/3,50/54,50/54,-4/54,54,0]);
 assert.equal(score.closed,3);assert.equal(score.activeDays,1);assert.equal(score.smallSample,true);
 for(const metric of score.metrics)assert.ok(metric.score>=0&&metric.score<=100);
 const sameExit=[win,{...loss,exitAt:win.exitAt,exitPrice:2.62}];
 const result=journalScore(sameExit,journalStats(sameExit));
 assert.equal(result.metrics[3].value,null);
 assert.equal(result.metrics[3].score,100);
 assert.equal(result.metrics[4].value,0);
});
test('DESK Score identifies missing evidence, including fees and one-sided samples',()=>{
 const win=fixture({fees:0}),open=fixture({exitPrice:null,exitAt:null});
 for(const [trades,reason] of [[[open],'empty'],[[win,fixture()],'fees'],[[win,open],'outcomes']]){
  assert.equal(journalScore(trades,journalStats(trades)).reason,reason);
 }
});
test('Calendar and cumulative net include explicit zero fees and stop at missing fees',()=>{
 const first=fixture({fees:0}),late=fixture({id:'overnight',fees:4,exitAt:'2026-10-26T23:30:00Z'});
 const known=journalStats([late,first]);
 assert.deepEqual(known.series.map(d=>[d.date,d.net,d.cumulativeNet]),[['2026-10-26',54,54],['2026-10-27',50,104]]);
 assert.equal(known.fees,4);
 assert.deepEqual(known.exits.map(p=>p.cumulativeNet),[54,104]);
 const mixed=journalStats([late,first,fixture({id:'unknown'})]);
 assert.deepEqual(mixed.exits.map(p=>p.cumulative),[108,162]);
 assert.equal(mixed.fees,null);
 assert.equal(mixed.net,null);
 assert.deepEqual(mixed.series.map(d=>[d.net,d.cumulativeNet,d.cumulative]),[[null,null,108],[50,null,162]]);
 assert.equal(journalStats([]).fees,null);
});
test('allocated sub-cent fees reconcile net totals, daily totals and the cumulative curve',()=>{
 const first=fixture({fees:0.014}),second=fixture({id:'second',fees:0.014,exitAt:'2026-10-26T15:25:00Z'});
 const credit=fixture({id:'credit',firm:'IBKR',source:'import',fees:-0.015,exitAt:'2026-10-26T23:30:00Z'});
 const firstDay=journalStats([first,second]);
 assert.equal(firstDay.fees,0.03);
 assert.equal(firstDay.net,107.97);
 assert.deepEqual(firstDay.exits.map(p=>p.cumulativeNet),[53.99,107.97]);
 const bothDays=journalStats([credit,second,first]);
 assert.equal(bothDays.gross,162);
 assert.equal(bothDays.fees,0.01);
 assert.equal(bothDays.net,161.99);
 assert.deepEqual(bothDays.series.map(d=>[d.net,d.cumulativeNet]),[[107.97,107.97],[54.02,161.99]]);
 assert.equal(bothDays.exits.at(-1).cumulativeNet,bothDays.net);
});
test('journal performance uses gross outcomes by trade and active day, and measures drawdown from the prior high',()=>{
 const first=fixture({id:'gain',fees:4});
 const loss=fixture({id:'loss',fees:2,entryPrice:2.96,exitPrice:2.42,exitAt:'2026-10-26T23:30:00Z'});
 const flat=fixture({id:'flat',fees:1,exitPrice:2.42,exitAt:'2026-10-27T23:30:00Z',expiration:'2026-10-28'});
 const open=fixture({id:'open',exitPrice:null,exitAt:null});
 const stats=journalStats([flat,open,loss,first]);
 assert.deepEqual([stats.winningDays,stats.losingDays,stats.flatDays],[1,1,1]);
 assert.ok(Math.abs(stats.dayWinRate-100/3)<1e-10);
 assert.deepEqual([stats.averageWin,stats.averageLoss],[54,-54]);
 assert.deepEqual(journalDrawdown(stats.exits,'gross').map(p=>p.y),[0,-54,-54]);
 assert.deepEqual(journalDrawdown(stats.exits,'net').map(p=>p.y),[0,-56,-57]);
 assert.deepEqual(journalDrawdown(journalStats([loss]).exits,'net').map(p=>p.y),[-56]);
 assert.equal(journalStats([open]).dayWinRate,null);
});
test('Skopje conversion follows DST, preserves seconds and rejects nonexistent or ambiguous wall times',()=>{
 assert.equal(localToInstant('2026-10-26T16:19:54'),'2026-10-26T15:19:54.000Z');assert.equal(localToInstant('2026-10-23T16:19:54'),'2026-10-23T14:19:54.000Z');assert.equal(localStamp('2026-10-26T23:30:00Z'),'2026-10-27T00:30:00');assert.throws(()=>localToInstant('2026-03-29T02:30'));assert.throws(()=>localToInstant('2026-10-25T02:30'));assert.throws(()=>localToInstant('2026-02-30T12:00'));
});
test('journal date presets use inclusive Skopje dates and distinguish last calendar year from year to date',()=>{
 const today=journalDay('2026-01-02T23:30:00Z');
 assert.equal(today,'2026-01-03');
 assert.deepEqual(journalPeriodRange('7',today),{from:'2025-12-28',to:'2026-01-03'});
 assert.deepEqual(journalPeriodRange('30','2026-11-30'),{from:'2026-11-01',to:'2026-11-30'});
 assert.deepEqual(journalPeriodRange('90',today),{from:'2025-10-06',to:'2026-01-03'});
 assert.deepEqual(journalPeriodRange('ytd',today),{from:'2026-01-01',to:'2026-01-03'});
 assert.deepEqual(journalPeriodRange('last-year',today),{from:'2025-01-01',to:'2025-12-31'});
 assert.deepEqual(journalPeriodRange('month-to-date','2026-11-27'),{from:'2026-11-01',to:'2026-11-27'});
 assert.deepEqual(journalPeriodRange('2024-02',today),{from:'2024-02-01',to:'2024-02-29'});
 assert.deepEqual(journalPeriodRange('9999-12',today),{from:'9999-12-01',to:'9999-12-31'});
 const range=journalPeriodRange('custom',today,{from:'2026-01-01',to:'2026-11-27'});
 assert.equal(journalDateInRange('2026-01-01',range),true);
 assert.equal(journalDateInRange('2026-11-27',range),true);
 assert.equal(journalDateInRange('2026-11-28',range),false);
 assert.equal(journalDateInRange('2025-12-31',journalPeriodRange('all',today)),true);
 assert.equal(journalPeriodRange('custom',today,{from:'2026-02-29',to:'2026-03-01'}),null);
 assert.equal(journalPeriodRange('custom',today,{from:'2026-03-01',to:'2026-02-28'}),null);
});
test('Duplicate imports are skipped by actual execution identity; conflicting IDs and duplicate persisted trades fail',()=>{
 const a=fixture(),copy={...a,id:'other',fees:10};assert.deepEqual(planJournalImport([a],[copy]),{added:[],duplicates:1});assert.equal(planJournalImport([],[a,copy]).added.length,1);assert.equal(planJournalImport([a],[{...a,id:'account-two',account:'Other'}]).added.length,1);assert.throws(()=>planJournalImport([a],[{...a,quantity:2}]),/different values/);assert.throws(()=>validateJournal({version:1,trades:[a,copy]}),/already/);const identified={...a,entryOrderId:'buy-1',exitOrderId:'sell-1'},separate={...identified,id:'separate',entryOrderId:'buy-2',exitOrderId:'sell-2'};assert.equal(planJournalImport([identified],[separate]).added.length,1);assert.throws(()=>planJournalImport([a],[{...identified,id:'identified'}]),/order IDs/);
});
test('Invalid contracts, quantities, timestamps, close pairs and financial fields fail without coercion',()=>{
 for(const patch of [{quantity:1.5},{quantity:'1'},{entryPrice:NaN},{entryPrice:1.123456},{fees:-1},{risk:0},{exitAt:null},{exitAt:'2026-10-26T14:00:00Z'},{entryAt:'2026-10-26T16:19:54'},{expiration:'2026-10-25'},{expiration:'2026-02-30'},{review:{break:'true'}},{optionType:'spread'},{multiplier:0},{symbol:'<script>'}])assert.throws(()=>fixture(patch));
 assert.equal(fixture({exitPrice:0}).exitPrice,0);assert.equal(fixture({notes:'<script>plain text</script>'}).notes,'<script>plain text</script>');
});
test('Reviewed imports enforce USD, bounded count, explicit schema and independent source metadata',()=>{
 const packet={format:'opening-bell-journal-v1',currency:'USD',label:'Reviewed fixture',trades:screenshotFixtures()};assert.equal(parseJournalImport(JSON.stringify(packet)).trades.length,3);assert.throws(()=>parseJournalImport(JSON.stringify({...packet,currency:'EUR'})),/USD/);assert.throws(()=>parseJournalImport(JSON.stringify({...packet,trades:[]})));assert.throws(()=>parseJournalImport('invalid'));
});
test('Journal saves survive restart and revision conflicts while existing workspace fields remain intact',t=>{
 const directory=mkdtempSync(join(tmpdir(),'journal-test-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));let store=openWorkspaceStore({directory}),before=store.read();const saved=store.save({...before.data,journal:{version:1,trades:screenshotFixtures()}},before.revision);assert.equal(saved.data.levelText,before.data.levelText);assert.deepEqual(saved.data.plans,before.data.plans);assert.throws(()=>store.save({...before.data,journal:emptyJournal()},before.revision),e=>e.status===409);store.close();store=openWorkspaceStore({directory});assert.deepEqual(store.read(),saved);store.close();
});
test('Private draft staging reads bounded valid files, ignores symlinks and never saves workspace data',async t=>{
 const directory=mkdtempSync(join(tmpdir(),'journal-drafts-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));mkdirSync(join(directory,'journal-drafts'));const raw=JSON.stringify({format:'opening-bell-journal-v1',currency:'USD',label:'Fixture',trades:[fixture()]});writeFileSync(join(directory,'journal-drafts','valid.json'),raw);writeFileSync(join(directory,'journal-drafts','invalid.json'),'invalid');symlinkSync(join(directory,'journal-drafts','valid.json'),join(directory,'journal-drafts','link.json'));
 const middleware=journalDraftsMiddleware(directory),server=createServer((req,res)=>middleware(req,res,()=>{res.writeHead(404);res.end();}));await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));const url=`http://127.0.0.1:${server.address().port}/api/journal/drafts`,r=await fetch(url),data=await r.json();assert.equal(data.drafts.length,1);assert.equal(data.drafts[0].id,'valid');assert.equal(r.headers.get('cache-control'),'no-store');assert.ok(data.message);assert.equal((await fetch(url,{method:'POST'})).status,405);
});

test('Journal reports reconcile source fee precision and preserve unknown net values',()=>{
 const first=fixture({fees:.0049,symbol:'QQQ'}),second=fixture({fees:.0049,id:'later',entryAt:'2026-10-26T22:30:00Z',exitAt:'2026-10-26T23:00:00Z'});
 const rows=reportRows([second,first,fixture({id:'open',exitPrice:null,exitAt:null})]);
 assert.deepEqual(rows.map(row=>row.day),['2026-10-26','2026-10-27']);
 let daily=reportSeries(groupReport(rows,'day','net'),'net');
 assert.deepEqual(daily.map(row=>row.total),[54,54]);
 assert.deepEqual(daily.map(row=>row.cumulative),[54,107.99]);
 assert.equal(summarizeReport(rows,'net').total,journalStats([first,second]).net);
 const incomplete=reportRows([first,{...second,fees:null}]);
 assert.equal(summarizeReport(incomplete,'net').winRate,null);
 assert.equal(summarizeReport(incomplete,'gross').winRate,100);
 daily=reportSeries(groupReport(incomplete,'day','net'),'net');
 assert.deepEqual(daily.map(row=>row.cumulative),[54,null]);
 assert.deepEqual(daily.map(row=>row.drawdown),[0,null]);
});

test('Journal report buckets use matched option contracts, saved risk and exclusive review evidence',()=>{
 const followed=fixture({fees:0,risk:54,tags:['Followed plan'],quantity:2});
 const conflicting=fixture({id:'mixed',fees:0,tags:['Followed plan','Early entry'],quantity:5});
 const rows=reportRows([followed,conflicting]);
 assert.deepEqual(groupReport(rows,'quantity','gross').map(group=>group.label),['1–4','5–9']);
 assert.deepEqual(groupReport(rows,'risk','gross').map(group=>group.label),['2R or more','Unavailable']);
 assert.deepEqual(groupReport(rows,'strategy','gross').map(group=>[group.label,group.count]),[['Followed rules',1],['Conflicting records',1]]);
 assert.deepEqual(reportStreaks([1,1,0,-1,-1,-1,1]),{maxWin:2,maxLoss:3});
 assert.deepEqual(previousReportRange({from:'2026-11-01',to:'2026-11-30'}),{from:'2026-10-02',to:'2026-10-31'});
 assert.equal(previousReportRange({from:'',to:''}),null);
});

test('Report calendar puts leap days and partial weeks in their actual Sunday–Saturday positions',()=>{
 const leap=reportCalendarWeeks('2024-02');
 assert.equal(leap.length,5);
 assert.deepEqual(leap[0],[null,null,null,null,'2024-02-01','2024-02-02','2024-02-03']);
 assert.deepEqual(leap.at(-1),['2024-02-25','2024-02-26','2024-02-27','2024-02-28','2024-02-29',null,null]);
 assert.equal(reportCalendarWeeks('2026-05').length,6);
 assert.equal(reportCalendarWeeks('2026-02').length,4);
});

test('Comparison applies independent filters with one P/L basis and keeps unknown outcomes distinct from flat',()=>{
 const win=fixture({id:'win',symbol:'QQQ',fees:0,tags:['Followed plan']});
 const flat=fixture({id:'flat',symbol:'QQQ',fees:54,tags:['Followed plan']});
 const unknown=fixture({id:'unknown',symbol:'QQQ',fees:null,tags:['Followed plan']});
 const short=fixture({id:'short',symbol:'SPY',position:'short',fees:0,tags:['Chased entry']});
 const rows=reportRows([win,flat,unknown,short]);
 const groupA={symbols:['QQQ','AMD'],tags:['Followed plan','Early exit'],side:'long',outcome:'0'};
 const groupB={symbols:['SPY'],tags:[],side:'short',outcome:'-1'};
 const ranges=[{from:'2026-10-26',to:'2026-10-26'},{from:'',to:'2026-10-26'}];
 const net=compareReportGroups(rows,[groupA,groupB],ranges,'net');
 assert.deepEqual(net.groups.map(group=>group.rows.map(row=>row.trade.id)),[['flat'],['short']]);
 assert.deepEqual(net.groups.map(group=>group.unclassified),[1,0]);
 const auto=compareReportGroups(rows,[{...groupA,outcome:'1'},groupB],ranges,'auto');
 assert.equal(auto.basis,'gross');
 assert.deepEqual(auto.groups.map(group=>group.rows.length),[3,1]);
 assert.equal(compareReportGroups(rows,[groupA,groupB],[ranges[0],{from:'2026-10-27'}],'net').groups[1].rows.length,0);
});

test('Recaps group by Skopje exit week and month and identify imported records within the selected dates',()=>{
 const first=fixture({id:'first',source:'import',fees:2,entryAt:'2026-10-31T21:30:00Z',exitAt:'2026-10-31T23:00:00Z',expiration:'2026-11-02'});
 const manual=fixture({id:'manual',source:'manual',fees:0,entryAt:'2026-11-02T13:00:00Z',exitAt:'2026-11-02T13:02:00Z',expiration:'2026-11-02'});
 const rows=reportRows([first,manual]);
 const recaps=journalRecaps(rows,{from:'2026-11-01',to:'2026-11-03'},'2026-11-03');
 const weekly=recaps.find(recap=>recap.kind==='weekly');
 const monthly=recaps.find(recap=>recap.kind==='monthly');
 assert.equal(weekly.id,'weekly-2026-11-01');
 for(const recap of [weekly,monthly]){
  assert.deepEqual([recap.from,recap.to,recap.partial,recap.rows.length],['2026-11-01','2026-11-03',true,2]);
 }
 assert.deepEqual(recaps[0].rows.map(row=>row.trade.id),['first']);
 assert.equal(recaps[0].from,recaps[0].to);
});

test('Recap insights keep unknown fees out of standout rankings and show only saved notes, tags and assessments',()=>{
 const verified=fixture({id:'verified',symbol:'QQQ',fees:2,review:{break:false},tags:['Followed plan'],notes:'Observed note'});
 const unknown=fixture({id:'unknown',entryPrice:6,exitPrice:1,fees:null,review:{break:true}});
 const loser=fixture({id:'loss',entryPrice:3,exitPrice:2,fees:0});
 const rows=reportRows([unknown,loser,verified]),net=recapInsights(rows,'net');
 assert.equal(net.summary.total,null);
 assert.equal(net.drawdown,null);
 assert.equal(net.win.trade.id,'verified');
 assert.equal(net.loss.trade.id,'loss');
 assert.deepEqual(net.notes.map(row=>row.trade.notes),['Observed note']);
 assert.deepEqual(net.tags,[['Followed plan',1]]);
 assert.deepEqual(net.checks.map(check=>[check.count,check.missed]),[[2,1],[0,0],[0,0],[0,0]]);
 assert.equal(recapInsights(rows,'gross').loss.trade.id,'unknown');
});

test('Recap entry timing groups in Skopje by entry day and quarter-hour without assuming missing fees',()=>{
 const overnight=fixture({id:'overnight',fees:2,expiration:'2026-10-27',entryAt:'2026-10-26T22:44:00Z',exitAt:'2026-10-26T23:05:00Z'});
 const unknown=fixture({id:'unknown',fees:null,expiration:'2026-10-27',entryAt:'2026-10-26T22:46:00Z',exitAt:'2026-10-26T23:06:00Z'});
 const rows=reportRows([overnight,unknown]);
 assert.equal(rows[0].day,'2026-10-27');
 const [,monday,tuesday]=recapEntryTiming(rows,'net');
 assert.deepEqual([monday.label,monday.total,monday.count,monday.wins],['Monday',null,2,null]);
 assert.deepEqual(monday.times.map(({label,total,count})=>[label,total,count]),[['23:30',52,1],['23:45',null,1]]);
 assert.equal(tuesday.count,0);
 assert.equal(recapEntryTiming(rows,'gross')[1].total,108);
});

test('Recaps rank multiple standout closes by the selected basis and describe observed patterns',()=>{
 const trades=[
  fixture({id:'best',fees:0,tags:['Followed plan'],review:{retest:true}}),
  fixture({id:'second-win',fees:10,tags:['Followed plan','Chased entry']}),
  fixture({id:'worst',fees:0,entryPrice:3,exitPrice:1,quantity:2}),
  fixture({id:'second-loss',fees:0,entryPrice:3,exitPrice:2}),
  fixture({id:'unknown',fees:null,entryPrice:7,exitPrice:1}),
 ];
 const rows=reportRows(trades),net=recapInsights(rows,'net');
 assert.deepEqual(net.wins.map(row=>row.trade.id),['best','second-win']);
 assert.deepEqual(net.losses.map(row=>row.trade.id),['worst','second-loss']);
 assert.equal(recapInsights(rows,'gross').loss.trade.id,'unknown');
 assert.deepEqual(Object.fromEntries(net.patterns.map(({label,count})=>[label,count])),{
  'Followed entry rules':1,'Early or chased entry':1,'Conflicting entry evidence':1,'Larger matched size':1,
 });
});

test('Recap takeaways distinguish recorded discipline, larger losses and a concrete review action',()=>{
 const planned=fixture({id:'plan',fees:0,tags:['Followed plan'],review:{retest:true}});
 const missed=fixture({id:'missed',fees:0,entryPrice:3,exitPrice:2,review:{retest:false}});
 const conflicting=fixture({id:'conflict',fees:0,tags:['Followed plan','Chased entry'],review:{retest:false}});
 const {takeaways}=recapInsights(reportRows([planned,missed,conflicting]),'net');
 assert.equal(takeaways.strengths.find(item=>item.title==='Entry rules followed').text.startsWith('1 of 3 closes'),true);
 assert.equal(takeaways.review[0].title,'Most frequently missed entry check');
 assert.match(takeaways.review[0].text,/2 of 3 reviewed closes/);
 assert.equal(takeaways.review[1].title,'Losses were larger on average');
 assert.match(takeaways.review[1].text,/-\$100\.00.*\$54\.00/);
 assert.equal(takeaways.next.section,'review');
 assert.match(takeaways.next.text,/next five trade reviews.*confirmed the retest/);
});

test('Recap takeaways preserve unknown net amounts and fall back to review coverage when needed',()=>{
 const unknown=fixture({id:'unknown',fees:null});
 const {takeaways}=recapInsights(reportRows([unknown]),'net');
 assert.deepEqual(takeaways.strengths,[]);
 assert.equal(takeaways.review[0].title,'Entry review coverage');
 assert.match(takeaways.review[0].text,/^0 of 1 close/);
 assert.match(takeaways.next.text,/entry trigger and complete the four entry checks/);
 const gain=recapInsights(reportRows([fixture({fees:0})]),'net').takeaways;
 assert.equal(gain.strengths[0].title,'Positive net result');
 assert.equal(gain.review.some(item=>item.section==='loss'),false);
});
