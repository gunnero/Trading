import {expect} from '@playwright/test';
import {launchBrowser} from './qa-browser.mjs';
import {testRuntime} from './qa-runtime.mjs';
import {mockMarket,indicatorFixture} from '../tests/fixtures/market.mjs';
import {mockBriefing} from '../tests/fixtures/briefing.mjs';

const runtime=await testRuntime(),browser=await launchBrowser();
try{
  const base=runtime.url+'/api/journal/charts';
  expect((await fetch(base)).status).toBe(401);
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await mockMarket(page);await mockBriefing(page);
  await page.route('**/api/market/chart?*',route=>{
    const query=new URL(route.request().url()).searchParams;
    return route.fulfill({json:indicatorFixture(query.get('symbol'),query.get('interval'))});
  });
  await page.goto(runtime.url+'/#overview');
  const main=page.getByRole('region',{name:'QQQ chart',exact:true});
  const button=(region,name)=>region.getByRole('button',{name,exact:true});
  await button(main,'Drawing tools').click();
  await button(main,'Horizontal level').click();
  const chart=main.locator('.drawing-surface');
  await chart.click({position:{x:80,y:100}});
  await expect(main.locator('.drawing-shape')).toHaveCount(1);
  await button(main,'Save chart to Journal').click();
  await expect(main.getByText('Saved in Journal → Chart captures')).toBeVisible();
  await button(page.locator('.desk-rail'),'Journal').click();
  await button(page,'Chart captures').click();
  const picture=page.getByAltText('QQQ 4h saved chart');
  await expect.poll(()=>picture.evaluate(img=>img.naturalWidth)).toBeGreaterThan(200);
  const src=await picture.getAttribute('src');
  expect((await fetch(runtime.url+src)).status).toBe(401);
  const amber=await picture.evaluate(img=>{
    const canvas=document.createElement('canvas');
    canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
    const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
    const {data}=ctx.getImageData(0,0,canvas.width,canvas.height);
    let count=0;
    for(let i=0;i<data.length;i+=4)if(data[i]===239&&data[i+1]===189&&data[i+2]===78)count++;
    return count;
  });
  expect(amber).toBeGreaterThan(200);
  page.once('dialog',dialog=>dialog.accept());
  await button(page,'Delete capture').click();
  await expect(picture).toHaveCount(0);
  expect(errors).toEqual([]);
  console.log('PASS Private chart, rendered drawing, signed-out denial and capture deletion');
}finally{await browser.close();await runtime.close();}
