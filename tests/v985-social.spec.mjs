import {test,expect} from '@playwright/test';
import {coordinateFixture} from './crop-helpers.mjs';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const base='http://127.0.0.1:4173';
test('global social directory filters, navigates and distinguishes indexed results',async({page})=>{
 let paid=0;await page.route('**/api/image-search',r=>r.fulfill({json:{enabled:true}}));await page.route('**/api/media-search?**',r=>{paid++;return r.fulfill({json:{enabled:true,items:[],providers:[]}})});
 await page.goto(base);await page.locator('#platformKeywordMode').click();await page.locator('#allSocialPlatforms summary').click();
 const catalog=await page.evaluate(()=>window.SOUTU_BRIDGE.platformCatalog());
 expect(catalog.length).toBe(60);expect(new Set(catalog.map(p=>p.id)).size).toBe(60);
 await expect(page.locator('[data-directory-platform]')).toHaveCount(60);
 await page.locator('#platformDirectoryGroup').selectOption('灵感');
 await expect(page.locator('[data-directory-platform="behance"]')).toBeVisible();await expect(page.locator('[data-directory-platform="telegram"]')).toHaveCount(0);
 await page.locator('#platformDirectoryGroup').selectOption('all');await page.locator('#platformDirectoryFilter').fill('Telegram');await expect(page.locator('[data-directory-platform]')).toHaveCount(1);
 await page.locator('[data-directory-platform="telegram"]').click();await expect(page.locator('#universalPlatform')).toHaveValue('telegram');
 await page.locator('#keywordQuery').fill('garden shed & patio');await page.locator('#keywordSearchForm button').click();await expect(page.locator('#productResults')).toContainText('公开网页索引');
 const link=new URL(await page.locator('#productResults a[href]').first().getAttribute('href'));expect(link.hostname).toBe('www.google.com');expect(link.searchParams.get('q')).toContain('site:t.me');expect(link.searchParams.get('q')).toContain('garden shed & patio');expect(paid).toBe(0);
 await page.locator('#browseAllPlatforms').click();await page.locator('#platformDirectoryFilter').fill('');await page.screenshot({path:'test-results/v985-social-directory.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
});
test('Bluesky alias uses existing public API and retains correctly filtered results',async({page})=>{
 let provider;await page.route('**/api/image-search',r=>r.fulfill({json:{enabled:true}}));await page.route('**/api/media-search?**',r=>{provider=new URL(r.request().url()).searchParams.get('providers');return r.fulfill({json:{enabled:true,items:[{provider:'Bluesky',type:'post',title:'Garden shed example',link:'https://bsky.app/profile/example/post/1'}],providers:[{name:'Bluesky',enabled:true,configured:true,count:1}]}})});
 await page.goto(base);await page.locator('#keywordSearchTab').click();await page.locator('.keyword-options summary').click();await page.locator('#universalPlatform').selectOption('bluesky-search');await page.locator('#keywordQuery').fill('garden shed');await page.locator('#keywordSearchForm button').click();await expect(page.locator('.universal-result-card')).toContainText('Garden shed example');expect(provider).toBe('bluesky');
});
test('expanded source filter matches platform domains without substring spoofing',async({page})=>{
 const items=[{title:'TikTok real',link:'https://www.tiktok.com/@a/video/1'},{title:'Fake domain',link:'https://tiktok.com.example.com/a'},{title:'Telegram public',link:'https://t.me/example/1'}];
 await page.route('**/api/image-search',r=>r.fulfill({json:r.request().method()==='GET'?{enabled:true}:{enabled:true,items}}));
 await page.goto(base);const png=await coordinateFixture(page,80,60);await page.locator('#fileInput').setInputFiles({name:'test.png',mimeType:'image/png',buffer:png});await expect(page.locator('#imageAggregateBtn')).toBeEnabled();await page.evaluate(()=>{window.SOUTU_BRIDGE.publicImageUrl=async()=> 'https://example.com/test.png'});await page.locator('#imageAggregateBtn').click();await page.locator('#visualPlatformFilter').selectOption('tiktok');await expect(page.locator('.image-result-card')).toHaveCount(1);await expect(page.locator('.image-result-card')).toContainText('TikTok real');await page.locator('#visualPlatformFilter').selectOption('telegram');await expect(page.locator('.image-result-card')).toContainText('Telegram public');
});

test('blocked social API exposes official keyword fallback instead of fabricated posts',async({page})=>{
 await page.route('**/api/image-search',r=>r.fulfill({json:{enabled:true}}));
 await page.route('**/api/media-search?**',r=>r.fulfill({json:{enabled:true,items:[],providers:[{name:'Bluesky',enabled:false,configured:true,message:'HTTP 403',count:0}]}}));
 await page.goto(base);await page.locator('#keywordSearchTab').click();await page.locator('.keyword-options summary').click();await page.locator('#universalPlatform').selectOption('bluesky-search');await page.locator('#keywordQuery').fill('garden shed');await page.locator('#keywordSearchForm button').click();
 await expect(page.locator('#productResults')).toContainText('站内聚合服务暂不可用');
 await expect(page.getByRole('link',{name:'打开 Bluesky 搜索',exact:true})).toHaveAttribute('href',/https:\/\/bsky\.app\/search\?q=/);
 await expect(page.locator('.universal-result-card')).toHaveCount(0);
});
