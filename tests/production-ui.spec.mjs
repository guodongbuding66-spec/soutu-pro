import {openKeywordSearch,openKeywordOptions,openResultTools,showAllEngines,revealFixtureAnalysis} from './workspace-helpers.mjs';
import {test,expect} from '@playwright/test';
import {coordinateFixture,drawSelection,expectOverlay,expectRegion} from './crop-helpers.mjs';

const base=process.env.SOUTU_PRO_URL||'https://soutu-pro.vercel.app';
test.use({serviceWorkers:'block'});
test.setTimeout(90000);

async function pixelSignature(locator){
  return locator.evaluate(img=>{
    const c=document.createElement('canvas');c.width=24;c.height=24;
    const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(img,0,0,24,24);
    const d=x.getImageData(0,0,24,24).data;
    let h=2166136261;
    for(let i=0;i<d.length;i+=4){
      const v=((d[i]>>4)<<8)|((d[i+1]>>4)<<4)|(d[i+2]>>4);
      h^=v;h=Math.imul(h,16777619);
    }
    return (h>>>0).toString(16);
  });
}

test('production renders distinct official search-engine brands on desktop and mobile',async({page})=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});

  await page.setViewportSize({width:1440,height:1000});
  await page.goto(base+'/?official-brand-qa='+Date.now(),{waitUntil:'networkidle'});

  await showAllEngines(page);
  const imgs=page.locator('.engine-card .engine-brand img');
  await expect(imgs).toHaveCount(10);
  await expect.poll(async()=>imgs.evaluateAll(nodes=>nodes.every(i=>i.complete&&i.naturalWidth>0&&i.naturalHeight>0))).toBe(true);

  const sources=await imgs.evaluateAll(nodes=>nodes.map(i=>i.getAttribute('src')));
  expect(new Set(sources).size).toBeGreaterThanOrEqual(8);
  expect(sources.some(x=>decodeURIComponent(x||'').includes('gstatic.com/images/branding/product/2x/lens_96dp.png'))).toBeTruthy();
  expect(sources.some(x=>decodeURIComponent(x||'').includes('bing.com/favicon.ico'))).toBeTruthy();
  expect(sources.some(x=>decodeURIComponent(x||'').includes('yandex.com/favicon.ico'))).toBeTruthy();
  expect(sources.some(x=>decodeURIComponent(x||'').includes('tineye.com/favicon.ico'))).toBeTruthy();

  const signatures=[];
  for(let i=0;i<await imgs.count();i++)signatures.push(await pixelSignature(imgs.nth(i)));
  // Lens and Lens-shopping intentionally share one logo; Bing and Bing-shopping do too.
  // The remaining engines must still render visibly different official artwork.
  expect(new Set(signatures).size).toBeGreaterThanOrEqual(6);

  const texts=await page.locator('.engine-card .engine-mark').evaluateAll(nodes=>nodes.map(n=>n.textContent.trim()));
  expect(texts.every(t=>t==='')).toBeTruthy();

  await page.locator('.engines-section').screenshot({path:'test-results/production-engine-ui-desktop-9.3.1.png'});

  await page.setViewportSize({width:390,height:844});
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await expect.poll(()=>page.locator('.search-bar').evaluate(el=>getComputedStyle(el).position)).toBe('static');
  await page.locator('.engines-section').screenshot({path:'test-results/production-engine-ui-mobile-9.3.1.png'});

  const relevant=errors.filter(x=>!x.includes('favicon')&&!x.includes('Failed to load resource'));
  expect(relevant).toEqual([]);
});

test('production native search opens a real tab after a real Blob upload while script popups are disabled',async({page,context})=>{
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(()=>{window.__scriptPopupCalls=0;window.open=()=>{window.__scriptPopupCalls++;return null}});
  // Only the external engine document is a fixture; preparation, token API, Blob PUT and GET are live.
  await context.route('https://lens.google.com/**',route=>route.fulfill({status:200,contentType:'text/html',body:'<h1>External engine destination</h1>'}));
  await page.goto(base+'/?native-search-qa='+Date.now(),{waitUntil:'domcontentloaded'});
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  await page.locator('#fileInput').setInputFiles({name:'production-native-qa.png',mimeType:'image/png',buffer:png});
  await expect(page.locator('#sourceKind')).toContainText('本地文件');
  await page.locator('[data-preset="product"]').click();await page.locator('#runSearch').click();
  const tokenResponse=page.waitForResponse(response=>response.url().includes('/api/temp-token')&&response.request().method()==='POST');
  const popupPromise=page.waitForEvent('popup');
  await page.locator('[data-execution-id="google"] [data-execution-open]').click();
  const response=await tokenResponse;expect(response.status()).toBe(200);const token=await response.json();
  try{
    const popup=await popupPromise;await popup.waitForURL('https://lens.google.com/**');
    expect(new URL(popup.url()).searchParams.get('url')).toBe(token.url);
    const stored=await context.request.get(token.url);expect(stored.ok()).toBe(true);expect((await stored.body()).length).toBeGreaterThan(0);
    expect(await page.evaluate(()=>window.__scriptPopupCalls)).toBe(0);
    expect(new URL(page.url()).origin).toBe(new URL(base).origin);
    await expect(page.locator('#executionModal')).toBeVisible();
    await expect(page.locator('[data-execution-id="google"] .status-pill')).toContainText('已打开');
    await page.locator('#executionModal .modal').screenshot({path:'test-results/production-native-search-mobile.png'});
  }finally{
    const removed=await context.request.delete(token.deleteUrl);expect(removed.ok()).toBe(true);
  }
});

