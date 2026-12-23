import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt,sampleChain} from '../tests/fixtures/chain.mjs';
import {journalTabs} from '../src/data/journal-navigation.mjs';
import {marketTabs,routeView} from '../src/data/navigation.mjs';

const routes=['overview','levels','sentiment','watchlist','options','ask','ask/alerts',
  ...marketTabs.map(t=>t.route),
  ...journalTabs.filter(t=>t.id!=='other').map(t=>'journal/'+t.id),'journal/broker/cfd',
  'portfolio','portfolio/activity',...['exposure','monitor','allocation','performance','calendar','alerts','reports','annual'].map(k=>'portfolio/insights/'+k),
  ...['account','connections','charts','transfers','watchlist','workspace'].map(k=>'settings/'+k)];
const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const errors=[],findings=[];
  let count=0,tables=0;
  for(const [theme,width] of [['dark',1440],['light',390]]){
    const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<500,reducedMotion:'reduce'});
    page.setDefaultTimeout(8000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.clock.setFixedTime(new Date(openAt));
    await page.addInitScript(value=>localStorage.setItem('trading-desk.appearance',value),theme);
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin!==runtime.url)return route.abort();
      if(/^\/api\/(market\/|options\/(chain|flow|walls)|news|earnings|calendar|company|sentiment)/.test(url.pathname))
        return route.fulfill({status:503,json:{message:'Unavailable in fixture'}});
      return route.continue();
    });
    await mockMarket(page);await mockBriefing(page);
    await page.route('**/api/options/chain?*',route=>{
      const p=new URL(route.request().url()).searchParams;
      return route.fulfill({json:sampleChain(p.get('symbol'),p.get('expiry')||undefined,openAt,1,+p.get('center'))});
    });
    for(const route of routes){
      await page.goto(runtime.url+'/#'+route);
      await expect(page.locator('.app-shell')).toHaveAttribute('data-section',routeView(route));
      await page.locator('main h1:visible').first().waitFor({state:'visible'});
      await page.waitForTimeout(240);
      const result=await page.evaluate(()=>{
        const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
        const list=selector=>Array.from(document.querySelectorAll(selector)).filter(visible);
        const problems=new Set();
        const targets=list('.app-shell :is(button,a[href],input,select,textarea,summary,[role=button])');
        for(const el of targets){
          const css=getComputedStyle(el),bounds=el.getBoundingClientRect();
          const id=el.tagName+'.'+el.classList[0];
          if(css.fontFamily!==getComputedStyle(el.closest('.app-shell')).fontFamily)problems.add(id+' font family');
          if(el.textContent.trim()&&parseFloat(css.fontSize)<11)problems.add(id+' small text '+css.fontSize);
          if(['SELECT','TEXTAREA','INPUT'].includes(el.tagName)&&!['checkbox','radio','range','color','file'].includes(el.type)&&
            matchMedia('(pointer:coarse)').matches&&parseFloat(css.fontSize)<16)problems.add(id+' touch font '+css.fontSize);
          if(bounds.width<1||bounds.height<1)problems.add(id+' collapsed');
          if(el.matches('.button')&&!el.matches('.icon-button')&&bounds.height<26)problems.add(id+' height');
          if(el.matches('button,summary')&&el.scrollWidth-el.clientWidth>2&&css.overflowX!=='hidden'&&css.display!=='inline')
            problems.add(id+' content overflow '+el.textContent.slice(0,32)+' '+el.scrollWidth+'/'+el.clientWidth);
        }
        for(const title of list('main h1')){
          if(parseFloat(getComputedStyle(title).fontSize)>28)problems.add('Oversized heading');
        }
        const tables=list('main table');
        for(const table of tables){
          if(getComputedStyle(table).fontVariantNumeric!=='tabular-nums')problems.add(table.className+' table numeric style');
        }
        if(document.documentElement.scrollWidth-innerWidth>1)problems.add('Page overflow');
        return {count:targets.length,tables:tables.length,problems:[...problems]};
      });
      if(!result.count||result.problems.length)findings.push({route,width,...result});
      count+=result.count;tables+=result.tables;
    }
    await page.close();
  }
  console.log(JSON.stringify({routes:routes.length,views:routes.length*2,count,tables,errors,findings}));
  expect(errors).toEqual([]);expect(findings).toEqual([]);
}finally{await browser.close();await runtime.close();}
