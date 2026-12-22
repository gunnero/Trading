import {launchBrowser} from './qa-browser.mjs';
import assert from 'node:assert/strict';
import {expect} from '@playwright/test';
import {testRuntime} from './qa-runtime.mjs';
import {authenticateTestPage, testFetch} from '../tests/fixtures/auth.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';

const runtime = await testRuntime();
let browser;
try {
  const root = runtime.url + '/api/desk/';
  assert.equal((await fetch(root + 'briefing')).status, 401);
  assert.equal((await fetch(root + 'status')).status, 401);
  assert.equal((await fetch(root + 'chats')).status, 401);
  assert.equal((await fetch(root + 'lessons')).status, 401);
  assert.equal((await fetch(root + 'analyze-link')).status, 401);
  assert.equal((await fetch(root + 'replay-checkpoints?listing=QQQ')).status, 401);
  assert.equal((await fetch(root + 'setup-alerts')).status, 401);
  const request = {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{"question":"Show my QQQ levels"}'};
  assert.equal((await testFetch(root + 'ask', {...request, headers: {...request.headers, 'X-CSRF-Token': 'invalid'}})).status, 403);
  const local = await testFetch(root + 'ask', request);
  assert.equal(local.status, 200);
  assert.equal((await local.json()).sources[0].id, 'levels');

  browser = await launchBrowser();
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
  await expect(page.getByText('Time TBA · Estimated',{exact:true})).toBeVisible();
  await page.getByRole('button', {name: 'Summarize with OpenAI'}).click();
  await expect(page.getByRole('region', {name: 'OpenAI summary'})).toContainText('The release is estimated');
  await page.getByRole('button', {name: 'Economic events', exact: true}).click();
  await expect(page.getByRole('link', {name: 'Open in DESK'})).toBeFocused();
  await page.getByRole('link', {name: 'Ask DESK', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Ask DESK'})).toBeVisible();
  const session=page.getByRole('button',{name:'Session',exact:true});
  const field=page.getByRole('textbox',{name:'Message Ask DESK'});
  const rail=page.locator('.desk-rail');
  await expect(rail.getByRole('button',{name:'Search Trading Desk'})).toBeVisible();
  for(const name of ['Trading','Research','Recent chats'])await expect(rail.getByRole('heading',{name})).toBeVisible();
  await expect(page.getByRole('log',{name:'Conversation'})).toBeVisible();
  for(const height of [840,841,843]){
    await page.setViewportSize({width:1455,height});
    await expect(rail.getByRole('button',{name:'Settings',exact:true})).toBeInViewport();
    await expect(page.locator('.desk-chat-composer')).toBeInViewport({ratio:1});
  }
  const setup={listingId:'NASDAQ:QQQ',symbol:'QQQ',stage:'waiting-retest',timeframe:'2m',sessionDate:fixture.day,
    direction:'bullish',edge:675,close:675.24,source:'Fixture',checks:[{name:'9 / 21 EMA',passed:true},{name:'Session VWAP',passed:true}]};
  await page.route('**/api/desk/ask',route=>route.fulfill({json:{chat:{
    id:'checklist',title:'QQQ retest',turns:[{question:'Has QQQ confirmed the retest?',data:{
      ...fixture,topic:'setups',sources:[{id:'setups',source:'Fixture',title:'Setup scan',status:'ok',
        route:'overview',rows:[{title:'QQQ',detail:'Waiting for retest',setup}]}],
    }}],
  }}}),{times:1});
  await field.fill('Has QQQ confirmed the retest?');
  await field.press('Enter');
  await expect(rail.getByRole('button',{name:'QQQ retest',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Break confirmed. Retest pending.'})).toBeVisible();
  const chart=page.getByRole('button',{name:'Open QQQ chart'});
  await expect(chart).toBeInViewport({ratio:1});
  await chart.click();
  await expect(page.getByRole('dialog',{name:'QQQ chart'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(chart).toBeFocused();
  await session.click();
  await expect(session).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('button',{name:/Review my trades/})).toBeInViewport({ratio:1});
  await expect(page.getByRole('heading',{name:'Review your setup'})).toBeVisible();
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'More'}).click();
  await expect(page.getByRole('dialog',{name:'Navigation'}).getByRole('button',{name:'Portfolio Manager'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button',{name:'More',exact:true})).toBeFocused();
  await page.getByLabel('Session ticker').selectOption('SPY');
  await page.getByLabel('Session interval').selectOption('5m');
  await expect(page.getByRole('complementary',{name:'Session context'})).toContainText('SPY');
  await page.getByRole('button',{name:/Check the retest/}).click();
  await expect(field).toHaveValue(/SPY.*5m/);
  await page.getByRole('button',{name:/Compare QQQ and SPY/}).click();
  await expect(field).toHaveValue(/QQQ and SPY charts on 5m/);
  await page.getByRole('button',{name:/Review my trades/}).click();
  await expect(field).toHaveValue(/Coach me/);
  await page.getByRole('button',{name:'View rules'}).click();
  await expect(page.getByText(/Setup scan ·/)).toBeVisible();
  for(const width of [320,390,820,1024,1488]){
    await page.setViewportSize({width,height:900});
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  }
  await field.fill('What are my saved SPY and QQQ levels?');
  const firstAsk=page.waitForRequest(r=>r.url().endsWith('/api/desk/ask')&&r.method()==='POST');
  await page.getByRole('button', {name: 'Ask', exact: true}).click();
  await expect(page.getByRole('region', {name: 'Saved levels'})).toContainText('QQQ');
  assert.deepEqual((await firstAsk).postDataJSON().chartView,{key:'SPY',frame:'5m'});
  assert.equal((await firstAsk).postDataJSON().ai,false);
  await expect(page.getByRole('log',{name:'Conversation'})).toBeVisible();
  console.log('PASS session, mobile widths, navigation, editable quick reviews and selected chart context');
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
  await page.getByRole('button', {name: 'Playbook', exact: true}).click();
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
  await page.getByLabel('Session interval').selectOption('4h');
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
  await page.getByRole('button', {name: 'Playbook', exact: true}).click();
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
  await page.getByRole('button', {name: 'Playbook', exact: true}).click();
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
  await page.getByRole('button', {name: 'New chat', exact: true}).click();
  const open=Date.parse('2026-11-27T14:30:00Z')/1000;
  const replayBars=[[100.6,100.8,100.3,101.2],[100.8,101.08,100.5,101.2],[101.08,101.2,100.98,101.28]]
    .map((ohlc,index)=>({ohlc,date:fixture.day,sessionDate:fixture.day,timestamp:open+index*120,end:open+(index+1)*120,complete:true}));
  await page.route('**/api/market/trade-history?*',route=>{
    const query=new URL(route.request().url()).searchParams;
    assert.equal(query.get('symbol'),'NASDAQ:TSLA');
    assert.equal(query.get('interval'),'2m');
    assert.equal(query.get('to'),fixture.day);
    return route.fulfill({json:{symbol:'NASDAQ:TSLA',timeframe:'2m',observedThrough:open+360,candles:replayBars,
      status:'ok',provider:'Fixture',indicators:{series:{ema9:[100.7,100.8,100.9],ema21:[100.4,100.5,100.6],vwap:[100.4,100.6,100.7]}}}});
  });
  await page.route('**/api/desk/ask',async route=>{
    assert.equal(route.request().postDataJSON().question,'TSLA');
    const candles=replayBars.map(({timestamp,ohlc})=>({at:new Date(timestamp*1000).toISOString(),sessionDate:fixture.day,
      status:'completed',open:ohlc[0],close:ohlc[1],low:ohlc[2],high:ohlc[3]}));
    const reviewCharts=['W','D','4h','1h'].map(frame=>({id:'tsla-'+frame,key:'NASDAQ:TSLA',frame,provider:'Fixture',candles}));
    const TSLA={...fixture,topic:'symbol-review',reviewCharts,sources:[...fixture.sources,{
      id:'filings-tsla',title:'TSLA SEC filings',route:'watchlist',source:'SEC EDGAR',status:'ok',rows:[
        {title:'Quarterly report · 10-Q',detail:'Reporting period ended 2026-09-30',href:'https://www.sec.gov/Archives/edgar/data/1318605/000162828026066775/tsla-20260930.htm'},
      ]}],
      answer:{text:'TSLA review fixture',sourceIds:[],draft:{symbol:'TSLA',key:'NASDAQ:TSLA',provider:'Fixture',frame:'D',day:fixture.day,
        zones:[{type:'S',low:100,high:101,first:candles[0].at,second:candles[1].at,reason:'Fixture rejection.'}]}}};
    return route.fulfill({json:{chat:{id:'review-fixture',title:'TSLA',turns:[{question:'TSLA',data:TSLA}]}}});
  },{times:1});
  await composer.fill('TSLA');
  await composer.press('Enter');
  await page.getByText('TSLA chart review',{exact:true}).click();
  await expect(page.getByRole('img',{name:/TSLA W Fixture chart/})).toBeVisible();
  await page.getByRole('button',{name:'SEC filings',exact:true}).click();
  await expect(page.getByRole('link',{name:'Quarterly report · 10-Q'})).toHaveAttribute('href',/www\.sec\.gov\/Archives\/edgar/);
  await page.getByRole('combobox',{name:'Chart timeframe',exact:true}).selectOption('tsla-D');
  await expect(page.getByRole('img',{name:/TSLA D Fixture chart/})).toBeVisible();
  await expect(page.getByText('Fixture rejection.',{exact:true})).toBeVisible();
  await page.getByLabel('Low',{exact:true}).fill('100.25');
  await page.getByRole('button',{name:'Review import'}).click();
  await expect(importDialog.getByRole('textbox',{name:'Level sheet'})).toHaveValue('LVLS 2026-11-27\nTSLA|Daily|S 101-100.25\n');
  await importDialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.getByRole('button',{name:'Use zone in replay'}).click();
  await expect(page.getByLabel('Low',{exact:true})).toHaveValue('100.25');
  await page.getByRole('button',{name:'Load replay'}).click();
  const replay=page.getByRole('region',{name:'Break and retest replay'});
  await expect(replay.getByText('Waiting for break',{exact:true})).toBeVisible();
  await expect(replay.getByRole('img')).toHaveAttribute('data-candle-count','1');
  await replay.getByRole('button',{name:'Next candle'}).click();
  await expect(replay.getByText('Waiting for retest',{exact:true})).toBeVisible();
  await replay.getByRole('button',{name:'Next candle'}).click();
  await expect(replay.getByText('Retest confirmed',{exact:true})).toBeVisible();
  await page.route('**/api/desk/replay-checkpoints',async route=>{
    const save=route.request().postDataJSON();
    assert.equal(save.candleEnd,open+360);
    assert.equal(save.listing,'NASDAQ:TSLA');
    assert.equal(save.notes,'The second candle retested.');
    assert.equal(save.decision,'take');
    return route.fulfill({json:{checkpoints:[{...save,id:'checkpoint-fixture',stage:'confirmed',price:101.2,agreement:true,provider:'Fixture'}]}});
  });
  await replay.getByText('Replay journal',{exact:true}).click();
  await replay.getByLabel('Your decision').selectOption('take');
  await replay.getByLabel('Notes',{exact:true}).fill('The second candle retested.');
  await replay.getByRole('button',{name:'Save decision',exact:true}).click();
  await expect(replay.getByText('Decision saved.',{exact:true})).toBeVisible();
  await expect(replay.getByText(/1 of 1 recent checkpoints agree/)).toBeVisible();
  await replay.getByRole('button',{name:'Restart'}).click();
  await expect(replay.getByRole('img')).toHaveAttribute('data-candle-count','1');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await page.getByRole('button',{name:'Setup alerts',exact:true}).click();
  const setupAlerts=page.getByRole('region',{name:'DESK setup alerts'});
  await setupAlerts.getByRole('button',{name:'Enable setup alerts',exact:true}).click();
  await expect(setupAlerts.getByRole('button',{name:'Pause setup alerts',exact:true})).toBeVisible();
  await setupAlerts.getByRole('button',{name:'Pause setup alerts',exact:true}).click();
  await expect(setupAlerts.getByRole('button',{name:'Enable setup alerts',exact:true})).toBeVisible();
  await page.getByRole('link', {name: 'Daily briefing', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Daily Session Briefing'})).toBeVisible();
  await page.setViewportSize({width: 320, height: 800});
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  assert.deepEqual(errors, []);
  console.log('PASS: authenticated DESK, filings, replay journal, setup alerts and responsive layout');
} finally {
  await browser?.close();
  await runtime.close();
}
