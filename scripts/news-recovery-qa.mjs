import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';

const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const page=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:815}});
  const errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));
  await mockMarket(page);await mockBriefing(page);
  let outage=true;
  await page.route('**/api/news?*',route=>{
    const market=new URL(route.request().url()).searchParams.get('symbols')==='DIA,IWM,QQQ,SPY';
    requests.push(market?'market':'watchlist');
    if(market)return route.fallback();
    const now=new Date().toISOString();
    const article={id:'watch',title:'QQQ watchlist fixture',url:'https://finance.yahoo.com/news/fixture',publisher:'Fixture',publishedAt:now};
    return route.fulfill({json:outage?{status:'unavailable',data:null}:{status:'ok',fetchedAt:now,data:{articles:[article]}}});
  });
  await page.goto(runtime.url+'/#markets/news');
  const button=name=>page.getByRole('button',{name,exact:true});
  await button('For me').click();
  await expect(page.locator('.news-source-status')).toContainText('Partial coverage');
  await expect(page.locator('.news-story')).toHaveCount(1);
  outage=false;requests.length=0;
  await button('Refresh source').click();
  await expect(page.locator('.news-story')).toHaveCount(2);
  expect(requests.sort()).toEqual(['market','watchlist']);
  await expect(page.locator('.news-source-status')).not.toContainText('Partial coverage');
  const article=page.locator('.news-story').filter({hasText:'QQQ watchlist fixture'});
  await article.getByRole('button',{name:'Save',exact:true}).click();
  await expect(button('Unsave')).toBeVisible();
  await page.route('**/api/saved-news',route=>route.fulfill({status:503,json:{}}));
  await page.reload();
  await button('Saved').click();
  await expect(button('Retry saved headlines')).toBeVisible();
  await expect(page.locator('.feed-empty')).toHaveCount(0);
  await page.unroute('**/api/saved-news');
  await button('Retry saved headlines').click();
  await expect(article).toBeVisible();
  await button('Unsave').click();
  await expect(page.getByText('No saved headlines yet')).toBeVisible();
  expect(errors).toEqual([]);
  console.log('PASS partial news coverage, refresh both feeds, saved news recovery and true empty state');
}finally{await browser.close();await runtime.close();}
