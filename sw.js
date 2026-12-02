const CACHE='soutu-pro-v9-8-0-shell';
const VERSION='9.8.0';
const ASSETS=['/','/index.html','/styles.css','/v9.css','/workspace.css','/workspace.js','/app.js','/search-launch-bridge.js','/search-launch.html','/search-launch.js','/v9.js','/investigation-workflow.js','/price-intelligence.js','/price-reliability.js','/competitor-intelligence-ui.js','/competitor-intelligence.js','/price-history.js','/provenance-lineage.js','/verification-audit.js','/evidence-verification.js','/perspective-worker.js','/fingerprint-worker.js','/config.js','/manifest.webmanifest','/icon.svg'];
const SHELL=new Set(ASSETS.filter(path=>path!=='/'));
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('soutu-pro-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('message',event=>{if(event.data?.type==='SKIP_WAITING')self.skipWaiting()});
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==location.origin)return;
  if(url.pathname.startsWith('/api/')||url.pathname==='/release.json'||url.pathname==='/sw.js')return;
  if(req.mode==='navigate'){
    const key=/^\/(?:index(?:\.html)?)?$/.test(url.pathname)?'/index.html':/^\/search-launch(?:\.html)?$/.test(url.pathname)?'/search-launch.html':null;
    if(!key)return;
    event.respondWith(fetch(req,{cache:'no-store'}).catch(async()=> (await (await caches.open(CACHE)).match(key))||Response.error()));
    return;
  }
  if(!SHELL.has(url.pathname)||url.pathname.endsWith('.html'))return;
  // Never serve a different release's assets, even when offline.
  if(url.search&&(url.searchParams.size!==1||url.searchParams.get('v')!==VERSION))return;
  event.respondWith(fetch(req,{cache:'no-store'}).catch(async()=> (await (await caches.open(CACHE)).match(url.pathname))||Response.error()));
});
