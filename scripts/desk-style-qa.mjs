import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt,sampleChain} from '../tests/fixtures/chain.mjs';

const runtime=await testRuntime();
let browser;
try{
  browser=await launchBrowser();
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  await page.addInitScript(()=>localStorage.setItem('trading-desk.appearance','dark'));
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.clock.setFixedTime(new Date(openAt));
  await mockMarket(page);await mockBriefing(page);
  await page.route('**/api/options/chain?*',route=>route.fulfill({json:sampleChain(new URL(route.request().url()).searchParams.get('symbol'))}));
  const nav=page.locator('.desk-rail');
  await page.goto(runtime.url+'/#overview');
  for(const name of ['Overview','Options Chain','Ask DESK','Journal','Markets','Watchlist','Portfolio Manager','News','Settings']){
    const item=nav.getByRole('button',{name,exact:true});
    await item.click();
    await expect(item).toHaveAttribute('aria-current','page');
    const heading=page.locator('main h1:visible').first();
    await expect(heading).toBeVisible();
    await page.waitForTimeout(250);
    const style=await heading.evaluate(el=>{
      const s=getComputedStyle(el);
      return {font:s.fontFamily,weight:s.fontWeight,size:parseFloat(s.fontSize),overflow:document.documentElement.scrollWidth-innerWidth};
    });
    expect(style.size,name).toBe(26);
    expect(style.font,name).toContain('Inter');
    expect(style.weight,name).toBe('700');
    expect(style.overflow,name).toBeLessThanOrEqual(1);
    console.log(name,style.size);
    if(name==='Ask DESK'){
      await expect(nav.getByRole('button',{name:'News',exact:true})).toBeVisible();
      await expect(nav.getByText('Recent chats',{exact:true})).toBeVisible();
    }
    if(name!=='Settings'){
      const help=page.locator('main button.metric-help').first();
      await help.click();
      const dialog=page.getByRole('dialog',{name:/ help$/});
      await expect(dialog.locator('dt').first()).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(help).toBeFocused();
    }
    if(process.env.DESK_CAPTURE)await page.screenshot({path:process.env.DESK_CAPTURE+'/'+name+'.png'});
  }
  const items=await nav.locator('.rail-section button').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label')));
  expect(items).toEqual(['Overview','Options Chain','Options Flow','Ask DESK','Journal','Markets','Watchlist','Portfolio Manager','News']);
  await page.goto(runtime.url+'/#settings/workspace');
  const settings=page.getByRole('region',{name:'Menu order'});
  await settings.getByRole('button',{name:'Move Journal up',exact:true}).click();
  await expect(nav.locator('.rail-section button').nth(3)).toHaveText('Journal');
  await settings.getByRole('button',{name:'Pin News',exact:true}).click();
  await page.reload();
  await expect(nav.locator('.rail-section button').first()).toHaveText('News');
  await expect(nav.locator('.rail-section button')).toHaveCount(9);
  await settings.getByText('Restore menu order').click();
  await expect(nav.locator('.rail-section button').first()).toHaveText('Overview');
  const searchKey=page.getByLabel('Search shortcut',{exact:true});
  await searchKey.selectOption('1');
  const newsKey=page.getByLabel('News shortcut');
  await expect(newsKey.locator('option[value="1"]')).toHaveJSProperty('disabled',true);
  await newsKey.selectOption('2');
  await page.reload();
  await expect(searchKey).toHaveValue('1');
  await page.keyboard.press('Control+Shift+1');
  const search=page.getByRole('combobox',{name:'Search the desk'});
  await expect(search).toBeFocused();
  await page.keyboard.press('Control+Shift+2');
  await expect(search).toBeFocused();
  await search.press('Escape');
  await page.keyboard.press('Control+Shift+2');
  await expect(page.locator('main h1:visible').first()).toContainText('News');
  await page.goto(runtime.url+'/#settings/workspace');
  await page.getByText('Restore shortcuts').click();
  await expect(searchKey).toHaveValue('K');
  const shell=page.locator('.app-shell');
  const railHeight=async()=> (await nav.locator('.rail-section button').first().boundingBox()).height;
  const comfortable=await railHeight();
  await page.getByRole('button',{name:'Compact',exact:true}).click();
  const compact=await railHeight();
  expect(compact).toBeLessThan(comfortable);
  await page.getByRole('button',{name:'Extra compact',exact:true}).click();
  await page.reload();
  await expect(shell).toHaveAttribute('data-density','extra');
  expect(await railHeight()).toBeLessThan(compact);
  const profiles=page.getByRole('region',{name:'Workspace profiles'});
  await profiles.getByRole('button',{name:'Save Trading layout'}).click();
  await page.getByRole('button',{name:'Comfortable',exact:true}).click();
  await settings.getByRole('button',{name:'Pin News',exact:true}).click();
  await profiles.getByRole('button',{name:'Save Research layout'}).click();
  await page.reload();
  await profiles.getByRole('button',{name:'Apply Trading layout'}).click();
  await expect(shell).toHaveAttribute('data-density','extra');
  await expect(nav.locator('.rail-section button').first()).toHaveText('Overview');
  await profiles.getByRole('button',{name:'Apply Research layout'}).click();
  await expect(shell).toHaveAttribute('data-density','comfortable');
  await expect(nav.locator('.rail-section button').first()).toHaveText('News');
  await profiles.getByRole('button',{name:'Apply Trading layout'}).click();
  const accent=page.getByLabel('Accent color',{exact:true});
  await accent.selectOption('Ocean');
  await page.reload();
  await expect(accent).toHaveValue('Ocean');
  const color=()=>page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--primary').trim());
  expect(await color()).toBe('#91caff');
  await page.getByText('Restore theme colors').click();
  expect(await color()).toBe('#bb9aff');
  await page.setViewportSize({width:390,height:844});
  for(const name of ['Watchlist','Ask DESK','News']){
    await page.getByRole('button',{name:'Open navigation',exact:true}).click();
    const drawer=page.getByRole('dialog',{name:'Navigation'}).getByRole('navigation',{name:'Main navigation'});
    expect(await drawer.getByRole('button').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label')))).toEqual(items);
    await drawer.getByRole('button',{name,exact:true}).click();
    await expect(drawer).toBeHidden();
    if(name==='Watchlist'){
      await page.getByText(/Filters and dynamic lists/).click();
      await expect(page.getByRole('searchbox',{name:'Listing search'})).toBeVisible();
    }
    else await expect(page.locator('main h1:visible').first()).toContainText(name);
  }
  expect(errors).toEqual([]);
  console.log('PASS core route styles');
}finally{await browser?.close();await runtime.close();}
