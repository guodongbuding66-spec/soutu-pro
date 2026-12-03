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
function requestUrl(p,imageUrl,scope){
  if(p.id==='scrapedo'){
    const url=new URL('https://api.scrape.do/plugin/google/lens');
    url.search=new URLSearchParams({token:p.key,url:imageUrl,type:'visual',hl:'en',gl:'us',safe:'active'});
    if(scope)url.searchParams.set('q',platformQuery(scope));
    return url;
  }
  const url=new URL('https://serpapi.com/search.json');
  url.search=new URLSearchParams({engine:'google_lens',type:'visual_matches',url:imageUrl,api_key:p.key});
  if(scope)url.searchParams.set('q',platformQuery(scope));
  return url;
}
function normalize(rows,p,scope){
  const seen=new Set(),items=[];
  for(const x of Array.isArray(rows)?rows:[]){
    if(!x||typeof x!=='object')continue;
    const link=publicUrl(x.link);if(!link||seen.has(link)||(scope&&!matchesPlatform(link,scope)))continue;
    seen.add(link);
    const full=typeof x.image==='string'?publicUrl(x.image):publicUrl(x.image?.link);
    const thumbnail=publicUrl(x.thumbnail)||full;
    items.push({title:String(x.title||'图片来源').slice(0,240),link,thumbnail,source:String(x.source||x.domain||'').slice(0,120),matchType:'visual',provider:p.label,observedAt:new Date().toISOString(),...(typeof x.date==='string'&&x.date.length<=80?{providerDate:x.date}:{}), ...(full?{image:full}:{}), ...(Number.isSafeInteger(x.image?.width)&&x.image.width>0?{width:x.image.width}:{}), ...(Number.isSafeInteger(x.image?.height)&&x.image.height>0?{height:x.image.height}:{})});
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
  const preferred=req.body?.provider??'auto';
  if(!['auto','scrapedo','serpapi'].includes(preferred))return send(res,400,{enabled:false,code:'INVALID_PROVIDER',message:'不支持的视觉服务。'});
  const selected=preferred==='auto'?active:active.filter(p=>p.id===preferred);
  if(!selected.length)return send(res,503,{enabled:false,code:'PROVIDER_NOT_CONFIGURED',message:'所选视觉服务尚未配置。'});
  let imageUrl;
  try{imageUrl=await validateImageUrl(req.body?.imageUrl)}catch{return send(res,400,{enabled:false,message:'请使用有效的公开图片链接。'})}
  if(!allowClient(req)){res.setHeader('Retry-After','60');return send(res,429,{enabled:false,code:'LOCAL_RATE_LIMIT',message:'检索过于频繁，请等待一分钟后重试。'})}
  const signal=AbortSignal.timeout(20000);
  for(const p of selected){
    try{
      let budget;try{budget=await reserveProviderCall(p.id,req)}catch{return send(res,503,{enabled:false,code:'QUOTA_STORE_UNAVAILABLE',message:'额度保护服务暂不可用，请使用外部搜索入口。'})}
      if(!budget.allowed)continue;
      const response=await fetch(requestUrl(p,imageUrl,scope),{signal,redirect:'error'});
      if(response.status===429)continue;
      if(!response.ok)return send(res,502,{enabled:false,code:'PROVIDER_UNAVAILABLE',message:'视觉检索服务暂不可用，请检查配置或使用第三方引擎。'});
      const data=await response.json();
      if(!data||typeof data!=='object'||data.error)return send(res,502,{enabled:false,code:'PROVIDER_UNAVAILABLE',message:'视觉检索服务返回异常，请重试或使用第三方引擎。'});
      const rows=p.id==='scrapedo'?data.visual_results:data.visual_matches;
      // A missing result array is a valid empty response for a completed search.
      if(!Array.isArray(rows)&&!data.search_parameters)return send(res,502,{enabled:false,code:'INVALID_PROVIDER_RESPONSE',message:'视觉服务返回格式异常，无法确认检索结果。'});
      const items=normalize(rows,p,scope);
      return send(res,200,{enabled:true,mode:'image',provider:'Google Lens',apiProvider:p.label,platform,platforms:ids,scopeMethod:scope?'image-plus-domain-refinement':'global-image',items,total:items.length});
    }catch{return send(res,502,{enabled:false,code:'PROVIDER_UNAVAILABLE',message:'视觉检索服务暂不可用，请稍后重试或打开搜索引擎。'})}
  }
  return send(res,429,{enabled:false,code:'IMAGE_SEARCH_QUOTA_EXHAUSTED',message:'站内检索额度或频率已达限制。请稍后重试，或使用免费的第三方搜图入口。'});
}
