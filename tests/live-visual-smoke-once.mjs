import handler from '../api/image-search.js';
const img='https://m.media-amazon.com/images/I/61bK6PMOC3L._AC_SL1500_.jpg';
const original={scrape:process.env.SCRAPEDO_TOKEN,serp:process.env.SERPAPI_KEY};
function res(){return {code:200,setHeader(){},status(n){this.code=n;return this},json(d){this.data=d;return this}}}
let passed=0;
for(const name of ['Scrape.do','SerpApi']){
 if(name==='Scrape.do'){delete process.env.SERPAPI_KEY;if(original.scrape)process.env.SCRAPEDO_TOKEN=original.scrape}
 else{delete process.env.SCRAPEDO_TOKEN;if(original.serp)process.env.SERPAPI_KEY=original.serp}
 const health=res();await handler({method:'GET'},health);
 if(!health.data?.enabled){console.log('LIVE_VISUAL_SMOKE '+JSON.stringify({name,configured:false}));continue}
 const r=res();await handler({method:'POST',body:{imageUrl:img}},r);
 const items=Array.isArray(r.data?.items)?r.data.items:[];
 const ok=r.code===200&&r.data?.enabled===true&&r.data?.apiProvider===name&&items.length>0;
 if(ok)passed++;
 console.log('LIVE_VISUAL_SMOKE '+JSON.stringify({name,status:r.code,enabled:r.data?.enabled===true,provider:r.data?.apiProvider||null,total:items.length,first:items.slice(0,2).map(x=>({title:x.title,source:x.source,link:x.link,width:x.width,height:x.height})),code:r.data?.code||null,passed:ok}));
}
if(passed!==2)process.exitCode=1;
