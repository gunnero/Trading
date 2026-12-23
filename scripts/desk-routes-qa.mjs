import assert from 'node:assert/strict';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt,sampleChain} from '../tests/fixtures/chain.mjs';
import {marketTabs,portfolioTabs,canonicalRoute} from '../src/data/navigation.mjs';
import {journalTabs} from '../src/data/journal-navigation.mjs';

const routes=['overview','levels','options','ask','ask/alerts','watchlist','sentiment',
  ...marketTabs.map(t=>t.route),...portfolioTabs.map(t=>t.route),
  ...journalTabs.filter(t=>t.id!=='other').map(t=>'journal/'+t.id),
  ...['watchlist','account','charts','transfers','workspace','connections'].map(id=>'settings/'+id)];
const runtime=await testRuntime(),browser=await launchBrowser(),problems=[];
try{
  for(const width of [1440,820,390]){
    const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<1000});
    let current='',count=0;
    page.on('pageerror',error=>problems.push([width,current,error.message]));
    await page.clock.setFixedTime(new Date(openAt));
    await mockMarket(page);await mockBriefing(page);
    await page.route('**/api/options/chain?*',route=>{
      const p=new URL(route.request().url()).searchParams;
      return route.fulfill({json:sampleChain(p.get('symbol'),p.get('expiry')||undefined,openAt,1,+p.get('center'))});
    });
    for(const path of routes){
      current=path;
      await page.goto(runtime.url+'/#'+path);
      await page.locator('main').first().waitFor({state:'visible',timeout:10000});
      await page.waitForFunction(()=>document.querySelector('main').innerText.trim().length>30);
      await page.waitForTimeout(300);
      const report=await page.evaluate(()=>{
        const root=document.querySelector('main');
        return {width:document.documentElement.scrollWidth,route:location.hash,
          buttons:root.querySelectorAll('button').length,
          unfinished:/\b(coming soon|not implemented|under construction)\b/i.test(root.innerText),
          links:[...root.querySelectorAll('a[href^="#"]')].map(a=>a.getAttribute('href'))};
      });
      count+=report.buttons;
      if(report.width>width+1||report.unfinished||canonicalRoute(report.route)!==path)
        problems.push([width,path,report.width,report.route,report.unfinished]);
      for(const link of report.links){
        if(link==='#'||(canonicalRoute(link)==='overview'&&link!=='#overview'))problems.push([width,path,link]);
      }
    }
    console.log(width,routes.length,'routes checked,',count,'rendered buttons including repeated controls');
    await page.close();
  }
  assert.deepEqual(problems,[]);
}finally{await browser.close();await runtime.close();}
