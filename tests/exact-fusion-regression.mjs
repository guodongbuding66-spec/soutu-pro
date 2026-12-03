import assert from 'node:assert/strict';import handler from '../api/image-search.js';
const old={...process.env},fetch0=globalThis.fetch;delete process.env.VERCEL_ENV;process.env.SCRAPEDO_TOKEN='mock';process.env.SERPAPI_KEY='mock';
let calls=[];
const response=()=>({setHeader(){},status(code){this.code=code;return this},json(data){this.data=data;return this}});
const run=async body=>{const r=response();await handler({method:'POST',body:{imageUrl:'https://8.8.8.8/a.png',...body}},r);return r};
try{
 globalThis.fetch=async url=>{const u=new URL(url);calls.push(u);const scrape=u.hostname==='api.scrape.do';const rows=[{link:'https://www.pinterest.com/pin/1',title:'Pin',...(scrape?{image_size:{width:800,height:600}}:{actual_image_width:1600,actual_image_height:1200})},{link:scrape?'https://www.pinterest.com/pin/2':'https://example.com/other'}];return {ok:true,status:200,json:async()=>scrape?{exact_results:rows}:{exact_matches:rows}}};
 let r=await run({provider:'both',matchType:'exact',platform:'pinterest'});assert.equal(r.code,200);assert.equal(r.data.scopeMethod,'exact-post-filter');assert.equal(r.data.items.length,2);assert.equal(r.data.items[0].width,1600);assert.equal(r.data.items[0].providerEvidence.length,2);assert.equal(r.data.items[0].providerEvidence[0].reportedWidth,800);assert.equal(r.data.items[0].providerEvidence[1].reportedWidth,1600);assert.deepEqual(r.data.items[0].providers,['Scrape.do','SerpApi']);assert.equal(r.data.items[0].matchType,'exact');assert.equal(calls.length,2);assert(calls.every(x=>!x.searchParams.has('q')));assert.deepEqual(calls.map(x=>x.searchParams.get('type')).sort(),['exact','exact_matches']);
 globalThis.fetch=async url=>String(url).includes('api.scrape.do')?{ok:false,status:502}:{ok:true,status:200,json:async()=>({visual_matches:[{link:'https://example.com/match'}]})};
 r=await run({provider:'both'});assert.equal(r.code,200);assert.equal(r.data.partial,true);assert.equal(r.data.items.length,1);assert.equal(r.data.attempts[0].status,'provider-error');assert.equal(r.data.attempts[1].status,'ok');
 r=await run({matchType:'bad'});assert.equal(r.code,400);
 console.log('Exact and dual provider evidence regression passed');
}finally{globalThis.fetch=fetch0;for(const k of ['VERCEL_ENV','SCRAPEDO_TOKEN','SERPAPI_KEY']){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k]}}
