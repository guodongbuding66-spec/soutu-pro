import {test,expect,chromium} from '@playwright/test';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
test('installed MV3 extension collects a real page and crops captured pixels',async()=>{
 test.setTimeout(60000);
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'soutu-extension-'));
 const extension=path.resolve('extension');
 let context;
 try{
  context=await chromium.launchPersistentContext(dir,{channel:'chromium',headless:true,viewport:{width:900,height:700},acceptDownloads:true,args:['--disable-extensions-except='+extension,'--load-extension='+extension]});
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker',{timeout:15000});
  const id=new URL(worker.url()).hostname;
  const page=context.pages()[0]||await context.newPage();
  await page.route('**/extension-fixture.html',r=>r.fulfill({contentType:'text/html',body:'<title>Extension fixture</title><img alt="Garden shed" width="240" height="180" src="/fixture.png">'}));
  await page.route('**/fixture.png',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180"><rect width="240" height="180" fill="red"/></svg>'}));
  await page.goto('http://127.0.0.1:4173/extension-fixture.html');await page.locator('img').evaluate(i=>i.decode());
  const result=await worker.evaluate(async()=>{const tabs=await chrome.tabs.query({});const tab=tabs.find(x=>x.url?.includes('/extension-fixture.html'));const [r]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:soutuCollectPage,args:['images']});return r.result});
  expect(result.results).toHaveLength(1);expect(result.results[0].title).toBe('Garden shed');
  const screenshot=await page.screenshot();
  await worker.evaluate(async data=>chrome.storage.session.set({soutuCapture:data}),'data:image/png;base64,'+screenshot.toString('base64'));
  const capture=await context.newPage();await capture.goto('chrome-extension://'+id+'/capture.html');
  await expect(capture.locator('#status')).toContainText('拖动鼠标');
  const box=await capture.locator('#stage').boundingBox();
  await capture.mouse.move(box.x+box.width*.1,box.y+box.height*.1);await capture.mouse.down();await capture.mouse.move(box.x+box.width*.5,box.y+box.height*.5,{steps:4});await capture.mouse.up();
  await expect(capture.locator('#download')).toBeEnabled();
  const pending=capture.waitForEvent('download');await capture.locator('#download').click();const dl=await pending;const png=await fs.readFile(await dl.path());expect(png.readUInt32BE(16)).toBeGreaterThan(100);expect(png.readUInt32BE(20)).toBeGreaterThan(100);expect(png.readUInt32BE(16)).toBeLessThan(900);
  await capture.screenshot({path:'test-results/v981-extension-crop.png'});
  const popup=await context.newPage();await popup.goto('chrome-extension://'+id+'/popup.html');await expect(popup.locator('#batchImages')).toBeVisible();await expect(popup.locator('#region')).toBeVisible();
  await popup.screenshot({path:'test-results/v981-extension-popup.png'});
 }finally{await context?.close();await fs.rm(dir,{recursive:true,force:true})}
});
