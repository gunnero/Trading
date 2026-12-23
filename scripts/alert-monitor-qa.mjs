import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';
import {openAt,sampleChain} from '../tests/fixtures/chain.mjs';

const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const page=await browser.newPage({viewport:{width:390,height:820},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
  const errors=[],actions=[];
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.clock.setFixedTime(new Date(openAt));
  await mockMarket(page);await mockBriefing(page);
  const leg=sampleChain('QQQ').contracts.find(c=>c.strike===612&&c.right==='C');
  const rule={id:'local-id',symbol:'QQQ',listing:'QQQ',key:leg.key,label:'QQQ 612 Call · '+leg.expiry,expiry:leg.expiry,field:'bid',above:true,target:999};
  await page.addInitScript(value=>{
    window.testNotices=[];
    window.Notification=class{
      static permission='granted';
      static requestPermission(){return Promise.resolve('granted');}
      constructor(title){window.testNotices.push(title);}
    };
    const key='trading-desk.contract-alerts.v1';
    if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify([value]));
  },rule);
  await page.route('**/api/options/chain?*',route=>{
    const p=new URL(route.request().url()).searchParams;
    return route.fulfill({json:sampleChain(p.get('symbol'),p.get('expiry')||undefined,openAt,1,+p.get('center'))});
  });
  await page.route('**/api/options/pins**',route=>route.fulfill({json:route.request().method()==='GET'?{pins:[leg]}:{verified:true}}));
  let priceRule={accountLabel:'Synthetic test',revision:2,id:'P1',mode:'above',price:12,listing:'NASDAQ:QQQ',currency:'USD',connected:true,enabled:true};
  await page.route('**/api/portfolio/insights/alerts',route=>{
    if(route.request().method()==='POST'){
      expect(route.request().postDataJSON()).toEqual({action:'pause',revision:2,id:'P1'});
      priceRule={...priceRule,enabled:false,revision:3};
    }
    return route.fulfill({json:{rules:[priceRule]}});
  });
  let remote={...rule,id:'server-id',field:'ask',state:'Watching'};
  await page.route('**/api/options/alerts',route=>{
    if(route.request().method()==='POST'){
      const change=route.request().postDataJSON();
      actions.push(change);
      remote={...remote,paused:change.action==='pause',state:change.action==='pause'?'Paused by owner':'Watching'};
    }
    return route.fulfill({json:{rules:[remote],enabled:true,history:[],archive:[]}});
  });
  const button=name=>page.getByRole('button',{name,exact:true});
  async function checkWidth(region){
    for(const width of [320,390,768,1024]){
      await page.setViewportSize({width,height:width===1024?740:820});
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
      await expect.poll(()=>region.evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1);
    }
    await page.setViewportSize({width:390,height:820});
  }
  await page.goto(runtime.url+'/#settings/workspace');
  await page.getByText('Chart shortcuts',{exact:true}).tap();
  await page.getByLabel('Expand price chart key').selectOption('X');
  await expect(page.getByLabel('Zoom time out chart key').locator('option[value=X], option:has-text("X")').first()).toHaveAttribute('disabled','');
  await page.goto(runtime.url+'/#overview');
  const chart=page.locator('.chart-panel').first();
  const price=chart.locator('.price-chart').first();
  await chart.getByRole('button',{name:'Interact with chart',exact:true}).tap();
  await chart.getByRole('button',{name:'Crosshair',exact:true}).tap();
  const layer=chart.locator('.touch-inspect-layer');
  await layer.tap({position:{x:95,y:68}});
  await expect(chart.locator('.touch-inspector')).toContainText('C ');
  await expect(layer.locator('i')).toHaveCount(2);
  await chart.getByRole('button',{name:'Done',exact:true}).tap();
  await expect(layer).toHaveCount(0);
  const before=await price.getAttribute('data-price-scale');
  await price.press('x');
  await expect.poll(()=>price.getAttribute('data-price-scale')).not.toBe(before);
  await price.press('Home');
  await expect(price).toHaveAttribute('data-price-scale','auto');
  await button('Notification center').tap();
  const inbox=page.getByRole('dialog',{name:'Notification center'});
  await inbox.getByText('Manage monitoring and delivery').tap();
  await inbox.getByText(/Browser contract rules ·/).tap();
  await inbox.getByRole('button',{name:'Pause rule'}).tap();
  await inbox.getByRole('spinbutton',{name:'Threshold',exact:true}).fill('1000');
  await inbox.getByRole('button',{name:'Update threshold'}).tap();
  await expect(inbox).toContainText('≥ 1000');
  await inbox.getByText(/Background contract rules ·/).tap();
  await inbox.getByRole('button',{name:'Pause rule'}).tap();
  await expect.poll(()=>actions).toEqual([{action:'pause',id:'server-id'}]);
  await inbox.getByText('Portfolio price rules',{exact:true}).tap();
  await inbox.getByText('Pause price rule').tap();
  await expect(inbox.getByText('Arm price rule')).toBeVisible();
  await inbox.getByText('Economic and earnings reminders',{exact:true}).tap();
  await inbox.getByLabel('Remind me before').selectOption('60');
  await inbox.getByLabel('Auto · High-impact US releases').check();
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('trading-desk.market-reminders.v1.settings')))).toEqual({macro:true,reports:false,lead:60});
  await inbox.getByText('Enable setup notifications',{exact:true}).tap();
  await inbox.getByLabel('Scheduled market reminders').check();
  async function fire(minutes){
    await page.evaluate(({minutes,at})=>{
      localStorage.setItem('trading-desk.market-reminders.v1',JSON.stringify([{title:'Synthetic event',label:'Test',id:'a',start:at-1000,until:at+minutes*60000}]));
      window.dispatchEvent(new Event('market-reminders'));
    },{minutes,at:openAt});
  }
  await fire(15);
  await expect.poll(()=>page.evaluate(()=>window.testNotices)).toEqual(['Trading Desk · Scheduled market reminder']);
  await inbox.getByText('Mute for 1 hour').tap();
  await fire(30);
  await expect(page.locator('aside[aria-label="Event reminders"]')).toContainText('Synthetic event');
  await expect.poll(()=>page.evaluate(()=>window.testNotices.length)).toBe(1);
  await inbox.getByText(/Delivery templates ·/).tap();
  await inbox.getByLabel('Template name').fill('Workday');
  await inbox.getByText('Save current settings').tap();
  await expect(inbox).toContainText('Workday');
  await checkWidth(inbox);
  await inbox.getByLabel('Close dialog').tap();
  await page.goto(runtime.url+'/#options/QQQ');
  await page.getByText('Liquidity heatmap',{exact:true}).tap();
  await page.getByRole('button',{name:/^Heatmap QQQ 612 Call/}).tap();
  await page.getByRole('button',{name:/^Contract alerts/}).tap();
  const rules=page.getByRole('dialog',{name:'Contract alerts'});
  await rules.getByText(/Contract templates/).tap();
  await rules.getByLabel('Threshold',{exact:true}).fill('99');
  await rules.getByLabel('Template name').fill('My spread');
  await rules.getByText('Save current settings').tap();
  await rules.getByLabel('Threshold',{exact:true}).fill('2');
  await rules.getByRole('button',{name:'Apply',exact:true}).tap();
  await expect(rules.getByLabel('Threshold',{exact:true})).toHaveValue('99');
  await checkWidth(rules);
  await rules.getByLabel('Close dialog').tap();
  await button('Active trade mode').tap();
  const panel=page.getByRole('complementary',{name:'Active trade'});
  await expect(panel).toContainText('Live');
  await panel.getByText('Active trades',{exact:true}).tap();
  const monitor=page.getByRole('dialog',{name:'Active trades'});
  await expect(monitor).toContainText('Full workspace');
  await expect(monitor).toContainText('bid ≥ 1000');
  await expect(monitor).toContainText('Width');
  await checkWidth(monitor);
  await monitor.getByText('Private view').tap();
  await expect(monitor).not.toContainText('bid ≥ 1000');
  await monitor.getByRole('button',{name:'Show alerts'}).tap();
  await monitor.getByLabel('Close dialog').tap();
  expect(errors).toEqual([]);
  console.log('PASS chart crosshair and shortcuts, central rules, two template types and compact monitor at four widths');
}finally{await browser.close();await runtime.close();}
