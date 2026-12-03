import assert from 'node:assert/strict';
import handler from '../api/media-search.js';
const oldFetch=globalThis.fetch,oldKey=process.env.PIXABAY_API_KEY;
let calls=[];
const response=()=>({headers:{},setHeader(k,v){this.headers[k]=v},status(n){this.code=n;return this},json(d){this.data=d;return this}});
try{
 process.env.PIXABAY_API_KEY='test-secret';
 globalThis.fetch=async url=>{const u=new URL(url);calls.push(u);const video=u.pathname.includes('/videos/');return{ok:true,json:async()=>({hits:[{tags:'garden flowers',pageURL:'https://pixabay.com/'+(video?'videos':'photos')+'/test/',webformatURL:'https://cdn.pixabay.com/photo/test.jpg',imageWidth:2000,imageHeight:1000,user:'Author',duration:10,videos:{tiny:{thumbnail:'https://cdn.pixabay.com/video/test.jpg'},medium:{width:1920,height:1080}}}]})}};
 const run=async type=>{const res=response();await handler({method:'GET',query:{q:'garden flowers',providers:'pixabay',type,mode:'stock'}},res);return res};
 let r=await run('image');assert.equal(calls.length,1);assert.equal(r.data.items[0].type,'image');assert.equal(r.data.items[0].meta.license,'Pixabay Content License');assert.equal(r.headers['Cache-Control'],'s-maxage=86400');
 await run('image');assert.equal(calls.length,1);
 r=await run('video');assert.equal(calls.length,2);assert.equal(r.data.items[0].type,'video');assert.equal(r.data.items[0].meta.width,1920);
 r=await run('all');assert.equal(calls.length,2);assert.equal(r.data.total,2);assert(!JSON.stringify(r.data).includes('test-secret'));
 console.log('Pixabay typed search, license, caching and secret isolation passed');
}finally{globalThis.fetch=oldFetch;if(oldKey===undefined)delete process.env.PIXABAY_API_KEY;else process.env.PIXABAY_API_KEY=oldKey}