test('production auto-crop removes gray borders and reports real output dimensions',async({page})=>{
  await page.goto(base+'/?autocrop-qa='+Date.now(),{waitUntil:'domcontentloaded'});
  const fixture=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180"><rect width="240" height="180" fill="#f4f4f4"/><rect x="70" y="50" width="100" height="80" fill="#333"/></svg>');
  await page.locator('#fileInput').setInputFiles({name:'production-autocrop-qa.svg',mimeType:'image/svg+xml',buffer:fixture});
  await page.locator('[data-process="autocrop"]').click();await expect(page.locator('#dims')).toHaveText('104 × 84');
  await expect(page.locator('#imageProcessStatus')).toContainText('240 × 180 → 104 × 84');
  const output=await page.evaluate(async()=>{const img=document.querySelector('#previewImg');await img.decode();const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;const context=canvas.getContext('2d');context.drawImage(img,0,0);const data=context.getImageData(0,0,canvas.width,canvas.height).data;let count=0;for(let i=0;i<data.length;i+=4)if(data[i]===51&&data[i+1]===51&&data[i+2]===51&&data[i+3]===255)count++;return{width:canvas.width,height:canvas.height,productPixels:count}});
  expect(output).toEqual({width:104,height:84,productPixels:8000});
  await page.locator('[data-use="original"]').click();await expect(page.locator('#dims')).toHaveText('240 × 180');
  await page.locator('[data-use="processed"]').click();await expect(page.locator('#dims')).toHaveText('104 × 84');
});

test('production manual crop preserves exactly the pixels displayed inside the selection',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});await page.setViewportSize({width:1440,height:1000});
  await page.goto(base+'/?manual-crop-qa='+Date.now(),{waitUntil:'domcontentloaded'});
  const buffer=await coordinateFixture(page,1448,1086);
  await page.locator('#fileInput').setInputFiles({name:'production-manual-crop-qa.png',mimeType:'image/png',buffer});
  await expect(page.locator('#dims')).toHaveText('1448 × 1086');await page.locator('#cropBtn').click();
  const region={x:480,y:210,w:968,h:786};await drawSelection(page,region);await expectOverlay(page,region);
  await expect(page.locator('#cropHint')).toContainText('968 × 786');
  await page.setViewportSize({width:390,height:844});await page.locator('#imageStage').scrollIntoViewIfNeeded();await expectOverlay(page,region);
  await page.locator('#applyCrop').click();await expectRegion(page,region);
  await expect(page.locator('#imageProcessStatus')).toContainText('968 × 786');
});

test('production investigation queries live image providers and saves real sources as evidence',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto(base+'/?investigation-live-qa='+Date.now(),{waitUntil:'domcontentloaded'});
  await page.locator('[data-nav="research"]').first().click();await expect(page.locator('#v9Workflow')).toHaveAttribute('data-ready','true');
  await expect(page.locator('a[href*="ai-foreign-trade"]')).toHaveCount(0);await expect(page.locator('[data-v9-demo]')).toHaveCount(0);
  await page.locator('#investigationQuery').fill('garden shed');
  const responsePromise=page.waitForResponse(r=>r.url().includes('/api/media-search?'));
  await page.locator('#investigationSearch').click();const response=await responsePromise;
  expect(response.ok()).toBe(true);const data=await response.json();expect(data.enabled).toBe(true);expect(data.items.length).toBeGreaterThan(0);
  await expect(page.locator('.v9-result-card')).not.toHaveCount(0);await expect(page.locator('#investigationStatus')).toContainText('真实结果');
  const source=await page.locator('.v9-result-card [data-action="evidence"]').first().locator('..').locator('a').first().getAttribute('href');
  expect(data.items.some(item=>item.link===source)).toBe(true);
  await page.locator('.v9-result-card [data-action="evidence"]').first().click();
  await page.locator('[data-v9-mode="evidence"]').click();await expect(page.locator('.v9-evidence-list article')).toHaveCount(1);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('soutu-pro-v9-evidence'))[0].url)).toBe(source);
  await page.locator('[data-v9-mode="results"]').click();const count=await page.locator('.v9-result-card').count();await page.locator('#v9SelectVisible').click();await expect(page.locator('[data-result-select]:checked')).toHaveCount(count);await page.locator('#v9SaveSelectedEvidence').click();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('soutu-pro-v9-evidence')).length)).toBe(count);
  const csvPromise=page.waitForEvent('download');await page.locator('#v9ExportCsv').click();const csv=await csvPromise;expect(csv.suggestedFilename()).toContain('selected');const csvText=await (await import('node:fs/promises')).readFile(await csv.path(),'utf8');expect(csvText).toContain('来源链接');expect(csvText).toContain(source);expect(csvText).toContain('garden shed');
  await expect(page.locator('#investigationHistory')).toBeVisible();await page.locator('#investigationHistorySummary').click();await expect(page.locator('#investigationHistoryList button')).toHaveText('garden shed');
  await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  await page.locator('#v9Workflow').screenshot({path:'test-results/production-investigation-live-mobile.png'});
});

