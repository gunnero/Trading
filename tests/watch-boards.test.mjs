import test from 'node:test';
import assert from 'node:assert/strict';
import {boardRow,matchesBoard,parseBoardImport,sortBoard} from '../src/data/watch-boards.mjs';

test('numeric watch rules keep zero, reject missing data, and sort absent readings last',()=>{
  const a={price:100,distance:0,volume:0},b={price:120,distance:null,volume:null};
  assert.ok(matchesBoard(a,{distance:'0',volume:'0'}));
  assert.ok(!matchesBoard(b,{distance:'2',volume:'0'}));
  assert.deepEqual(sortBoard([b,a],'distance'),[a,b]);
  assert.deepEqual(sortBoard([a,b],'price'),[b,a]);
});
test('bulk selection requires exact exchange and ticker',()=>{
  const entries=[{id:'NASDAQ:QQQ'},{id:'AMEX:SPY'}];
  assert.deepEqual(parseBoardImport('NASDAQ:QQQ,amex:spy\nNASDAQ:QQQ',entries),entries.map(e=>e.id));
  assert.throws(()=>parseBoardImport('QQQ',entries));
});

test('primary ETF watch rows match canonical setup keys without borrowing other listings',()=>{
  const sheet={instruments:{}},scan={byKey:{QQQ:{stage:'confirmed'},SPY:{stage:'retesting'}}};
  for(const [symbol,id,expected] of [['QQQ','NASDAQ:QQQ','confirmed'],['SPY','AMEX:SPY','retesting'],['QQQ','NYSE:QQQ','unknown']]){
    assert.equal(boardRow({symbol,id,group:'FUND'},sheet,{},scan).setup,expected);
  }
});
