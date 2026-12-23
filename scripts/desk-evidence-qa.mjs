import assert from 'node:assert/strict';
import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {authenticateTestPage} from '../tests/fixtures/auth.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {voiceForm} from '../server/desk-voice.mjs';

const runtime=await testRuntime();
let browser;
try{
  browser=await launchBrowser();
  const page=await browser.newPage({viewport:{width:1320,height:900}});
  const errors=[],voice=[],questions=[];
  page.on('pageerror',e=>errors.push(e.message));
  await authenticateTestPage(page);
  await mockMarket(page);
  await mockBriefing(page);
  await page.route('**/api/desk/status',route=>route.fulfill({json:{aiAvailable:true,videoAvailable:false}}));
  await page.route('**/api/desk/voice',route=>{
    voice.push(route.request().postDataJSON());
    return route.fulfill({json:{transcript:'Compare the captured QQQ charts'}});
  });
  const at='2026-11-27T15:00:00Z';
  const id='chart-qqq-2m';
  await page.route('**/api/desk/ask',route=>{
    const input=route.request().postDataJSON();
    questions.push(input);
    return route.fulfill({json:{chat:{id:'fixture',title:'Fixture',turns:[{question:input.question,data:{
      topic:'chart',screenshotReviewed:true,screenshotCount:2,generatedAt:at,day:at.slice(0,10),
      sources:[{id,title:'QQQ chart',source:'Fixture',route:'overview',status:'ok',asOf:at,rows:[{title:'Closed candle',detail:'Fixture close',at}]}],
      reviewCharts:[{id,key:'QQQ',frame:'2m',provider:'Fixture',candles:[{open:600,close:601,high:602,low:599,at,sessionDate:at.slice(0,10),status:'completed'}]}],
    }}]}}});
  });
  await page.goto(runtime.url+'/#ask');
  const button=name=>page.getByRole('button',{name,exact:true});
  const message=page.getByRole('textbox',{name:'Message Ask DESK'});
  await button('Voice').click();
  await expect(message).toBeFocused();
  const file=voiceForm({samples:Buffer.alloc(32000).toString('base64'),share:true}).get('file');
  await page.getByLabel('Existing voice clip').setInputFiles({name:'audio.wav',mimeType:'audio/wav',buffer:Buffer.from(await file.arrayBuffer())});
  const submit=button('Transcribe up to 60 seconds');
  await expect(submit).toBeDisabled();
  await page.getByLabel(/Send only this clip/).check();
  await submit.click();
  await button('Insert transcript').click();
  assert.equal(voice.length,1);
  assert.equal(voice[0].share,true);
  assert.equal(Buffer.from(voice[0].samples,'base64').length,32000);
  await expect(message).toHaveValue('Compare the captured QQQ charts');
  assert.equal(questions.length,0);
  const png=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
  const image={name:'test.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')};
  await page.getByLabel('Chart screenshot',{exact:true}).setInputFiles(image);
  await page.getByLabel('Reference screenshot',{exact:true}).setInputFiles(image);
  await page.getByLabel('Use OpenAI',{exact:true}).check();
  await page.getByLabel('Share this screenshot with OpenAI for this question').check();
  await expect(button('Ask')).toBeDisabled();
  await page.getByLabel('Share this reference screenshot with OpenAI for this question').check();
  await button('Ask').click();
  await expect(page.getByText(/Two screenshots reviewed/)).toBeVisible();
  assert.equal(questions.length,1);
  assert.equal(questions[0].shareComparisonImage,true);
  assert.match(questions[0].comparisonImage,/^data:image\/jpeg/);
  await page.getByRole('button',{name:/Inspect QQQ/}).click();
  await expect(page.getByLabel('Highlight candle')).toHaveValue(at);
  await page.setViewportSize({width:390,height:820});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  assert.deepEqual(errors,[]);
  console.log('PASS voice draft, two image consents, QQQ candle target and phone width');
}finally{
  await browser?.close();
  await runtime.close();
}
