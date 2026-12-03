import {test,expect} from '@playwright/test';
import {coordinateFixture} from './crop-helpers.mjs';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const base='http://127.0.0.1:4173';
test('image-first platform selection sends image and domain scope and isolates cache',async({page})=>{
 const calls=[];await page.route('**/api/image-search',r=>{if(r.request().method()==='GET')return r.fulfill({json:{enabled:true,providers:['Scrape.do','SerpApi']}});const body=r.request().postDataJSON();calls.push(body);return r.fulfill({json:{enabled:true,apiProvider:'Scrape.do',items:[{title:'Pin match',link:'https://www.pinterest.com/pin/1'},{title:'TikTok match',link:'https://www.tiktok.com/@a/video/1'},{title:'Other',link:'https://example.com/1'}]}})});
 await page.goto(base);await page.locator('[data-featured-platform="pinterest"]').click();await expect(page.locator('#platformVisualTarget')).toHaveValue('pinterest');await expect(page.locator('#keywordSearchPane')).toBeHidden();await expect(page.locator('#platformVisualRun')).toBeDisabled();
 const png=await coordinateFixture(page,80,60);await page.locator('#fileInput').setInputFiles({name:'test.png',mimeType:'image/png',buffer:png});await page.evaluate(()=>{window.SOUTU_BRIDGE.publicImageUrl=async()=> 'https://example.com/test.png'});await expect(page.locator('#platformVisualRun')).toBeEnabled();
 await page.locator('#platformVisualRun').click();await expect(page.locator('.image-result-card')).toHaveCount(1);await expect(page.locator('.image-result-card')).toContainText('Pin match');expect(calls[0].imageUrl).toBe('https://example.com/test.png');expect(calls[0].platform).toBe('pinterest');
 await page.locator('#platformVisualRun').click();expect(calls.length).toBe(1);
 await page.locator('#platformVisualTarget').selectOption('tiktok');await page.locator('#platformVisualRun').click();await expect(page.locator('.image-result-card')).toContainText('TikTok match');expect(calls.length).toBe(2);
 await page.locator('#imageAggregateBtn').click();await expect(page.locator('.image-result-card')).toHaveCount(3);expect(calls[2].platform).toBe('all');
 await page.screenshot({path:'test-results/v985-platform-visual.png',fullPage:true});
});

test('combined platform query uses one call and caches previously searched scopes',async({page})=>{
 const calls=[];await page.route('**/api/image-search',r=>{if(r.request().method()==='GET')return r.fulfill({json:{enabled:true,providers:['Scrape.do']}});calls.push(r.request().postDataJSON());return r.fulfill({json:{enabled:true,apiProvider:'Scrape.do',items:[{title:'Pin',link:'https://www.pinterest.com/pin/1'},{title:'TikTok',link:'https://www.tiktok.com/@a/video/1'},{title:'Other',link:'https://example.com/1'}]}})});
 await page.goto(base);const png=await coordinateFixture(page,80,60);await page.locator('#fileInput').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:png});await page.evaluate(()=>{window.SOUTU_BRIDGE.publicImageUrl=async()=> 'https://example.com/test.png'});
 await page.locator('[data-featured-platform="pinterest"]').click();await page.locator('#platformMultiToggle').click();await page.locator('#platformVisualTarget').selectOption('tiktok');await expect(page.locator('.platform-scope-chip')).toHaveCount(2);await page.locator('#platformVisualRun').click();
 await expect(page.locator('.image-result-card')).toHaveCount(2);expect(calls.length).toBe(1);expect(calls[0].platforms).toEqual(['pinterest','tiktok']);
 await page.locator('.visual-platform-counts button').filter({hasText:'TikTok'}).click();await expect(page.locator('.image-result-card')).toHaveCount(1);await expect(page.locator('.image-result-card')).toContainText('TikTok');
 await page.locator('#imageAggregateBtn').click();await expect(page.locator('.image-result-card')).toHaveCount(3);expect(calls.length).toBe(2);
 await page.locator('#platformVisualRun').click();await expect(page.locator('.image-result-card')).toHaveCount(2);expect(calls.length).toBe(2);
 await page.screenshot({path:'test-results/v985-multi-platform.png',fullPage:true});
});
