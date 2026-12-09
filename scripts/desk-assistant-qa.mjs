import assert from 'node:assert/strict';
import {chromium, expect} from '@playwright/test';
import {existsSync} from 'node:fs';
import {testRuntime} from './qa-runtime.mjs';
import {authenticateTestPage, testFetch} from '../tests/fixtures/auth.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';

const runtime = await testRuntime();
const chrome = '/home/gunner/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome';
const libs = '/home/gunner/.cache/mediahub/browser-libs/root/usr/lib/x86_64-linux-gnu';
let browser;
try {
  const root = runtime.url + '/api/desk/';
  assert.equal((await fetch(root + 'briefing')).status, 401);
  assert.equal((await fetch(root + 'status')).status, 401);
  assert.equal((await fetch(root + 'chats')).status, 401);
  assert.equal((await fetch(root + 'lessons')).status, 401);
  assert.equal((await fetch(root + 'analyze-link')).status, 401);
  const request = {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{"question":"Show my QQQ levels"}'};
  assert.equal((await testFetch(root + 'ask', {...request, headers: {...request.headers, 'X-CSRF-Token': 'invalid'}})).status, 403);
  const local = await testFetch(root + 'ask', request);
  assert.equal(local.status, 200);
  assert.equal((await local.json()).sources[0].id, 'levels');

  browser = await chromium.launch({headless: true, ...(existsSync(chrome) ? {executablePath: chrome} : {}), ...(existsSync(libs) ? {env: {...process.env, LD_LIBRARY_PATH: libs}} : {})});
  const page = await browser.newPage({viewport: {width: 1488, height: 1000}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await authenticateTestPage(page);
  await mockMarket(page);
  await mockBriefing(page);
  const fixture = {
    day: '2026-11-27', generatedAt: '2026-11-27T15:00:00Z', aiAvailable: true,
    session: {label: 'Market open', schedule: 'Regular session 15:30–19:00 Skopje · early close.'},
    sources: [{id: 'events', title: 'Economic events', source: 'Calendar fixture', route: 'markets/calendar', status: 'partial',
      asOf: '2026-11-27T14:00:00Z', message: 'Partial schedule', rows: [{title: 'Scheduled release', detail: 'Time TBA · Estimated'}]}],
  };
  await page.route('**/api/desk/briefing', route => route.fulfill({json: {
    ...fixture,
    ...(route.request().method() === 'POST' ? {answer: {text: 'The release is estimated and has no time yet.', sourceIds: ['events']}} : {}),
  }}));
  await page.goto(runtime.url);
  await page.getByRole('button', {name: 'Daily briefing', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Daily Session Briefing'})).toBeVisible();
  await expect(page.getByText('Cached or incomplete')).toBeVisible();
  await expect(page.getByText('Time TBA · Estimated')).toBeVisible();
  await page.getByRole('button', {name: 'Summarize with OpenAI'}).click();
  await expect(page.getByRole('region', {name: 'OpenAI summary'})).toContainText('The release is estimated');
  await page.getByRole('button', {name: 'Economic events', exact: true}).click();
  await expect(page.getByRole('link', {name: 'Open in DESK'})).toBeFocused();
  await page.getByRole('link', {name: 'Ask DESK', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Ask DESK'})).toBeVisible();
  await page.getByRole('button', {name: 'What are my saved SPY and QQQ levels?'}).click();
  await page.getByRole('button', {name: 'Ask', exact: true}).click();
  await expect(page.getByRole('region', {name: 'Saved levels'})).toContainText('QQQ');
  const composer = page.getByRole('textbox', {name: 'Message Ask DESK'});
  await composer.fill('What about SPY?');
  await composer.press('Enter');
  await expect(page.getByRole('region', {name: 'Saved levels'}).last()).toContainText('SPY');
  await expect(page.getByRole('region', {name: 'Saved levels'}).last()).not.toContainText('QQQ');
  await composer.fill('Show my QQQ trades tagged Early entry');
  await composer.press('Enter');
  await expect(page.getByRole('region', {name: 'Saved journal entries'})).toContainText('0 matching entries tagged Early entry');
  await page.reload();
  await expect(page.getByRole('region', {name: 'Saved journal entries'})).toContainText('0 matching entries tagged Early entry');
  assert.equal(await page.locator('.desk-chat-turn').count(), 3);
  await page.getByRole('button', {name: 'Teach DESK', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Teach DESK'})).toBeFocused();
  await page.getByRole('button', {name: 'Write rules'}).click();
  await page.getByLabel('Lesson title').fill('My candle method');
  await page.getByLabel('How to draw levels').fill('Mark the rejection candle from its close to its high.');
  await page.getByRole('button', {name: 'Save to playbook'}).click();
  await expect(page.getByText('Lesson saved to your playbook.')).toBeVisible();
  await page.getByRole('button', {name: 'Use in chat'}).click();
  await expect(page.getByLabel('Apply lesson').locator('option:checked')).toHaveText('My candle method');
  await page.getByRole('button', {name: 'New chat', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'What are we looking at today?'})).toBeVisible();
  await page.route('**/api/desk/ask', async route => {
    const {question,chartView} = route.request().postDataJSON();
    assert.equal(question,'What do you see on my current chart?');
    assert.deepEqual(chartView,{key:'QQQ',frame:'4h'});
    await route.fulfill({json:{chat:{id:'chart-fixture',title:question,turns:[{question,data:{topic:'chart',sources:[{
      id:'chart-qqq-4h',title:'QQQ · 4h chart',route:'overview',source:'Yahoo Finance',status:'ok',asOf:fixture.generatedAt,
      message:'Yahoo Finance chart · Delivery may be delayed',rows:[{title:'Latest completed candle indicators',detail:'EMA 9 601 · EMA 21 599 · VWAP 600'}],
    }]}}]}}});
  },{times:1});
  await page.getByRole('button', {name: 'What do you see on my current chart?'}).click();
  await composer.press('Enter');
  await expect(page.getByRole('region', {name: 'QQQ · 4h chart'})).toContainText('EMA 9 601');
  await page.getByRole('button', {name: 'New chat', exact: true}).click();
  for (const theme of ['dark', 'light']) {
    await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
    for (const width of [320, 390, 820, 1488]) {
      await page.setViewportSize({width, height: 900});
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    }
  }
  await page.setViewportSize({width: 320, height: 800});
  await page.getByRole('button', {name: 'Teach DESK', exact: true}).click();
  await expect(page.getByText('My candle method')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await page.route('**/api/desk/status', route => route.fulfill({json: {aiAvailable: true, videoAvailable: true}}));
  await page.route('**/api/desk/analyze-video', async route => {
    assert.equal(route.request().headers()['x-desk-share'], 'lesson');
    assert.equal(route.request().postDataBuffer().toString(), 'video fixture');
    await route.fulfill({json: {lesson: {title: 'Video lesson fixture', rules: 'Wait for the candle to close.', levelMethod: 'Mark high to close.', evidence: 'Frame at 1s.'},
      coverage: {sampledFrames: 3, duration: 4, hasTranscript: true}}});
  });
  await page.reload();
  await page.getByRole('button', {name: 'Teach DESK', exact: true}).click();
  await page.getByLabel('Strategy video').setInputFiles({name: 'sample.mp4', mimeType: 'video/mp4', buffer: Buffer.from('video fixture')});
  await expect(page.getByRole('button', {name: 'Draft lesson'})).toBeDisabled();
  await page.getByLabel('Share the narration and sampled frames with OpenAI').check();
  await page.getByRole('button', {name: 'Draft lesson'}).click();
  await expect(page.getByLabel('How to draw levels')).toHaveValue('Mark high to close.');
  await expect(page.getByText('3 sampled frames', {exact: false})).toBeVisible();
  await page.getByRole('button', {name: 'Save to playbook'}).click();
  await expect(page.getByText('Video lesson fixture')).toBeVisible();
  await page.route('**/api/desk/analyze-link', async route => {
    const {link,start,share} = route.request().postDataJSON();
    assert.equal(link,'https://vz-fixture.b-cdn.net/synthetic/playlist.m3u8');
    assert.equal(start,120);
    assert.equal(share,true);
    await route.fulfill({json:{lesson:{title:'Linked lesson fixture',rules:'Wait for the close.',levelMethod:'Mark the candle high.',evidence:'Frame near 120 seconds.'},
      coverage:{sampledFrames:4,duration:30,hasTranscript:true,range:{start:120,end:150,total:1200}}}});
  });
  await page.getByRole('button', {name: 'Video link', exact: true}).click();
  await page.getByLabel('Bunny Stream video link').fill('https://vz-fixture.b-cdn.net/synthetic/playlist.m3u8');
  await page.getByLabel('Start at minute (optional)').fill('2');
  await expect(page.getByRole('button', {name: 'Draft lesson'})).toBeDisabled();
  await page.getByLabel('Share the narration and sampled frames with OpenAI').check();
  await page.getByRole('button', {name: 'Draft lesson'}).click();
  await expect(page.getByLabel('Lesson title')).toHaveValue('Linked lesson fixture');
  await expect(page.getByText('Video section 2:00–2:30 of 20:00', {exact:false})).toBeVisible();
  await expect(page.getByLabel('Bunny Stream video link')).toHaveValue('');
  await page.getByRole('button', {name: 'Back to chat'}).click();
  await page.getByRole('button', {name: 'New chat', exact: true}).click();
  await page.route('**/api/desk/ask', async route => {
    const question = route.request().postDataJSON().question;
    const draft = {
      symbol: 'QQQ', key: 'QQQ', frame: '4h', day: '2026-11-27', provider: 'Fixture', sheet: 'LVLS 2026-11-27\nQQQ|4h|S 604-602\n',
      zones: [{type: 'S', low: 602, high: 604, reason: 'Example rejection.', first: '2026-11-26T12:00:00Z', second: '2026-11-26T12:00:00Z'}],
    };
    const answer = {text: 'Completed example candles provide two timeframe drafts.', sourceIds: [],
      drafts:[draft, {...draft, frame:'D',sheet:'LVLS 2026-11-27\nQQQ|Daily|S 604-602\n'}]};
    await route.fulfill({json: {chat: {id: 'fixture', title: question, turns: [{question, data: {...fixture, answer}}]}}});
  });
  await composer.fill('Draft QQQ levels from 4h and daily candles');
  await page.getByLabel('Use OpenAI').check();
  await composer.press('Enter');
  const drafts = page.getByRole('region', {name: 'Proposed levels'});
  await expect(drafts).toHaveCount(2);
  await drafts.filter({hasText:'QQQ · 4h'}).getByRole('button', {name: 'Review import'}).click();
  const importDialog = page.getByRole('dialog', {name: 'Import levels'});
  await expect(importDialog.getByRole('textbox', {name: 'Level sheet'})).toHaveValue('LVLS 2026-11-27\nQQQ|4h|S 604-602\n');
  await expect(importDialog.getByRole('region', {name: 'Level import preview'})).toBeVisible();
  await importDialog.getByRole('button', {name: 'Cancel', exact: true}).click();
  await page.getByRole('link', {name: 'Daily briefing', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Daily Session Briefing'})).toBeVisible();
  await page.setViewportSize({width: 320, height: 800});
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  assert.deepEqual(errors, []);
  console.log('PASS: authenticated routes, briefing and citations, follow-ups, saved chats, private lookups, playbook and responsive layout');
} finally {
  await browser?.close();
  await runtime.close();
}
