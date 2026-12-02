import {reserveProviderCall} from '../lib/search-quota.js';
export function supplierClues(text){const s=String(text||'');return [[/\bOEM\b/i,'OEM'],[/\bODM\b/i,'ODM'],[/\bmanufacturer\b|制造商/i,'制造商'],[/\bfactory\b|工厂/i,'工厂'],[/private label|自有品牌/i,'Private label'],[/\bMOQ\b|minimum order|起订量/i,'MOQ']].filter(([rx])=>rx.test(s)).map(([,label])=>label)}
function domainOf(link) {
  try { return new URL(link).hostname.replace(/^www\./, ''); } catch { return 'Supplier'; }
}
function json(res, status, body) {
  res.setHeader('Cache-Control', status===200&&body.enabled?'s-maxage=300, stale-while-revalidate=900':'no-store');
  return res.status(status).json(body);
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return json(res, 405, { enabled: false, message: 'Method not allowed' });
  const q = String(req.query?.q || '').trim();
  if (!q) return json(res, 400, { enabled: false, message: 'Missing q' });
  if (q.length > 240) return json(res, 400, { enabled: false, message: 'Query is too long' });
  if (!process.env.SERPAPI_KEY) return json(res, 200, { enabled: false, provider: 'SerpAPI', message: 'SERPAPI_KEY is not configured' });
  let budget;try{budget=await reserveProviderCall('serpapi',req)}catch{return json(res,503,{enabled:false,message:'额度保护服务暂不可用'})}
  if(!budget.allowed)return json(res,429,{enabled:false,message:'本月本站搜索预算已用完，请使用外部平台'})
  try {
    const url = new URL('https://serpapi.com/search.json');
    url.searchParams.set('engine', 'google');
    const intent=['manufacturer','oem'].includes(req.query?.intent)?req.query.intent:'general';
    const qualifier=intent==='oem'?' (OEM OR ODM OR private label)':intent==='manufacturer'?' (manufacturer OR factory OR manufacturing)':'';
    url.searchParams.set('q', `${q}${qualifier} (site:alibaba.com OR site:made-in-china.com OR site:globalsources.com)`);
    url.searchParams.set('api_key', process.env.SERPAPI_KEY);
    url.searchParams.set('hl', 'en');
    const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
    const data = await r.json();
    if (!r.ok || data.error) throw new Error(data.error || `Provider returned ${r.status}`);
    const items = (data.organic_results || []).slice(0, 20).map(x => ({
      title: x.title || '',
      source: domainOf(x.link || ''),
      link: x.link || '',
      snippet: x.snippet || '',
      clues: supplierClues(`${x.title||''} ${x.snippet||''}`),
    }));
    return json(res, 200, { enabled: true, provider: 'SerpAPI · Supplier Web Search', items });
  } catch (error) {
    return json(res, 502, { enabled: false, provider: 'SerpAPI', message: 'Supplier search failed' });
  }
}