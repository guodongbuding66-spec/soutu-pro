import {test,expect} from '@playwright/test';
import {coordinateFixture} from './crop-helpers.mjs';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const base='http://127.0.0.1:4173';
test('five featured platforms use explicit keyword destinations without image upload or unrelated API',async({page})=>{
 let calls=0;await page.route('**/api/image-search',r=>r.fulfill({json:{enabled:true,providers:['Scrape.do','SerpApi']}}));await page.route('**/api/product-search?**',r=>{calls++;return r.fulfill({json:{enabled:false}})});await page.route('**/api/media-search?**',r=>{calls++;return r.fulfill({json:{enabled:true,items:[],providers:[]}})});
 await page.setViewportSize({width:1440,height:900});await page.goto(base);
 await expect(page.locator('[data-featured-platform]')).toHaveCount(5);await page.locator('#platformKeywordMode').click();await page.locator('[data-featured-platform="xiaohongshu"]').click();
 await expect(page.locator('#keywordSearchPane')).toBeVisible();await expect(page.locator('#universalPlatform')).toHaveValue('xiaohongshu');
 await page.locator('#keywordQuery').fill('garden shed & patio');
 for(const [id,host] of [['xiaohongshu','www.xiaohongshu.com'],['douyin','www.douyin.com'],['pinterest','www.pinterest.com'],['pexels','www.pexels.com'],['pixabay','pixabay.com']]){
   const link=page.locator('[data-platform-link="'+id+'"]:not([data-video])');const url=new URL(await link.getAttribute('href'));expect(url.hostname).toBe(host);expect(decodeURIComponent(url.href)).toContain('garden shed & patio');
 }
 await expect(page.locator('[data-platform-link="pexels"][data-video]')).toHaveAttribute('href',/search\/videos/);
 await expect(page.locator('[data-platform-link="pixabay"][data-video]')).toHaveAttribute('href',/videos\/search/);
 await page.locator('#keywordSearchForm button').click();await expect(page.locator('#productResults')).toContainText('官方关键词搜索');expect(calls).toBe(0);
 await page.screenshot({path:'test-results/v984-platforms.png',fullPage:true});
});
test('visual platform filter matches real source domain and rejects lookalikes',async({page})=>{
 const items=[{title:'Pin',link:'https://www.pinterest.com/pin/1'},{title:'Fake',link:'https://pinterest.com.example.com/a'},{title:'Stock',link:'https://www.pexels.com/photo/1'}];
 await page.route('**/api/image-search',r=>r.fulfill({json:r.request().method()==='GET'?{enabled:true}:{enabled:true,items}}));
 await page.goto(base);const png=await coordinateFixture(page,80,60);await page.locator('#fileInput').setInputFiles({name:'test.png',mimeType:'image/png',buffer:png});await expect(page.locator('#imageAggregateBtn')).toBeEnabled();await page.evaluate(()=>{window.SOUTU_BRIDGE.publicImageUrl=async()=> 'https://example.com/test.png'});await page.locator('#imageAggregateBtn').click();
 await page.locator('#visualPlatformFilter').selectOption('pinterest');await expect(page.locator('.image-result-card')).toHaveCount(1);await expect(page.locator('.image-result-card')).toContainText('Pin');
 await page.locator('#visualPlatformFilter').selectOption('pexels');await expect(page.locator('.image-result-card')).toContainText('Stock');
 await page.locator('#visualPlatformFilter').selectOption('all');await expect(page.locator('.image-result-card')).toHaveCount(3);
});
