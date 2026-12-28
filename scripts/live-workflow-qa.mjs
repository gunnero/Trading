import {marketDay} from '../src/data/calendar.mjs';
import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt,sampleChain} from '../tests/fixtures/chain.mjs';

const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const errors=[],orders=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{if(req.method()!=='GET'&&new URL(req.url()).pathname!=='/api/options/pins'&&/options|trading212/.test(req.url()))orders.push(req.url());});
  let at=openAt,volume=0,offline=false;
  await page.clock.setFixedTime(new Date(at));
  await mockMarket(page);await mockBriefing(page);
  await page.route('**/api/options/chain?*',route=>{
    if(offline)return route.fulfill({json:{status:'offline'}});
    const p=new URL(route.request().url()).searchParams;
    const chain=sampleChain(p.get('symbol'),p.get('expiry')||undefined,at,1,+p.get('center'));
    for(const c of chain.contracts){
      c.volumeAt=at;
      if(volume&&c.strike===704&&c.right==='P'){c.bid-=.9;c.bidSize=1;}
      if(c.strike===612&&c.right==='C')Object.assign(c,{oi:10,bidSize:1});
      if(c.strike===612&&c.right==='C')c.volume+=volume;
    }
    if(volume)chain.stock.last+=.42;
    return route.fulfill({json:chain});
  });
  const button=name=>page.getByRole('button',{name,exact:typeof name==='string'});
  await page.goto(runtime.url+'/#options/QQQ');
  await button(/^QQQ 612 Call/).click();
  const freshLeg=sampleChain('QQQ').contracts.find(c=>c.right==='C'&&c.strike===612);
  await page.route('**/api/options/pins**',route=>route.fulfill({json:route.request().method()==='GET'?
    {pins:[{...freshLeg,ask:freshLeg.ask+.4}]}:{verified:true}}));
  await button('Ask about this contract').click();
  const field=page.getByRole('main').getByLabel('Message Ask DESK');
  await field.fill('Show my saved QQQ levels');
  await button('Ask').click();
  await expect(page.getByRole('region',{name:/QQQ 612 Call/})).toBeVisible();
  await expect(page.locator('.ask-contract')).toContainText('Follow-up Live');
  const followReply=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/desk/ask'&&r.request().method()==='POST');
  await field.fill('What about now?');
  await button('Ask').click();
  const delta=page.getByRole('region',{name:'Contract follow-up'});
  await expect(delta).toContainText('Premium mid');
  await expect(delta).toContainText('+0.2');
  await delta.getByText(/Explain premium move/).click();
  await expect(delta).toContainText('Unexplained');
  const followData=(await (await followReply).json()).chat.turns.at(-1).data;
  expect(followData.focus.symbols).toEqual(['QQQ']);
  await expect(page.locator('.desk-chat-thread')).not.toContainText('NOW chart review');
  await page.reload();
  await expect(page.locator('.ask-contract')).toContainText('QQQ 612 Call');
  console.log('PASS exact contract follow-up');
  await page.goto(runtime.url+'/#options/QQQ');
  await button('Compare').click();
  await button('4 contracts').click();
  await button('Compare in Ask DESK').click();
  await expect(field).toHaveValue(/time decay/);
  await expect(page.locator('.ask-contract')).toContainText('Compare 4 contracts');
  await button('Ask').click();
  await expect(page.getByRole('region',{name:'Contract comparison · 4'}).locator('li')).toHaveCount(4);
  await field.fill('Recover this draft');
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem('desk.session.v1.conversation')?.length||0)).toBeGreaterThan(100);
  expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain('Recover this draft');
  await page.reload();
  await expect(field).toHaveValue('Recover this draft');
  await button('What changed?').click();
  await expect(page.getByRole('dialog')).toContainText('Since');
  await page.keyboard.press('Escape');
  if(await page.getByLabel('Use OpenAI').count())await expect(page.getByLabel('Use OpenAI')).not.toBeChecked();
  for(const [route,label,match] of [['overview','Overview',/current .* chart/],['journal','Journal',/my trades/],['settings/watchlist','Watchlist',/my watchlist/],['portfolio','Portfolio',/portfolio holdings/]]){
    await page.goto(runtime.url+'/#'+route);
    if(route==='overview'){
      const alignment=page.locator('details.cross-market').filter({has:page.getByText('Cross-market',{exact:true})});await alignment.locator('summary').click();
      await expect(alignment.locator('.cross-list>div')).toHaveCount(5);
      await expect(alignment).toContainText('Incomplete coverage');
    }
    await button('Floating Ask DESK').click();
    const panel=page.getByLabel('Floating conversation');
    await button('Ask about '+label).click();
    await expect(panel.locator('textarea')).toHaveValue(match);
    if(label==='Journal'){
      await panel.getByRole('button',{name:'Ask',exact:true}).click();
      await expect(panel).toContainText('Private lookup');
    }
    await button('Minimize Ask DESK').click();
    await expect(panel).toBeHidden();
  }
  await page.goto(runtime.url+'/#ask');
  await button('Manage chats').click();
  await page.getByLabel('Search chat titles and messages').fill('what about now');
  await button(/Message 2 · What about now/).click();
  await expect(page.locator('.desk-chat-turn').nth(1)).toContainText('What about now?');
  await page.evaluate(at=>localStorage.setItem('trading-desk.contract-history.v1',JSON.stringify([{
    id:'test',key:'SPY-2026-12-14-704-P',symbol:'SPY',expiry:'2026-12-14',label:'SPY 704 Put · 2026-12-14',field:'bid',hit:{at,value:2}
  }])),at);
  await button('Notification center').click();
  await page.getByText('Manage monitoring and delivery').click();
  await button('Mute for 1 hour').click();
  await button('End temporary mute').click();
  await button(/SPY 704 Put/).click();
  await expect(page.locator('.oc-detail-title')).toContainText('SPY 704 Put');
  await expect(page.locator('.oc-health')).toContainText('Collecting quotes');
  at+=4000;
  await page.clock.setFixedTime(new Date(at));
  volume=1;
  await expect(page.locator('.oc-health')).toContainText('Bid size fell',{timeout:9000});
  await page.route('**/api/desk/setup-alerts',r=>r.fulfill({json:{enabled:true,unread:1,alerts:[{
    lostAt:new Date(at).toISOString(),confirmedAt:new Date(at-120000).toISOString(),symbol:'SPY',source:'Fixture',timeframe:'2m',sequence:4,
    zone:{low:700,high:701,type:'S'},direction:'bullish',id:'loss',unread:true,reason:'lost session VWAP',day:'2026-12-14'
  }]}}));
  await page.reload();
  await expect(button('Notification center').locator('.level-badge')).toHaveText('1');
  await expect(page.locator('.setup-loss')).toHaveCount(0);
  await button('Notification center').click();
  await expect(page.locator('dialog .setup-loss')).toContainText('lost session VWAP');
  await page.getByRole('link',{name:'Review alerts (1)'}).click();
  await expect(page.locator('.desk-setup-alerts')).toContainText('Originally confirmed');
  await page.goto(runtime.url+'/#overview');
  await button('Day recap').click();
  await button('Timeline').click();
  await page.getByLabel('Event type').selectOption('Invalidation');
  await expect(page.getByRole('dialog')).toContainText('lost session VWAP');
  await page.clock.setFixedTime(new Date(Date.now()+86400000));
  await page.getByLabel('Recap date').fill(marketDay(Date.now()));
  await page.getByLabel('Event type').selectOption('Ask DESK');
  await button('Review message').first().click();
  await expect(page.locator('.dr-message')).toContainText('Show my saved QQQ levels');
  assertSafe();
  function assertSafe(){expect(errors).toEqual([]);expect(orders).toEqual([]);}
  console.log('PASS live workflow');
}finally{await browser.close();await runtime.close();}
