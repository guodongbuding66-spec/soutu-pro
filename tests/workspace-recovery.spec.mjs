import {test,expect} from '@playwright/test';
test.use({serviceWorkers:'block'});
const base='http://127.0.0.1:4173';
test('search controls stay available at narrow widths',async({page})=>{
 await page.route('**/api/image-search',r=>r.fulfill({json:{enabled:false}}));
 await page.setViewportSize({width:390,height:844});await page.goto(base);
 await expect(page.locator('#customBtn')).toBeVisible();
 await expect(page.locator('#engineHealthBtn')).toBeVisible();
 await expect(page.locator('#imageServiceRetry')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
 await page.locator('#customBtn').click();await expect(page.locator('#customModal')).toBeVisible();
});
test('visual provider check can recover from a failed request',async({page})=>{
 let n=0;await page.route('**/api/image-search',r=>r.fulfill({status:++n===1?503:200,json:{enabled:n>1}}));
 await page.goto(base);await expect(page.locator('#imageAggregateBtn')).toContainText('服务检测失败');
 await page.locator('#imageServiceRetry').click();await expect(page.locator('#imageAggregateBtn')).toContainText('检索图片');
 await expect(page.locator('#imageServiceRetry')).toBeHidden();
});

test('visual matches can filter, select across filters and export only selected candidates',async({page})=>{
 await page.route('**/api/image-search',r=>r.fulfill({json:r.request().method()==='GET'?{enabled:true}:{enabled:true,items:[{title:'Garden shed',link:'https://a.example/shed',source:'A'},{title:'Carport',link:'https://b.example/carport',source:'B'},{title:'Duplicate',link:'https://a.example/shed'},{title:'Invalid',link:'javascript:alert(1)'}]}}));
 await page.goto('http://127.0.0.1:4173');
 const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="#333"/></svg>');
 await page.locator('#fileInput').setInputFiles({name:'visual.svg',mimeType:'image/svg+xml',buffer:svg});
 await expect(page.locator('#imageAggregateBtn')).toBeEnabled();
 await page.evaluate(()=>{window.SOUTU_BRIDGE.publicImageUrl=async()=> 'https://example.com/fixture.png'});
 await page.locator('#imageAggregateBtn').click();
 await expect(page.locator('.image-result-card')).toHaveCount(2);
 await page.locator('#visualFilter').fill('shed');await expect(page.locator('.image-result-card')).toHaveCount(1);
 await page.locator('#visualSelectAll').click();
 await page.locator('#visualFilter').fill('carport');await expect(page.locator('#visualSummary')).toContainText('筛选外 1 条');
 const download=page.waitForEvent('download');await page.locator('#visualExport').click();
 const file=await download;const data=JSON.parse(await (await import('node:fs/promises')).readFile(await file.path(),'utf8'));
 expect(data.results.map(x=>x.title)).toEqual(['Garden shed']);
 await page.locator('#visualClearSelection').click();await expect(page.locator('#visualSummary')).toContainText('已选 0 条');
});
