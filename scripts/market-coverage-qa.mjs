import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const page=await browser.newPage({viewport:{width:1440,height:940}});
  page.setDefaultTimeout(10000);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await mockMarket(page);await mockBriefing(page);
  const now=Date.now(),iso=new Date(now).toISOString();
  const spy={ticker:'SPY',isin:'US78462F1030',instrumentCurrency:'USD',name:'SPY',quantity:1,value:500};
  const apple={ticker:'AAPL',isin:'US0378331005',instrumentCurrency:'USD',name:'Apple Inc',quantity:2,value:300};
  const snapshot={currency:'USD',holdings:[spy,apple],cash:200,accountValue:1000,investmentsValue:800,unrealized:10,
    totalReturn:null,cost:790,source:'manual',sourceLabel:'Fixture snapshot',observedAt:iso};
  const accounts=['first','second'].map(id=>({id,platform:'Fixture',label:id,personId:'one',snapshot,connected:false}));
  await page.route('**/api/portfolio',r=>r.fulfill({json:{revision:0,data:{people:[{id:'one',name:'Owner'}],accounts}}}));
  await page.route('**/api/portfolio/accounts/*/history?range=MAX',r=>{
    const accountId=new URL(r.request().url()).pathname.split('/').at(-2);
    return r.fulfill({json:{accountId,currency:'USD',accountReturn:{valuePoints:[{at:now-3600000,value:900}]}}});
  });
  await page.route('**/api/news?*',r=>r.fulfill({json:{status:'ok',fetchedAt:iso,data:{articles:[
    {title:'General economic developments in Europe',url:'https://finance.yahoo.com/news/macro',id:'one',publisher:'Fixture',publishedAt:iso},
    {title:'Apple announces a new product launch',url:'https://finance.yahoo.com/news/product',id:'two',publisher:'Fixture',publishedAt:new Date(now-300000).toISOString()}
  ]}}}));
  const button=name=>page.getByRole('button',{name,exact:true});
  const summary=label=>page.locator('summary').filter({hasText:label}).first().click();
  await page.goto(runtime.url+'/#markets');
  await expect(page.getByRole('heading',{name:'International indices & currencies'})).toBeVisible();
  await summary('Dashboard layouts');
  await page.getByLabel('Return window').selectOption('10');
  await page.getByLabel('Dashboard name').fill('Daily');
  await button('Move World markets down').click();
  await button('Save dashboard').click();
  await page.getByLabel('Return window').selectOption('60');
  await button('Load Daily').click();
  await expect(page.getByLabel('Return window')).toHaveValue('10');
  await page.getByLabel('Auto · Watchlist earnings').check();
  await page.reload();
  await expect(page.getByLabel('Auto · Watchlist earnings')).toBeChecked();
  await summary('Event reactions');
  await expect(page.getByLabel('Include premarket and after-hours bars')).toBeVisible();
  await page.goto(runtime.url+'/#watchlist');
  await summary('Filters and dynamic lists');
  await page.getByLabel('Listing search').fill('QQQ');
  await page.getByLabel('List name').fill('Tracked');
  await button('Save dynamic list').click();
  await button('Record current matches').click();
  await summary('Saved list history');
  await expect(page.getByText(/After · .*QQQ/).first()).toBeAttached();
  await button('Heatmap').click();
  await page.getByLabel('Aggregate by').selectOption('group');
  await expect(page.locator('.watch-heat')).toContainText('covered');
  await page.goto(runtime.url+'/#markets/news');
  await button('For me').click();
  await page.getByLabel('Prioritize portfolio holdings').selectOption('first');
  await expect(page.locator('.news-story').first()).toContainText('Holding');
  await expect(page.locator('.news-story').first()).toContainText('Priority match');
  await page.goto(runtime.url+'/#portfolio');
  await expect(page.locator('.holdings-summary')).toContainText('50.0%');
  await button('Compare accounts & goals').click();
  await summary('Compare on a shared date');
  await expect(page.getByLabel('Shared UTC date')).toBeVisible();
  await summary('ETF constituents');
  await page.getByLabel('Disclosure date').fill('2026-01-10');
  await page.getByLabel('Fund disclosure rows').fill(spy.isin+','+apple.isin+',8');
  await button('Calculate overlap').click();
  await expect(page.getByText(/Estimated through/)).toContainText('$80.00');
  await page.getByLabel('Annual volatility assumption %').fill('15');
  await expect(page.getByText(/Parallel stress/)).toBeVisible();
  await page.setViewportSize({width:390,height:830});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
  console.log('PASS saved market dashboards, reminders, dynamic history, heat groups, local news ranking and portfolio scenarios');
}finally{await browser.close();await runtime.close();}
