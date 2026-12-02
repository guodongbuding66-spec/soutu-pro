import {get,put} from '@vercel/blob';
const LIMITS={scrapedo:90,serpapi:220,upload:300};
// This is a UTC calendar-month application reservation, not the provider's actual remaining allowance.
export async function reserveQuota(provider,{read,write,now=new Date(),limit=LIMITS[provider]}={}){
  if(!Number.isSafeInteger(limit)||limit<1)throw new Error('Invalid budget');
  const period=now.toISOString().slice(0,7),path='quota/v1/'+provider+'/'+period+'.json';
  for(let i=0;i<5;i++){
    const prior=await read(path);
    const count=prior?prior.count:0;
    if(!Number.isSafeInteger(count)||count<0)throw new Error('Invalid quota record');
    if(count>=limit)return{allowed:false,period,limit};
    if(await write(path,count+1,prior?.etag))return{allowed:true,period,limit};
  }
  throw new Error('Quota ledger contention');
}
export function createBlobQuotaAdapter(prefix=''){
  if(prefix&&!/^qa-quota\/[a-zA-Z0-9-]+\/$/.test(prefix))throw Error('Invalid QA namespace');
  if(!process.env.BLOB_READ_WRITE_TOKEN&&!(process.env.VERCEL_OIDC_TOKEN&&process.env.BLOB_STORE_ID))throw new Error('Quota store unavailable');
  const auth=process.env.BLOB_READ_WRITE_TOKEN?{token:process.env.BLOB_READ_WRITE_TOKEN}:{oidcToken:process.env.VERCEL_OIDC_TOKEN,storeId:process.env.BLOB_STORE_ID};
  const signal=AbortSignal.timeout(6000),opts={access:'private',...auth,abortSignal:signal};
  return {
    read:async path=>{const r=await get(prefix+path,{...opts,useCache:false});if(!r)return null;if(r.statusCode!==200||!r.stream||!r.blob?.etag)throw Error('Invalid quota response');const data=await new Response(r.stream).json();return{count:data.count,etag:r.blob.etag}},
    write:async(path,count,etag)=>{try{await put(prefix+path,JSON.stringify({count}),{...opts,contentType:'application/json',addRandomSuffix:false,allowOverwrite:!!etag,...(etag?{ifMatch:etag}:{})});return true}catch(e){if(/PreconditionFailed|AlreadyExists/.test(e?.name||'')||/already exists|precondition failed/i.test(e?.message||''))return false;throw e}}
  };
}
export async function reserveProviderCall(provider,req){
  // In Vercel, enforce budgets regardless of caller-supplied headers.
  if(!['production','preview'].includes(process.env.VERCEL_ENV))return{allowed:true};
  return reserveQuota(provider,createBlobQuotaAdapter());
}

export async function readQuotaSnapshot({read,now=new Date()}={}){
  const period=now.toISOString().slice(0,7);
  const rows=await Promise.all(Object.entries(LIMITS).map(async([provider,limit])=>{
    const prior=await read('quota/v1/'+provider+'/'+period+'.json');
    const used=prior?prior.count:0;
    if(!Number.isSafeInteger(used)||used<0)throw Error('Invalid quota record');
    return{provider,limit,used,remaining:Math.max(0,limit-used)};
  }));
  return{period,rows,checkedAt:now.toISOString()};
}
