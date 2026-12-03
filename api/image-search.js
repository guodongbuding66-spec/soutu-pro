import {resolvePlatformScope,matchesPlatform,platformQuery} from '../lib/visual-platforms.js';
import {reserveProviderCall} from '../lib/search-quota.js';
import dns from 'node:dns/promises';
import net from 'node:net';

const publicUrl=value=>{try{const u=new URL(value);return /^https?:$/.test(u.protocol)&&!u.username&&!u.password?u.href:''}catch{return ''}};
function publicIp(ip){
  if(net.isIP(ip)===4){const p=ip.split('.').map(Number);return !([0,10,127].includes(p[0])||(p[0]===169&&p[1]===254)||(p[0]===172&&p[1]>=16&&p[1]<=31)||(p[0]===192&&p[1]===168)||(p[0]===100&&p[1]>=64&&p[1]<=127)||p[0]>=224)}
  return net.isIP(ip)===6&&/^[23][0-9a-f]{3}:/i.test(ip);
}
export async function validateImageUrl(value,lookup=dns.lookup){
  const raw=typeof value==='string'&&value.length<=4096?publicUrl(value):'';
  if(!raw)throw new Error('Invalid image URL');
  const u=new URL(raw),host=u.hostname.replace(/^\[|\]$/g,'');
  if(host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||!host.includes('.')&&!net.isIP(host))throw new Error('Private host');
  const records=net.isIP(host)?[{address:host}]:await lookup(host,{all:true,verbatim:true});
  if(!records.length||records.some(r=>!publicIp(r.address)))throw new Error('Private host');
  return raw;
}
function send(res,status,data){res.setHeader('Cache-Control','no-store');return res.status(status).json(data)}

