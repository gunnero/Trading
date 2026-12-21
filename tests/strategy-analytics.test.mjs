import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sessionRows} from '../src/data/intraday.mjs';
import {analyzeTrades} from '../src/data/strategy-analytics.mjs';

const day='2026-12-14';
const trade={id:'a',account:'One',firm:'Example',entryAt:day+'T14:38:00Z',exitAt:day+'T15:00:00Z',expiration:day,
  entryPrice:1,exitPrice:2,position:'long',fees:2,quantity:1,multiplier:100,review:{break:true,retest:true}};
const run=(group,extra={})=>analyzeTrades({day,days:7,workspace:[],synced:[trade],group,...extra});
test('Analytics keep accounts and sources separate and use one fee basis per account over eligible closes',()=>{
  const [local,first,second]=run('setup',{workspace:[trade],synced:[trade,{...trade,review:{},fees:null,exitPrice:.5},
    {...trade,account:'Two'},{...trade,exitAt:null},{...trade,exitAt:'2026-12-07T14:50:00Z'},{...trade,exitAt:'2026-12-15T15:00:00Z'}]});
  assert.equal(local.rows[0].total,98);
  assert.equal(first.count,2);
  assert.equal(first.basis,'gross');
  assert.equal(first.rows.find(r=>r.name==='Break and retest').average,100);
  assert.equal(first.rows.find(r=>r.name==='Other or unclassified').total,-50);
  assert.equal(second.rows[0].wins,1);
});
test('Analytics use New York entry time, calendar expiration and only matched IBKR spreads',()=>{
  assert.equal(run('time')[0].rows[0].name,'09:00 NY');
  assert.equal(run('expiry')[0].rows[0].name,'0 DTE');
  assert.equal(run('expiry',{synced:[{...trade,expiration:'2026-12-17'}]})[0].rows[0].name,'2–7 DTE');
  const [local,sync]=run('spread',{workspace:[trade],spreads:[{id:'a',percent:2}]});
  assert.equal(local.rows[0].name,'Unavailable');
  assert.equal(sync.rows[0].name,'≤ 2%');
});
test('Market comparisons never use a later bar or substitute an older close for missing coverage',()=>{
  const open=Date.parse(day+'T14:30:00Z')/1000;
  const qqq=sessionRows([101,99].map((close,i)=>({
    timestamp:open+i*300,end:open+(i+1)*300,sessionDate:day,complete:true,ohlc:[100,close,98,102]
  })),(open+601)*1000);
  const spy=[{...qqq[0],bars:qqq[0].bars.slice(0,1)}];
  const result=entryAt=>run('market',{synced:[{...trade,entryAt}],qqq,spy})[0].rows[0].name;
  assert.equal(result(trade.entryAt),'Both above open');
  assert.equal(result(day+'T14:34:59Z'),'Unavailable');
  assert.equal(result(day+'T14:40:01Z'),'Unavailable');
});
