import test from 'node:test';
import assert from 'node:assert/strict';
import {newsGroups,changeAt} from '../src/data/news-review.mjs';

test('group nearby matching headlines without hiding publishers or combining changed numbers',()=>{
  const story={title:'Company reports 12% earnings growth',publishedAt:'2026-11-11T15:00:00Z'};
  const groups=newsGroups([story,{...story,title:story.title+'.',publisher:'Another'},
    {...story,title:story.title.replace('12','13')},{...story,publishedAt:'2026-11-10T15:00:00Z'}]);
  assert.equal(groups.length,3);
  assert.equal(groups[0].also[0].publisher,'Another');
  assert.equal(groups[0].topic,'Earnings');
});
test('an after-close headline needs the next completed close',()=>{
  const bars=[10,11,12].map((price,i)=>({end:Date.parse('2026-11-1'+i+'T21:00Z')/1000,complete:true,ohlc:[10,price]}));
  const when='2026-11-11T22:00Z';
  assert.equal(changeAt(bars,when).percent.toFixed(1),'9.1');
  bars[2].complete=false;
  assert.equal(changeAt(bars,when),null);
});
