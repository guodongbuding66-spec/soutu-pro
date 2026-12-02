import {test,expect} from '@playwright/test';
import fs from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {coordinateFixture} from './crop-helpers.mjs';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const base='http://127.0.0.1:4173';
test('full project preserves original and processed image bytes across export/import',async({page})=>{
 await page.goto(base);
 const png=await coordinateFixture(page,320,180);
 await page.locator('#fileInput').setInputFiles({name:'original.png',mimeType:'image/png',buffer:png});
 await expect(page.locator('#dims')).toHaveText('320 × 180');
 await page.locator('#rotateBtn').click();await expect(page.locator('#dims')).toHaveText('180 × 320');
 await page.evaluate(()=>{document.querySelector('#analysisDetails').open=true;document.querySelector('#researchPanel').classList.remove('hidden')});
 await page.locator('#saveProjectOriginal').check();
 page.once('dialog',d=>d.accept('Full original'));await page.locator('#saveProjectBtn').click();
 await page.locator('[data-nav="projects"]').first().click();await expect(page.locator('[data-full-project]')).toHaveCount(1);
 const pending=page.waitForEvent('download');await page.locator('[data-full-project]').click();const dl=await pending;const path=await dl.path();const raw=JSON.parse(await fs.readFile(path,'utf8'));
 expect(Buffer.from(raw.asset.original.split(',')[1],'base64').equals(png)).toBe(true);
 expect(raw.asset.processed).toMatch(/^data:image\//);
 page.once('dialog',d=>d.accept());await page.locator('#clearProjects').click();await expect(page.locator('.project-card')).toHaveCount(0);
 page.once('dialog',d=>d.accept());await page.locator('#projectBackupFile').setInputFiles({name:'full.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(raw))});
 await expect(page.locator('[data-full-project]')).toHaveCount(1);
 await page.locator('[data-open-project]').click();await expect(page.locator('#dims')).toHaveText('180 × 320');
 await page.locator('[data-use="original"]').click();await expect(page.locator('#dims')).toHaveText('320 × 180');
 await page.screenshot({path:'test-results/v981-full-project.png',fullPage:true});
});
test('archive evidence remains distinct from first indexing date',async({page})=>{
 await page.route('**/api/image-search',r=>r.fulfill({json:r.request().method()==='GET'?{enabled:true}:{enabled:true,items:[{title:'Source',link:'https://example.com/source'}]}}));
 await page.route('**/api/archive-date?**',r=>r.fulfill({json:{capture:{date:'2015-01-02T00:00:00Z',timestamp:'20150102000000'}}}));
 await page.goto(base);const png=await coordinateFixture(page,80,60);
 await page.locator('#fileInput').setInputFiles({name:'test.png',mimeType:'image/png',buffer:png});
 await expect(page.locator('#imageAggregateBtn')).toBeEnabled();
 await page.evaluate(()=>{window.SOUTU_BRIDGE.publicImageUrl=async()=> 'https://example.com/test.png'});
 await page.locator('#imageAggregateBtn').click();await page.locator('[data-archive-check]').click();
 await expect(page.locator('.archive-result')).toContainText('2015-01-02');await expect(page.locator('.archive-result')).toContainText('不是首次收录日期');
});
test('scene mode decodes a real locally generated video into batch frames',async({page})=>{
 test.setTimeout(60000);await page.goto(base);
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'soutu-video-')),file=path.join(dir,'scene.webm');
 try{execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','color=c=black:s=160x90:r=12:d=1','-f','lavfi','-i','color=c=white:s=160x90:r=12:d=1','-f','lavfi','-i','color=c=red:s=160x90:r=12:d=1','-filter_complex','[0:v][1:v][2:v]concat=n=3:v=1:a=0[out]','-map','[out]','-c:v','libvpx','-pix_fmt','yuv420p',file]);
 const encoded=(await fs.readFile(file)).toString('base64');
 await page.locator('[data-nav="batch"]').first().click();await page.locator('.batch-video-tools summary').click();
 await page.locator('#videoFrameMode').selectOption('scene');await page.locator('#videoFrameCount').selectOption('3');
 await page.locator('#videoFrameFile').setInputFiles({name:'scene.webm',mimeType:'video/webm',buffer:Buffer.from(encoded,'base64')});
 await expect(page.locator('#videoFrameStatus')).toContainText('场景候选帧',{timeout:45000});expect(await page.locator('.batch-row').count()).toBeGreaterThanOrEqual(2);
 }finally{await fs.rm(dir,{recursive:true,force:true})}
});

test('local semantic reranking uses computed feature cosine rather than provider rank',async({page})=>{
 await page.route('**/api/image-search',r=>r.fulfill({json:r.request().method()==='GET'?{enabled:true}:{enabled:true,items:[{title:'Unrelated',link:'https://example.com/a',image:'https://example.com/a.png'},{title:'Similar',link:'https://example.com/b',image:'https://example.com/b.png'}]}}));
 await page.goto(base);const png=await coordinateFixture(page,80,60);
 await page.locator('#fileInput').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:png});await expect(page.locator('#imageAggregateBtn')).toBeEnabled();
 await page.evaluate(()=>{window.SOUTU_BRIDGE.publicImageUrl=async()=> 'https://example.com/test.png';window.SOUTU_V9_EMBEDDING=async url=>url.endsWith('/a.png')?[0,1]:[1,0]});
 await page.locator('#imageAggregateBtn').click();await page.locator('#visualAiRank').click();
 await expect(page.locator('#visualSort')).toHaveValue('semantic');await expect(page.locator('.image-result-card').first()).toContainText('Similar');await expect(page.locator('.image-result-card').first()).toContainText('AI 特征 1.000');
});

test('long lists window DOM rows and preserve selection outside the viewport',async({page})=>{
 const items=Array.from({length:60},(_,i)=>({title:'Candidate '+(i+1),link:'https://example.com/candidate/'+(i+1),source:'example.com'}));
 await page.route('**/api/image-search',r=>r.fulfill({json:r.request().method()==='GET'?{enabled:true}:{enabled:true,items}}));
 await page.goto(base);const png=await coordinateFixture(page,80,60);await page.locator('#fileInput').setInputFiles({name:'test.png',mimeType:'image/png',buffer:png});
 await expect(page.locator('#imageAggregateBtn')).toBeEnabled();await page.evaluate(()=>{window.SOUTU_BRIDGE.publicImageUrl=async()=> 'https://example.com/test.png'});
 await page.locator('#imageAggregateBtn').click();await page.locator('[data-visual-layout="list"]').click();
 const grid=page.locator('#visualGrid');await expect(grid).toHaveAttribute('data-virtualized','true');
 expect(await grid.locator('.image-result-card').count()).toBeLessThan(20);
 await grid.locator('[data-visual-key]').first().check();await grid.evaluate(el=>el.scrollTop=el.scrollHeight);
 await expect(grid.locator('.image-result-card').last()).toContainText('Candidate 60');
 await grid.locator('[data-visual-key]').last().check();await expect(page.locator('#visualSummary')).toContainText('已选 2 条');
 await page.locator('#visualFilter').fill('Candidate 60');await expect(grid.locator('.image-result-card')).toHaveCount(1);
 await expect(page.locator('#visualSummary')).toContainText('筛选外 1 条');
 await expect(grid.locator('[data-visual-key]')).toBeChecked();
 await page.locator('#visualFilter').clear();await expect(grid).toHaveAttribute('data-virtualized','true');
 await expect(grid.locator('[data-visual-key]').first()).toBeChecked();
});
