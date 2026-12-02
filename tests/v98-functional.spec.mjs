import {test,expect} from '@playwright/test';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const base='http://127.0.0.1:4173';
const image=()=>({name:'sample.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="#444"/></svg>')});
test('V9.8 image edits preserve undo and redo',async({page})=>{
 await page.goto(base);await page.locator('#fileInput').setInputFiles(image());
 await expect(page.locator('#dims')).toHaveText('80 × 60');
 await page.locator('#rotateBtn').click();await expect(page.locator('#dims')).toHaveText('60 × 80');
 await page.locator('#imageUndo').click();await expect(page.locator('#dims')).toHaveText('80 × 60');
 await page.locator('#imageRedo').click();await expect(page.locator('#dims')).toHaveText('60 × 80');
 await page.locator('#imageBeforeAfter').click();await expect(page.locator('#imageCompareModal')).toBeVisible();
 await page.screenshot({path:'test-results/v98-edit-compare.png'});
});
test('V9.8 batch IndexedDB opt-in restores task and original file',async({page})=>{
 await page.goto(base);await page.locator('[data-nav="batch"]').first().click();
 await page.locator('#batchPersistence').check();
 await page.locator('#batchInput').setInputFiles(image());
 await expect(page.locator('.batch-row')).toHaveCount(1);
 await page.locator('#runBatch').click();await expect(page.locator('#batchStorageStatus')).toContainText('已保存');
 await expect.poll(()=>page.evaluate(async()=>{const req=indexedDB.open('soutu-pro-local-workbench',1);const db=await new Promise((r,j)=>{req.onsuccess=()=>r(req.result);req.onerror=j});return new Promise(r=>{const get=db.transaction('snapshots').objectStore('snapshots').get('batch');get.onsuccess=()=>r(get.result?.items?.[0]?.status||'')})})).toBe('done');
 await page.reload();await page.locator('[data-nav="batch"]').first().click();
 await expect(page.locator('.batch-row')).toHaveCount(1);await expect(page.locator('.batch-links')).toHaveCount(1);
 await page.screenshot({path:'test-results/v98-batch-restore.png'});
});
test('V9.8 cross-search merges shared real-source candidates without inventing similarity',async({page})=>{
 await page.route('**/api/image-search',r=>r.fulfill({json:r.request().method()==='GET'?{enabled:true}:{enabled:true,items:[{title:'Shared source',link:'https://example.com/shared',source:'Example'}]}}));
 await page.goto(base);await page.locator('.cross-search-panel summary').click();
 await page.locator('#crossUrls').fill('https://example.com/a.jpg\nhttps://example.com/b.jpg');
 page.once('dialog',d=>d.accept());await page.locator('#crossSearch').click();await expect(page.locator('#crossStatus')).toContainText('成功 2 张');
 await expect(page.locator('.cross-row')).toHaveCount(1);await expect(page.locator('.cross-row')).toContainText('2 / 2 张命中');
});

test('V9.8 worker finds identical candidates without deleting queue items',async({page})=>{
 await page.goto(base);await page.locator('[data-nav="batch"]').first().click();
 await page.locator('#batchInput').setInputFiles([image(),{...image(),name:'copy.svg'}]);
 await expect(page.locator('.batch-row')).toHaveCount(2);await page.locator('#batchSimilarity').click();
 await expect(page.locator('#batchSimilarityStatus')).toContainText('1 对相似候选');
 await expect(page.locator('#batchSimilarResults')).toContainText('pHash 0/64');
 await expect(page.locator('.batch-row')).toHaveCount(2);
});
test('V9.8 project backup restores valid metadata and rejects invalid files',async({page})=>{
 await page.goto(base);await page.locator('[data-nav="projects"]').first().click();
 const valid={kind:'soutu-projects',version:1,projects:[{name:'Restored project',preset:'product',queries:['shed'],engines:['google']}]};
 page.once('dialog',d=>d.accept());await page.locator('#projectBackupFile').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(valid))});
 await expect(page.locator('.project-card')).toHaveCount(1);await expect(page.locator('.project-card')).toContainText('Restored project');
 await page.locator('#projectBackupFile').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{}')});
 await expect(page.locator('.toast-stack')).toContainText('备份导入失败');await expect(page.locator('.project-card')).toHaveCount(1);
});
