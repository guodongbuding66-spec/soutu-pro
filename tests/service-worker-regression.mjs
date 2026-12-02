import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const version=JSON.parse(fs.readFileSync('package.json','utf8')).version;
const currentCache='soutu-pro-v'+version.replaceAll('.','-')+'-shell';
const handlers={}, deleted=[], matched=[], requests=[];
const cache={addAll:async()=>{},match:async key=>{matched.push(key);return {offline:key}}};
let online=true,claimed=false,skipped=false;
vm.runInNewContext(fs.readFileSync('sw.js','utf8'),{
  URL,Response,location:{origin:'https://test.example'},
  self:{addEventListener:(name,fn)=>handlers[name]=fn,skipWaiting:()=>{skipped=true},clients:{claim:()=>{claimed=true}}},
  caches:{open:async()=>cache,keys:async()=>['soutu-pro-old','other-app',currentCache],delete:async k=>deleted.push(k)},
  fetch:async(req,opts)=>{requests.push([req.url,opts]);if(!online)throw Error('offline');return {ok:false,status:503}}
});
let pending;
handlers.install({waitUntil:p=>pending=p});await pending;assert.equal(skipped,false);
handlers.message({data:{type:'SKIP_WAITING'}});assert.equal(skipped,true);
handlers.activate({waitUntil:p=>pending=p});await pending;
assert.deepEqual(deleted,['soutu-pro-old']);assert.equal(claimed,true);
function simulate(path,mode='cors',method='GET'){let result;handlers.fetch({request:{url:new URL(path,'https://test.example').href,method,mode},respondWith:p=>result=p});return result;}
for(const path of ['/release.json','/api/image-search','/unknown.js','/styles.css?v=0.0.0','/styles.css?v='+version+'&x=1','/sw.js','https://other.example/a'])assert.equal(simulate(path),undefined,path);
assert.equal(simulate('/unknown','navigate'),undefined);
assert.equal(simulate('/styles.css','cors','POST'),undefined);
assert.equal((await simulate('/','navigate')).status,503);
assert.equal(matched.length,0);
online=false;
assert.equal((await simulate('/','navigate')).offline,'/index.html');
assert.equal((await simulate('/search-launch','navigate')).offline,'/search-launch.html');
assert.equal((await simulate('/styles.css?v='+version)).offline,'/styles.css');
assert.equal(simulate('/styles.css?v=0.0.0'),undefined);
assert.equal(simulate('/arbitrary','navigate'),undefined);
console.log('Service worker cache isolation and offline regression passed');
