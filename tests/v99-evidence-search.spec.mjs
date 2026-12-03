import {test,expect} from '@playwright/test';import {coordinateFixture} from './crop-helpers.mjs';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
test('exact mode and explicit dual provider search preserve evidence and separate caches',async({page})=>{
 const calls=[];await page.route('**/api/image-search',r=>{if(r.request().method()==='GET')return r.fulfill({json:{enabled:true,providers:['Scrape.do','SerpApi']}});const b=r.request().postDataJSON();calls.push(b);return r.fulfill({json:{enabled:true,apiProvider:b.provider==='both'?'Scrape.do + SerpApi':'Scrape.do',attempts:[{provider:'Scrape.do',status:'ok',count:1}],items:[{title:'Result',link:'https://example.com/a',matchType:b.matchType,providers:b.provider==='both'?['Scrape.do','SerpApi']:['Scrape.do']}]}})});
 await page.goto('http://127.0.0.1:4173');const png=await coordinateFixture(page,80,60);await page.locator('#fileInput').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:png});await page.evaluate(()=>{window.SOUTU_BRIDGE.publicImageUrl=async()=> 'https://example.com/test.png'});
 await expect(page.locator('#imageAggregateBtn')).toBeEnabled();await page.locator('#imageAggregateBtn').click();await expect(page.locator('.image-result-card')).toContainText('视觉候选');
 await page.locator('#visualMatchType').selectOption('exact');await page.locator('#visualProvider').selectOption('both');page.once('dialog',d=>d.accept());await page.locator('#imageAggregateBtn').click();await expect(page.locator('.image-result-card')).toContainText('精确候选');await expect(page.locator('.image-result-card')).toContainText('共同命中');expect(calls.length).toBe(2);expect(calls[1].matchType).toBe('exact');expect(calls[1].provider).toBe('both');
 await page.locator('#visualMatchType').selectOption('visual');await page.locator('#visualProvider').selectOption('auto');await page.locator('#imageAggregateBtn').click();await expect(page.locator('.image-result-card')).toContainText('视觉候选');expect(calls.length).toBe(2);
 await page.screenshot({path:'test-results/v99-evidence-search.png',fullPage:true});
});

test('pixel check compares full decoded images, not thumbnail or provider label',async({page})=>{
 await page.route('**/api/image-search',r=>r.fulfill({json:r.request().method()==='GET'?{enabled:true,providers:['Scrape.do']}:{enabled:true,items:[{title:'Full image',link:'https://example.com/match',image:'https://example.com/full.png'},{title:'Thumbnail only',link:'https://example.com/thumbnail',thumbnail:'https://example.com/full.png'}]}}));
 await page.goto('http://127.0.0.1:4173');const png=await coordinateFixture(page,80,60);
 await page.route('**/api/image-proxy?**',r=>r.fulfill({contentType:'image/png',body:png}));
 await page.locator('#fileInput').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:png});await page.evaluate(()=>{window.SOUTU_BRIDGE.publicImageUrl=async()=> 'https://example.com/test.png'});
 await expect(page.locator('#imageAggregateBtn')).toBeEnabled();await page.locator('#imageAggregateBtn').click();await expect(page.locator('.image-result-card')).toHaveCount(2);
 await page.locator('#visualPixelCheck').click();await expect(page.locator('[data-pixel-status="equal"]')).toHaveCount(1);await expect(page.locator('[data-pixel-status="unavailable"]')).toHaveCount(1);await expect(page.locator('.image-result-card').first()).toContainText('解码像素完全一致');
 await page.screenshot({path:'test-results/v99-pixel-evidence.png',fullPage:true});
});