// Server credentials only. Do not pass through provider errors or request URLs.
const providers=()=>[
  {id:'scrapedo',label:'Scrape.do',key:process.env.SCRAPEDO_TOKEN?.trim()},
  {id:'serpapi',label:'SerpApi',key:process.env.SERPAPI_KEY?.trim()}
].filter(p=>p.key);
function requestUrl(p,imageUrl,scope,kind){
  if(p.id==='scrapedo'){
    const url=new URL('https://api.scrape.do/plugin/google/lens');
    url.search=new URLSearchParams({token:p.key,url:imageUrl,type:kind==='exact'?'exact':'visual',hl:'en',gl:'us',safe:'active'});
    if(scope&&kind!=='exact')url.searchParams.set('q',platformQuery(scope));
    return url;
  }
  const url=new URL('https://serpapi.com/search.json');
  url.search=new URLSearchParams({engine:'google_lens',type:kind==='exact'?'exact_matches':'visual_matches',url:imageUrl,api_key:p.key});
  if(scope&&kind!=='exact')url.searchParams.set('q',platformQuery(scope));
  return url;
}
function normalize(rows,p,scope,kind){
  const seen=new Set(),items=[];
  for(const x of Array.isArray(rows)?rows:[]){
    if(!x||typeof x!=='object')continue;
    const link=publicUrl(x.link);if(!link||seen.has(link)||(scope&&!matchesPlatform(link,scope)))continue;
    seen.add(link);
    const width=x.image?.width??x.image_size?.width??x.actual_image_width,height=x.image?.height??x.image_size?.height??x.actual_image_height;
    const full=typeof x.image==='string'?publicUrl(x.image):publicUrl(x.image?.link);
    const thumbnail=publicUrl(x.thumbnail)||full;
    const evidence={provider:p.label,matchType:kind,position:Number.isSafeInteger(x.position)&&x.position>0?x.position:null,reportedWidth:Number.isSafeInteger(width)&&width>0?width:null,reportedHeight:Number.isSafeInteger(height)&&height>0?height:null,fullImage:full||null,thumbnail:thumbnail||null,reportedDate:typeof x.date==='string'?x.date.slice(0,80):null};
    items.push({title:String(x.title||'图片来源').slice(0,240),link,thumbnail,source:String(x.source||x.domain||'').slice(0,120),matchType:kind,provider:p.label,providers:[p.label],providerEvidence:[evidence],observedAt:new Date().toISOString(),...(typeof x.date==='string'&&x.date.length<=80?{providerDate:x.date}:{}), ...(full?{image:full}:{}), ...(Number.isSafeInteger(width)&&width>0?{width}:{}), ...(Number.isSafeInteger(height)&&height>0?{height}:{})});
    if(items.length>=60)break;
  }
  return items;
}
// Best-effort per-instance limiter. Distributed quota enforcement requires an external atomic store.
const clientWindows=new Map();
function allowClient(req,now=Date.now()){
  const raw=req.headers?.['x-vercel-forwarded-for'];if(typeof raw!=='string'||!raw.trim())return true;
  const key=raw.split(',')[0].trim();if(!net.isIP(key))return true;
  for(const [id,v] of clientWindows)if(now-v.start>=60000)clientWindows.delete(id);
  if(clientWindows.size>=5000&&!clientWindows.has(key))return false;
  const slot=clientWindows.get(key)||{start:now,count:0};if(slot.count>=6)return false;slot.count++;clientWindows.set(key,slot);return true;
}
// Missing configuration must never substitute text results for image matches.
// Fall back on explicit quota exhaustion only; do not silently spend two calls on empty matches or ambiguous failures.
export default async function handler(req,res){
  const active=providers();
  if(req.method==='GET')return send(res,200,{enabled:active.length>0,provider:'Google Lens',mode:'image',providers:active.map(p=>p.label),freePlans:{'Scrape.do':100,'SerpApi':250},applicationMonthlyBudget:{'Scrape.do':90,'SerpApi':220},budgetPeriod:'UTC calendar month'});
  if(req.method!=='POST')return send(res,405,{enabled:false,message:'Method not allowed'});
  if(!active.length)return send(res,200,{enabled:false,code:'IMAGE_SEARCH_NOT_CONFIGURED',message:'站内视觉检索尚未连接；管理员可配置 Scrape.do 或 SerpApi 免费账户。'});
  let ids,scope;try{const resolved=resolvePlatformScope(req.body);ids=resolved.ids;scope=resolved.domains}catch{return send(res,400,{enabled:false,code:'INVALID_PLATFORM',message:'请选择有效平台，联合检索最多 5 个。'})}const platform=ids.length===1?ids[0]:ids.length?'multi':'all';
  const kind=req.body?.matchType??'visual';if(!['visual','exact'].includes(kind))return send(res,400,{enabled:false,code:'INVALID_MATCH_TYPE',message:'无效的匹配类型。'});
  const preferred=req.body?.provider??'auto';
  if(!['auto','scrapedo','serpapi','both'].includes(preferred))return send(res,400,{enabled:false,code:'INVALID_PROVIDER',message:'不支持的视觉服务。'});
  const selected=['auto','both'].includes(preferred)?active:active.filter(p=>p.id===preferred);
  if(preferred==='both'&&selected.length!==2)return send(res,503,{enabled:false,code:'PROVIDER_NOT_CONFIGURED',message:'双服务融合需要两个服务均已配置。'});
  if(!selected.length)return send(res,503,{enabled:false,code:'PROVIDER_NOT_CONFIGURED',message:'所选视觉服务尚未配置。'});
  let imageUrl;
  try{imageUrl=await validateImageUrl(req.body?.imageUrl)}catch{return send(res,400,{enabled:false,message:'请使用有效的公开图片链接。'})}
  if(!allowClient(req)){res.setHeader('Retry-After','60');return send(res,429,{enabled:false,code:'LOCAL_RATE_LIMIT',message:'检索过于频繁，请等待一分钟后重试。'})}
  const signal=AbortSignal.timeout(kind==='exact'?42000:20000);
  const scopeMethod=scope?(kind==='exact'?'exact-post-filter':'image-plus-domain-refinement'):'global-image';
  async function attempt(p){
    const base={provider:p.label,attempted:false,count:0};
    let budget;try{budget=await reserveProviderCall(p.id,req)}catch{return {...base,status:'quota-store-unavailable'}}
    if(!budget.allowed)return {...base,status:'budget-exhausted'};
    try{
      const response=await fetch(requestUrl(p,imageUrl,scope,kind),{signal,redirect:'error'});
      if(response.status===429||response.status===402)return {...base,attempted:true,status:'provider-quota'};
      if(!response.ok)return {...base,attempted:true,status:'provider-error'};
      const data=await response.json();
      if(!data||typeof data!=='object'||data.error)return {...base,attempted:true,status:'provider-error'};
      const rows=kind==='exact'?(p.id==='scrapedo'?data.exact_results:data.exact_matches):(p.id==='scrapedo'?data.visual_results:data.visual_matches);
      if(!Array.isArray(rows)&&!data.search_parameters)return {...base,attempted:true,status:'invalid-response'};
      const items=normalize(rows,p,scope,kind);
      return {...base,attempted:true,status:'ok',count:items.length,items};
    }catch{return {...base,attempted:true,status:'provider-error'}}
  }
  const attempts=[];
  if(preferred==='both')attempts.push(...await Promise.all(selected.map(attempt)));
  else for(const p of selected){const a=await attempt(p);attempts.push(a);if(!['provider-quota','budget-exhausted'].includes(a.status))break}
  const successful=attempts.filter(x=>x.status==='ok'),summary=attempts.map(({items,...x})=>x);
  if(!successful.length){
    const bad=attempts.find(x=>!['provider-quota','budget-exhausted'].includes(x.status));
    const code=bad?.status==='quota-store-unavailable'?'QUOTA_STORE_UNAVAILABLE':bad?.status==='invalid-response'?'INVALID_PROVIDER_RESPONSE':bad?'PROVIDER_UNAVAILABLE':'IMAGE_SEARCH_QUOTA_EXHAUSTED';
    return send(res,bad?.status==='quota-store-unavailable'?503:bad?502:429,{enabled:false,code,message:bad?'视觉检索服务暂不可用，请稍后重试或打开搜索引擎。':'站内检索额度或频率已达限制。',attempts:summary});
  }
  const merged=new Map();
  for(const run of successful)for(const x of run.items){
    const prior=merged.get(x.link);
    if(!prior){merged.set(x.link,x);continue}
    prior.providers=[...new Set([...prior.providers,...x.providers])];prior.providerEvidence.push(...x.providerEvidence);
    if(!prior.thumbnail&&x.thumbnail)prior.thumbnail=x.thumbnail;
    if(!prior.image&&x.image){prior.image=x.image;prior.width=x.width;prior.height=x.height}
    if(!prior.providerDate&&x.providerDate)prior.providerDate=x.providerDate;
    // Only combine dimensions if the same full image URL is evidenced, or neither provider supplied a full URL.
    if((prior.image===x.image)&&x.width&&x.height&&x.width*x.height>(prior.width||0)*(prior.height||0)){prior.width=x.width;prior.height=x.height}
  }
  const items=[...merged.values()].sort((a,b)=>b.providers.length-a.providers.length).slice(0,120);
  return send(res,200,{enabled:true,mode:'image',matchType:kind,provider:'Google Lens',apiProvider:successful.length===2?'Scrape.do + SerpApi':successful[0].provider,platform,platforms:ids,scopeMethod,attempts:summary,partial:preferred==='both'&&successful.length<2,items,total:items.length});
}