test('production investigation captures a live product page and restores its saved project',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto(base+'/?investigation-product-qa='+Date.now(),{waitUntil:'domcontentloaded'});await page.locator('[data-nav="research"]').first().click();await expect(page.locator('#v9Workflow')).toHaveAttribute('data-ready','true');
  const fixture=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180"><rect width="240" height="180" fill="#ccddee"/></svg>');
  await page.locator('#investigationFile').setInputFiles({name:'production-investigation-source.svg',mimeType:'image/svg+xml',buffer:fixture});await expect(page.locator('#v9Source h2')).toHaveText('production-investigation-source.svg');
  await page.locator('#investigationQuery').fill('AirPods source investigation');await page.locator('#investigationUrls').fill('https://www.apple.com/airpods-pro/');
  const responsePromise=page.waitForResponse(r=>r.url().includes('/api/url-status?'));
  await page.locator('#investigationCollect').click();const response=await responsePromise;expect(response.ok()).toBe(true);const data=await response.json();expect(data.alive).toBe(true);expect(data.title).toContain('AirPods');expect(data.image).toMatch(/^https:\/\/www\.apple\.com\//);
  await expect(page.locator('.v9-result-card')).toHaveCount(1);await expect(page.locator('.v9-result-card')).toContainText(data.title);await expect(page.locator('.v9-result-card img')).toHaveCount(1);
  await page.locator('.v9-result-card [data-action="evidence"]').click();page.once('dialog',d=>d.accept('Production investigation QA'));await page.locator('#v9SaveCase').click();await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('soutu-pro-v9-cases')||'[]').length)).toBe(1);
  await page.locator('#investigationQuery').fill('changed query');await page.locator('[data-v9-mode="cases"]').click();await page.locator('[data-case-open]').click();await expect(page.locator('#investigationQuery')).toHaveValue('AirPods source investigation');await expect(page.locator('#v9Source h2')).toHaveText('production-investigation-source.svg');
  await page.locator('#researchHubView').screenshot({path:'test-results/production-investigation-product-desktop.png'});
});

test('production real local file upload reaches live visual candidates',async({page,request})=>{
 test.setTimeout(75000);
 const root=process.env.SOUTU_PRO_URL||'https://soutu-pro.vercel.app';
 const sample='https://m.media-amazon.com/images/I/61bK6PMOC3L._AC_SL1500_.jpg';
 const image=await request.get(root+'/api/image-proxy?url='+encodeURIComponent(sample),{timeout:20000});
 expect(image.ok()).toBeTruthy();
 const buffer=await image.body();expect(buffer.length).toBeGreaterThan(1000);
 await page.goto(root,{waitUntil:'domcontentloaded'});
 const token=page.waitForResponse(r=>r.url().includes('/api/temp-token?')&&r.request().method()==='POST');
 await page.locator('#fileInput').setInputFiles({name:'public-product-smoke.jpg',mimeType:'image/jpeg',buffer});
 await expect(page.locator('#imageAggregateBtn')).toBeEnabled({timeout:15000});
 try{
  const response=page.waitForResponse(r=>r.url().endsWith('/api/image-search')&&r.request().method()==='POST',{timeout:45000});
  await page.locator('#imageAggregateBtn').click();
  const r=await response;const json=await r.json();expect(r.status(),json.code||json.message||'visual response').toBe(200);expect(json.enabled).toBe(true);expect(json.items.length).toBeGreaterThan(0);
  await expect(page.locator('.image-result-card').first()).toBeVisible();
  await page.screenshot({path:'test-results/production-live-visual-v981.png',fullPage:true});
 }finally{
  const tokenResponse=await token.catch(()=>null);if(tokenResponse?.ok()){const signed=await tokenResponse.json();if(signed.deleteUrl)await request.delete(signed.deleteUrl).catch(()=>{})}
 }
});
