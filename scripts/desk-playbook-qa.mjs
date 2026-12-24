import assert from 'node:assert/strict';
import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {authenticateTestPage} from '../tests/fixtures/auth.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {ruleCheck} from '../server/desk-reasoning.mjs';

const runtime=await testRuntime();
let browser;
try{
  browser=await launchBrowser();
  const page=await browser.newPage({viewport:{width:390,height:820}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===runtime.url?route.continue():route.abort());
  await authenticateTestPage(page);
  await mockMarket(page);
  await mockBriefing(page);
  const lesson={title:'Retest rules',rules:'Check stage = confirmed\nCheck frame = 2m\nAvoid noisy sessions.\nCheck stage = retesting'};
  await page.route('**/api/desk/ask',route=>{
    const {question}=route.request().postDataJSON();
    const setup={stage:'retesting',marketKey:'QQQ',timeframe:'2m',sessionDate:'2026-11-27'};
    const data={topic:'chart',generatedAt:'2026-11-27T15:00:00Z',day:setup.sessionDate,sources:[
      {id:'setups',title:'Setups',source:'Fixture',route:'overview',status:'ok',rows:[{title:'QQQ',detail:'Retesting',setup}]},
    ]};
    data.sources.push(ruleCheck(lesson,data));
    return route.fulfill({json:{chat:{id:'fixture',title:'Fixture',turns:[{question,data}]}}});
  });
  await page.goto(runtime.url+'/#ask');
  const button=name=>page.getByRole('button',{name,exact:true});
  await page.getByRole('textbox',{name:'Message Ask DESK'}).fill('Check QQQ');
  await button('Ask').click();
  const results=page.locator('.desk-rule-results');
  await expect(results.locator('summary')).toHaveText(/1 conflict.*2 matched.*1 skipped.*Incompatible rules/);
  await results.locator('summary').click();
  await expect(results.getByText('Line 3 · Avoid noisy sessions.')).toBeVisible();
  await expect(results.getByText('Conflict · stage = confirmed')).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  await results.getByRole('button',{name:'View setup'}).first().click();
  await expect(page.locator('.desk-ai-card[aria-label="Setups"] li').first()).toBeFocused();
  await button('Playbook').click();
  await button('Write rules').click();
  const rules=page.getByLabel('Strategy rules');
  await rules.fill('Only trade puts\nCheck side = call\nAvoid noisy sessions.');
  await expect(page.getByText(/cannot both pass/)).toHaveCount(0);
  await button('Add to draft').click();
  await expect(rules).toHaveValue('Only trade puts\nCheck side = call\nAvoid noisy sessions.\nCheck side = put');
  await expect(page.getByText(/Lines 2 and 4 cannot both pass/)).toBeVisible();
  await expect(page.getByText('Review manually (1)')).toBeVisible();
  assert.deepEqual(errors,[]);
  console.log('PASS playbook comparisons, conflicting checks, source focus, manual approval and phone width');
}finally{
  await browser?.close();
  await runtime.close();
}
