import assert from 'node:assert/strict';
import fs from 'node:fs';
import {platformDomains,platformScope,matchesPlatform,platformQuery,resolvePlatformScope} from '../lib/visual-platforms.js';
import handler from '../api/image-search.js';
const source=fs.readFileSync('app.js','utf8'),existing=JSON.parse(source.match(/const platformDomains=(\{[^\n]+\});/)[1]),extras=JSON.parse(source.match(/const extraPlatformSpecs=(\[[^\n]+\]);/)[1]);
for(const [id,,,domains] of extras)existing[id]=domains;
assert.deepEqual(platformDomains,existing);assert.equal(Object.keys(platformDomains).length,60);
assert.equal(platformScope('__proto__'),null);assert.equal(matchesPlatform('https://pinterest.com.evil.test/a',platformScope('pinterest')),false);
assert.equal(matchesPlatform('https://www.pinterest.com/pin/1',platformScope('pinterest')),true);assert(platformQuery(platformScope('pinterest')).includes('site:pinterest.com'));
const oldFetch=globalThis.fetch,oldEnv={...process.env};let calls=[];
const response=()=>({setHeader(){},status(n){this.code=n;return this},json(d){this.data=d;return this}});
try{
 delete process.env.VERCEL_ENV;process.env.SERPAPI_KEY='test';process.env.SCRAPEDO_TOKEN='test';
 globalThis.fetch=async url=>{const u=new URL(url);calls.push(u);const rows=[{link:'https://pinterest.com.evil.test/a'},{link:'https://www.pinterest.com/pin/1',title:'Match'},{link:'https://example.com/a'}];return {ok:true,status:200,json:async()=>u.hostname==='serpapi.com'?{visual_matches:rows}:{visual_results:rows}}};
 for(const provider of ['scrapedo','serpapi']){const r=response();await handler({method:'POST',body:{imageUrl:'https://8.8.8.8/a.jpg',provider,platform:'pinterest'}},r);assert.equal(r.code,200);assert.equal(r.data.total,1);assert.equal(r.data.platform,'pinterest');assert.equal(r.data.items[0].title,'Match');assert(calls.at(-1).searchParams.get('q').includes('site:pinterest.com'))}
 const r=response();await handler({method:'POST',body:{imageUrl:'https://8.8.8.8/a.jpg',platform:'bad.com'}},r);assert.equal(r.code,400);assert.equal(calls.length,2);
 const multi=response();await handler({method:'POST',body:{imageUrl:'https://8.8.8.8/a.jpg',platforms:['pinterest','tiktok','pinterest']}},multi);assert.equal(multi.code,200);assert.deepEqual(multi.data.platforms,['pinterest','tiktok']);assert.equal(multi.data.total,1);assert(calls.at(-1).searchParams.get('q').includes('site:tiktok.com'));assert.equal(calls.length,3);assert.throws(()=>resolvePlatformScope({platforms:['pinterest','bad.com']}));assert.throws(()=>resolvePlatformScope({platforms:[]}));assert.throws(()=>resolvePlatformScope({platform:'pinterest',platforms:['tiktok']}));
 console.log('60-platform scoped visual request and strict domain regression passed');
}finally{globalThis.fetch=oldFetch;for(const k of ['VERCEL_ENV','SERPAPI_KEY','SCRAPEDO_TOKEN']){if(oldEnv[k]===undefined)delete process.env[k];else process.env[k]=oldEnv[k]}}
