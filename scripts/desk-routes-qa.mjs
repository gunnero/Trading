import assert from 'node:assert/strict';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {fixture} from '../tests/fixtures/journal.mjs';
import {testFetch} from '../tests/fixtures/auth.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt,sampleChain} from '../tests/fixtures/chain.mjs';
import {marketTabs,portfolioTabs,canonicalRoute} from '../src/data/navigation.mjs';
import {journalTabs} from '../src/data/journal-navigation.mjs';

const routes=['overview','levels','options','ask','ask/alerts','watchlist','sentiment',
  ...marketTabs.map(t=>t.route),...portfolioTabs.map(t=>t.route),
  ...journalTabs.map(t=>'journal/'+t.id),'journal/broker/cfd',
  ...['monitor','allocation','performance','calendar','alerts','reports','annual'].map(id=>'portfolio/insights/'+id),
  ...['watchlist','account','charts','transfers','workspace','connections'].map(id=>'settings/'+id)];
const runtime=await testRuntime(),browser=await launchBrowser(),problems=[];
try{
  const initial=await(await testFetch(runtime.url+'/api/workspace')).json();
  const data={...initial.data,journal:{version:1,trades:[fixture(),fixture({firm:'QA importer',id:'imported'})]}};
  assert.equal((await testFetch(runtime.url+'/api/workspace',{method:'PUT',
    headers:{'Content-Type':'application/json','X-Opening-Bell-Client':'web'},body:JSON.stringify({revision:initial.revision,data})})).ok,true);
  for(const width of [1440,820,390,320]){
    const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<1000});
    let current='',count=0;
    page.on('pageerror',error=>problems.push([width,current,error.message]));
    await page.clock.setFixedTime(new Date(openAt));
    // Keep the audit independent of providers and do not follow third-party links.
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
    for(const path of routes){
      current=path;
      await page.goto(runtime.url+'/#'+path);
      await page.locator('main').first().waitFor({state:'visible',timeout:10000});
      await page.waitForFunction(()=>document.querySelector('main').innerText.trim().length>30);
      await page.waitForTimeout(300);
      if(width===320&&path===routes[0])await page.addStyleTag({content:'html{font-size:200%}'});
      const report=await page.evaluate(()=>{
        const root=document.querySelector('main');
        const visible=el=>el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden';
        const named=el=>el.getAttribute('aria-label')||el.title||el.textContent?.trim()||
          el.getAttribute('aria-labelledby')?.split(/\s+/).some(id=>document.getElementById(id)?.textContent.trim())||
          Array.from(el.labels||[]).some(label=>label.textContent.trim())||el.querySelector('img[alt]')?.alt;
        const missing=[...root.querySelectorAll('button,input:not([type=hidden]),select,textarea,a[href]')]
          .filter(el=>visible(el)&&!named(el)).map(el=>[el.tagName,el.className,el.placeholder]);
        const brokenRefs=[];
        const attributes=['aria-labelledby','aria-describedby','aria-controls','aria-activedescendant'];
        for(const el of root.querySelectorAll(attributes.map(name=>'['+name+']').join(','))){
          if(!visible(el))continue;
          for(const key of attributes){
            if(key==='aria-controls'&&el.getAttribute('aria-expanded')!=='true')continue;
            const value=el.getAttribute(key);
            if(value==null)continue;
            for(const id of value.trim().split(/\s+/)){
              if(!document.getElementById(id))brokenRefs.push([el.tagName,key,id]);
            }
          }
        }
        const external=[...root.querySelectorAll('a[href]:not([href^="#"])')].filter(a=>{
          try{
            const url=new URL(a.href);
            return url.origin===location.origin?false:url.protocol!=='https:'||!!url.username||!!url.password||
              (a.target==='_blank'&&!a.relList.contains('noreferrer')&&!a.relList.contains('noopener'));
          }catch{return true;}
        }).map(a=>a.textContent.trim().slice(0,40));
        const ids=[...root.querySelectorAll('[id]')].filter(visible).map(el=>el.id);
        return {missing,external,brokenRefs,duplicates:ids.filter((id,i)=>ids.indexOf(id)!==i),width:document.documentElement.scrollWidth,route:location.hash,
          buttons:root.querySelectorAll('button').length,
          unfinished:/\b(coming soon|not implemented|under construction)\b/i.test(root.innerText),
          links:[...root.querySelectorAll('a[href^="#"]')].map(a=>a.getAttribute('href'))};
      });
      count+=report.buttons;
      if(report.missing.length||report.duplicates.length||report.external.length)
        problems.push([width,path,report.missing,report.duplicates,report.external]);
      if(report.brokenRefs.length)problems.push([width,path,report.brokenRefs]);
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
