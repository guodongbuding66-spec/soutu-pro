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
