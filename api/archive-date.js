import {validateImageUrl} from './image-search.js';
function send(res,status,data){res.setHeader('Cache-Control',status===200?'s-maxage=3600, stale-while-revalidate=3600':'no-store');return res.status(status).json(data)}
export function parseArchiveRows(rows,url){
 if(!Array.isArray(rows))throw Error('Invalid archive result');
 if(!rows.length)return null;
 if(!Array.isArray(rows[0])||rows[0][0]!=='timestamp'||rows[0][1]!=='original')throw Error('Invalid archive columns');
 const valid=rows.slice(1).filter(r=>Array.isArray(r)&&/^\d{14}$/.test(r[0])&&typeof r[1]==='string'&&r[1].length<=2048).sort((a,b)=>a[0].localeCompare(b[0]));
 if(!valid.length)return null;
 const stamp=valid[0][0],date=stamp.slice(0,4)+'-'+stamp.slice(4,6)+'-'+stamp.slice(6,8)+'T'+stamp.slice(8,10)+':'+stamp.slice(10,12)+':'+stamp.slice(12,14)+'Z';
 if(!Number.isFinite(Date.parse(date)))throw Error('Invalid capture timestamp');
 return {date,timestamp:stamp,url:'https://web.archive.org/web/'+stamp+'/'+url,source:'Internet Archive CDX',scope:'earliest-returned-successful-capture'};
}
export default async function handler(req,res){
 if(req.method!=='GET')return send(res,405,{error:'Method not allowed'});
 let target;try{target=new URL(await validateImageUrl(req.query?.url));if(target.href.length>2048||target.search)throw Error('Use a public URL without query parameters');target.hash=''}catch{return send(res,400,{error:'仅支持无查询参数的公开来源网页地址，避免泄露签名或跟踪参数。'})}
 try{const endpoint=new URL('https://web.archive.org/cdx/search/cdx');endpoint.search=new URLSearchParams({url:target.href,matchType:'exact',output:'json',fl:'timestamp,original',filter:'statuscode:200',limit:'5'});const r=await fetch(endpoint,{signal:AbortSignal.timeout(8000),redirect:'error'});if(!r.ok)throw Error('Archive service unavailable');const capture=parseArchiveRows(await r.json(),target.href);return send(res,200,{capture,disclaimer:'网页存档日期不是图片首次发布或搜索引擎首次收录时间。'})}catch{return send(res,502,{error:'存档服务暂不可用，请打开历史存档手动核查。'})}
}
