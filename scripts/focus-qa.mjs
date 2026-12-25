import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt} from '../tests/fixtures/chain.mjs';

const runtime=await testRuntime();
let browser;
try{
  browser=await launchBrowser();
  const page=await browser.newPage({reducedMotion:'reduce'});
  await page.clock.setFixedTime(new Date(openAt));
  await mockMarket(page);
  await mockBriefing(page);
  const button=name=>page.getByRole('button',{name,exact:true});
  const drawer=page.getByRole('dialog',{name:'Navigation',exact:true});
  const input=page.getByRole('combobox',{name:'Search the desk'});
  const dialog=page.getByRole('dialog',{name:'Search Trading Desk'});
  const key=k=>page.keyboard.press(k);
  for(const width of [1280,390]){
    await page.setViewportSize({width,height:820});
    await page.goto(runtime.url+'/#overview');
    const open=button(width>950?'More':'Open navigation');
    await open.press('Enter');
    await expect(button('Close navigation menu')).toBeFocused();
    await key('Shift+Tab');
    await expect(button('Log out')).toBeFocused();
    await key('Tab');
    await expect(button('Close navigation menu')).toBeFocused();
    await key('Escape');
    await expect(open).toBeFocused();
    await open.press('Enter');
    await drawer.locator('.desk-search-button').press('Enter');
    await expect(input).toBeFocused();
    await key('Escape');
    await expect(open).toBeFocused();

    // A pointer activation can leave the previous input focused in Safari.
    await open.evaluate(button=>button.blur());
    await open.click();
    await expect(button('Close navigation menu')).toBeFocused();
    await expect(page.locator('.skip-content:not([inert] *)')).toHaveCount(0);
    await expect(page.locator('.nav-scrim')).toHaveAttribute('aria-hidden','true');
    await key('Escape');
    await expect(drawer).toBeHidden();
    await expect(open).toBeFocused();
    if(width===1280){
      const search=page.locator('.desk-rail .desk-search-button');
      await search.press('Enter');
      await expect(input).toBeFocused();
      await button('Show more results').press('Enter');
      await expect(input).toBeFocused();
      await expect(input).toHaveAttribute('aria-activedescendant','desk-result-50');
      const selected=dialog.getByRole('option',{selected:true});
      await expect(selected).toHaveAttribute('aria-posinset','51');
      const status=dialog.getByRole('status');
      await expect.poll(async()=>status.evaluate(label=>{
        const total=label.closest('dialog').querySelector('[aria-selected=true]').getAttribute('aria-setsize');
        return Number(total)>50&&label.textContent===total+' results';
      })).toBe(true);
      await key('ArrowUp');
      await expect(input).toHaveAttribute('aria-activedescendant','desk-result-49');
      await input.fill('Key levels');
      await input.press('Enter');
      await expect(page).toHaveURL(/#levels$/);
      await search.press('Enter');
      await button('Clear recent destinations').press('Enter');
      await expect(input).toBeFocused();
      await expect(button('Clear recent destinations')).toHaveCount(0);
      await input.fill('nothingmatches');
      await expect(status).toHaveText('0 results');
      await expect(input).not.toHaveAttribute('aria-activedescendant',/.+/);
      await key('Escape');
      await expect(search).toBeFocused();
    }
  }
  console.log('PASS navigation and search focus');
}finally{await browser?.close();await runtime.close();}
