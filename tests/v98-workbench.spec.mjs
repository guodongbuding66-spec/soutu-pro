import {test,expect} from '@playwright/test';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const base='http://127.0.0.1:4173';
test('V9.8 compact workbench has search action above results and no horizontal overflow',async({page})=>{
 await page.route('**/api/image-search',r=>r.fulfill({json:{enabled:true}}));
 await page.setViewportSize({width:1440,height:900});await page.goto(base);
 await expect(page.locator('.workbench-rail-heading')).toBeVisible();
 const box=await page.locator('#toolCard').boundingBox(),right=await page.locator('.workspace-content').boundingBox();
 expect(box.x+box.width).toBeLessThanOrEqual(right.x);
 const search=await page.locator('#imageAggregateBtn').boundingBox(),result=await page.locator('#imageResultsTitle').boundingBox();
 expect(search.y+search.height).toBeLessThan(result.y);expect(search.y).toBeLessThan(640);
 await page.screenshot({path:'test-results/v9.8-workbench-desktop.png',fullPage:true});
 for(const width of [1280,1024,768,390,360]){
  await page.setViewportSize({width,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  await expect(page.locator('#imageAggregateBtn')).toBeVisible();
 }
 await page.screenshot({path:'test-results/v9.8-workbench-mobile.png',fullPage:true});
});
test('V9.8 visual results sort, switch list and compare selected candidates',async({page})=>{
 await page.route('**/api/image-search',r=>r.fulfill({json:r.request().method()==='GET'?{enabled:true}:{enabled:true,apiProvider:'Scrape.do',items:[{title:'Small shed',link:'https://a.example/shed',width:300,height:200},{title:'Large shed',link:'https://b.example/shed',width:1600,height:1200}]}}));
 await page.setViewportSize({width:1440,height:900});await page.goto(base);
 const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="#333"/></svg>');
 await page.locator('#fileInput').setInputFiles({name:'visual.svg',mimeType:'image/svg+xml',buffer:svg});
 await expect(page.locator('#imageAggregateBtn')).toBeEnabled();
 await page.evaluate(()=>{window.SOUTU_BRIDGE.publicImageUrl=async()=> 'https://example.com/fixture.png'});
 await page.locator('#imageAggregateBtn').click();
 await expect(page.locator('.image-result-card')).toHaveCount(2);
 await page.locator('#visualSort').selectOption('resolution');
 await expect(page.locator('.image-result-card').first()).toContainText('Large shed');
 await page.locator('[data-visual-layout="list"]').click();await expect(page.locator('#visualGrid')).toHaveAttribute('data-layout','list');
 await page.locator('[data-visual-key]').first().check();
 await page.locator('[data-visual-layout="compare"]').click();
 await expect(page.locator('.visual-reference')).toBeVisible();
 await expect(page.locator('.image-result-card')).toHaveCount(2);
 await page.screenshot({path:'test-results/v9.8-compare.png',fullPage:true});
});
