import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt} from '../tests/fixtures/chain.mjs';

const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.clock.setFixedTime(new Date(openAt));
  await mockMarket(page);
  await mockBriefing(page);
  let scans=0;
  page.on('request',request=>{
    const url=new URL(request.url());
    if(url.pathname==='/api/market/setup'&&url.searchParams.get('symbol')==='NASDAQ:NVDA')scans++;
  });
  const rail=page.getByRole('navigation',{name:'Main navigation'});
  const go=name=>rail.getByRole('button',{name,exact:true}).click();
  await page.goto(runtime.url+'/#watchlist');
  await expect.poll(()=>scans).toBe(1);
  await page.waitForLoadState('networkidle');
  await go('Journal');
  await go('Overview');
  await expect(page.locator('.overview-earnings')).toHaveAccessibleDescription(/Expected/);
  await page.waitForTimeout(500);
  expect(scans).toBe(1);
  await go('Journal');
  await page.clock.setFixedTime(new Date(+new Date(openAt)+60000));
  await go('Watchlist');
  await expect.poll(()=>scans).toBe(2);
  await page.waitForLoadState('networkidle');
  await go('Journal');
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await go('Watchlist');
  await expect.poll(()=>scans).toBe(3);
  console.log('PASS shared scan across pages, next minute and reconnect refresh, earnings description');
}finally{await browser.close();await runtime.close();}
