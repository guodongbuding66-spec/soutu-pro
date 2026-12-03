import {test,expect} from '@playwright/test';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const base='http://127.0.0.1:4173';
const bounds=async page=>page.evaluate(()=>{
 const box=s=>{const r=document.querySelector(s).getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height}};
 return {left:box('#toolCard'),right:box('.workspace-content'),main:box('#searchView'),footer:box('body>footer'),inner:box('.footer-inner'),header:box('.topbar .wrap'),viewport:innerHeight,documentHeight:document.documentElement.scrollHeight,overflow:document.documentElement.scrollWidth-innerWidth}
});
test('desktop panels align at top and bottom; footer follows screen height and common gutters',async({page})=>{
 await page.route('**/api/image-search',r=>r.fulfill({json:{enabled:true,providers:['Scrape.do','SerpApi']}}));
 for(const [width,height] of [[1024,768],[1280,800],[1440,900],[1728,882],[1920,1080],[2560,1440]]){
  await page.setViewportSize({width,height});await page.goto(base);
  await expect(page.locator('#toolCard')).toBeVisible();
  const b=await bounds(page);
  expect(Math.abs(b.left.y-b.right.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(b.left.bottom-b.right.bottom)).toBeLessThanOrEqual(1);
  expect(b.left.right).toBeLessThan(b.right.x);
  expect(Math.abs(b.inner.x-b.main.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(b.inner.right-b.main.right)).toBeLessThanOrEqual(1);
  expect(Math.abs(b.header.x-b.main.x)).toBeLessThanOrEqual(1);
  expect(b.footer.y).toBeGreaterThanOrEqual(b.right.bottom);
  expect(Math.abs(b.footer.bottom-Math.max(b.viewport,b.documentHeight))).toBeLessThanOrEqual(2);
  expect(b.overflow).toBeLessThanOrEqual(1);
  if(width===1728||width===1920)await page.screenshot({path:'test-results/v983-desktop-'+width+'.png',fullPage:true});
 }
});
test('footer stays in flow on small screens and all navigation pages',async({page})=>{
 await page.route('**/api/image-search',r=>r.fulfill({json:{enabled:true}}));
 for(const [width,height] of [[768,1024],[390,844],[360,640]]){
  await page.setViewportSize({width,height});await page.goto(base);
  const b=await bounds(page);
  expect(b.overflow).toBeLessThanOrEqual(1);
  expect(b.footer.y).toBeGreaterThanOrEqual(b.right.bottom);
  expect(Math.abs(b.footer.bottom-Math.max(b.viewport,b.documentHeight))).toBeLessThanOrEqual(2);
  if(width<761)expect(b.right.y).toBeGreaterThanOrEqual(b.left.bottom);
  if(width===390)await page.screenshot({path:'test-results/v983-mobile.png',fullPage:true});
 }
 await page.setViewportSize({width:1440,height:1000});
 for(const id of ['batch','projects','research','history','tips']){
  await page.locator('[data-nav="'+id+'"]').first().click();
  const v=await page.evaluate(()=>({main:document.querySelector('main.view-shell:not(.hidden)').getBoundingClientRect().bottom,footer:document.querySelector('body>footer').getBoundingClientRect().top+scrollY,bottom:document.querySelector('body>footer').getBoundingClientRect().bottom+scrollY,view:innerHeight,doc:document.documentElement.scrollHeight,scroll:scrollY}));
  expect(v.footer).toBeGreaterThanOrEqual(v.main+v.scroll-1);expect(Math.abs(v.bottom-Math.max(v.view,v.doc))).toBeLessThanOrEqual(2);
 }
});

test('navigation animations never move the content over the normal-flow footer',async({page})=>{
 await page.emulateMedia({reducedMotion:'no-preference'});
 await page.setViewportSize({width:1440,height:1000});
 await page.route('**/api/image-search',r=>r.fulfill({json:{enabled:true}}));
 await page.goto(base);
 for(const id of ['batch','projects','history','research','tips','search']){
  await page.locator('[data-nav="'+id+'"]').first().click();
  const frames=await page.evaluate(async()=>{const results=[];for(let i=0;i<12;i++){await new Promise(requestAnimationFrame);const main=document.querySelector('main.view-shell:not(.hidden)'),footer=document.querySelector('body>footer');results.push({gap:footer.getBoundingClientRect().top-main.getBoundingClientRect().bottom,transform:getComputedStyle(main).transform})}return results});
  for(const frame of frames){expect(frame.gap).toBeGreaterThanOrEqual(-1);expect(frame.transform).toBe('none')}
 }
});
