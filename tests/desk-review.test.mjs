import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseLevels} from '../src/data/market.js';
import {deskSetups} from '../server/desk-market.mjs';
import {tradingDay} from '../src/data/market-session.mjs';
import {priorReplaySession,replayHistory,replayRetest,reviewLevelSheet,reviewZone} from '../src/data/desk-review.mjs';

const day='2026-12-09';
const open=Date.parse(tradingDay(day).open)/1000;
const zone={type:'S',low:100,high:101};
const history = () => ({
  symbol:'QQQ',timeframe:'2m',status:'ok',observedThrough:open+360,
  candles:[[100.6,100.8,100.3,101.2],[100.8,101.08,100.5,101.2],[101.08,101.2,100.98,101.28]].map((ohlc,index)=>({
    ohlc,date:day,sessionDate:day,timestamp:open+index*120,end:open+(index+1)*120,complete:true,
  })),
  indicators:{series:{ema9:[100.7,100.8,100.9],ema21:[100.4,100.5,100.6],vwap:[100.4,100.6,100.7]}},
});

test('edited review levels use the existing import format and invalid drafts cannot be handed off',()=>{
  assert.deepEqual(reviewZone({type:'D',low:'100.125',high:'100.125'}),{type:'D',low:100.125,high:100.125});
  assert.equal(reviewLevelSheet(day,'QQQ','D',[{...zone,low:'102'}]),'');
  assert.equal(reviewLevelSheet(day,'QQQ','D',[{...zone,low:''}]),'');
  const text=reviewLevelSheet(day,'QQQ','D',[zone,{...zone,low:'100.125'}]);
  const sheet=parseLevels(text);
  assert.equal(sheet.instruments.QQQ.timeframe,'Daily');
  assert.deepEqual(sheet.instruments.QQQ.zones,[zone,{...zone,low:100.125}]);
});

test('replay uses only the visible candle closes and a later candle must retest',()=>{
  const covered=replayHistory(history(),'QQQ',day);
  assert.equal(priorReplaySession('2026-12-07'),'2026-12-04');
  assert.equal(covered.bars.length,3);
  assert.equal(covered.unfinished,true);
  assert.equal(replayRetest(zone,day,covered,0).stage,'waiting-break');
  const wait=replayRetest(zone,day,covered,1);
  assert.equal(wait.stage,'waiting-retest');
  assert.equal(wait.quote.price,101.08);
  assert.equal(wait.confirmedAt,undefined);
  const complete=replayRetest(zone,day,covered,2);
  assert.equal(complete.stage,'confirmed');
  assert.equal(complete.confirmedAt,open+360);
});

test('gaps, developing candles and another listing are kept out of the replay',()=>{
  const missing=history();
  missing.candles.splice(1,1);
  const prefix=replayHistory(missing,'QQQ',day);
  assert.equal(prefix.bars.length,1);
  assert.equal(prefix.gapAt,open+120);
  const developing=history();
  developing.candles.at(-1).complete=false;
  developing.observedThrough=open+300;
  assert.equal(replayHistory(developing,'QQQ',day).bars.length,2);
  assert.equal(replayHistory(developing,'SPY',day),null);
});

test('a single setup exposes verified break and indicator checks without manufacturing a retest',async()=>{
  const end=open+120;
  const bar={closed:true,end,sessionDate:day,open:100,low:99,high:102,close:101.2,indicators:{ema9:101,ema21:100.5,vwap:100}};
  const market={setupHistory:async(symbol,timeframe,from)=>({
    symbol,timeframe,from,through:end,status:'ok',provider:'Fixture',quote:{price:101.2,sessionDate:day},bars:[bar],
  })};
  const sheet=parseLevels(reviewLevelSheet(day,'QQQ','D',[zone]));
  const scan=symbols=>deskSetups({market,watchlist:[],sheet,symbols,day,at:end*1000,time:()=>''});
  const {rows}=await scan(['QQQ']);
  assert.deepEqual(rows[0].setup,{
    symbol:'QQQ',listingId:'NASDAQ:QQQ',stage:'waiting-retest',timeframe:'2m',sessionDate:day,
    direction:'bullish',edge:101,close:101.2,through:end,source:'Fixture',
    distance:101.2-101,barsSinceConfirmation:null,
    checks:[{name:'9 / 21 EMA',passed:true},{name:'Session VWAP',passed:true}],
  });
  assert.equal((await scan(['QQQ','SPY'])).rows[0].setup,undefined);
  bar.close=100.8;
  assert.equal((await scan(['QQQ'])).rows[0].setup,undefined);
});
