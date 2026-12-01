import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalRoute,routeView,routeGroup} from '../src/data/navigation.mjs';
import {journalRouteTab} from '../src/data/journal-navigation.mjs';

test('legacy destinations retain their exact detail under the consolidated navigation',()=>{
  for(const [before,after,view,group] of [
    ['briefing','markets/calendar','briefing','markets'],['earnings','markets/earnings','earnings','markets'],['news','markets/news','news','markets'],
    ['insights/monitor','portfolio/insights/monitor','insights','portfolio'],['activity','portfolio/activity','activity','portfolio'],
    ['review/2026-11-03','journal/review/2026-11-03','journal','journal'],['levels','levels','levels','overview'],
    ['watchlist','settings/watchlist','settings','settings'],['transfers','settings/transfers','settings','settings'],
  ]){assert.equal(canonicalRoute(before),after);assert.equal(canonicalRoute(after),after);assert.equal(routeView(after),view);assert.equal(routeGroup(after),group);}
});
test('navigation preserves account/order and encoded trade identities without fallback',()=>{
  for(const route of ['portfolio/trade/00000000-0000-0000-0000-000000000002?ticker=AMD_US_EQ&side=SELL','portfolio/trade/missing-account?side=BUY','portfolio/trade/%E0%A4%A','journal/trades/a%2Fb','settings/account'])assert.equal(canonicalRoute(route),route);
  assert.equal(canonicalRoute('markets'),'markets/calendar');assert.equal(canonicalRoute('#news'),'markets/news');assert.equal(canonicalRoute('unknown'),'overview');assert.equal(canonicalRoute(''),'overview');
});
test('Journal home uses the saved tab while explicit routes keep their target',()=>{
  const data={preferences:{journalDefaultTab:'ibkr'}};
  assert.equal(journalRouteTab('journal',{}),'trades');
  assert.equal(journalRouteTab('journal',data),'ibkr');
  assert.equal(journalRouteTab('journal/trades/a%2Fb',data),'trades');
  assert.equal(journalRouteTab('journal/reports/other',data),'reports');
  assert.equal(journalRouteTab('journal/review/2026-12-01',data),'review');
  assert.equal(journalRouteTab('journal', {preferences:{journalDefaultTab:'other'}}),'trades');
  assert.equal(journalRouteTab('journal', {preferences:{journalDefaultTab:'other'},journal:{trades:[{firm:'Independent broker'}]}}),'other');
});
