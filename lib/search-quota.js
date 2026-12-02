import {get,put} from '@vercel/blob';
const LIMITS={scrapedo:90,serpapi:220};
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
export async function reserveProviderCall(provider,req){
  // Build-time unit tests and non-deployed local development must not mutate the real store.
  if(!['production','preview'].includes(process.env.VERCEL_ENV)||!req.headers?.['x-vercel-id'])return{allowed:true};
  if(!process.env.BLOB_READ_WRITE_TOKEN&&!(process.env.VERCEL_OIDC_TOKEN&&process.env.BLOB_STORE_ID))throw new Error('Quota store unavailable');
  const auth=process.env.BLOB_READ_WRITE_TOKEN?{token:process.env.BLOB_READ_WRITE_TOKEN}:{oidcToken:process.env.VERCEL_OIDC_TOKEN,storeId:process.env.BLOB_STORE_ID};
  const signal=AbortSignal.timeout(6000),opts={access:'private',...auth,abortSignal:signal};
  return reserveQuota(provider,{
    read:async path=>{const r=await get(path,{...opts,useCache:false});if(!r)return null;if(r.statusCode!==200||!r.stream||!r.blob?.etag)throw Error('Invalid quota response');const data=await new Response(r.stream).json();return{count:data.count,etag:r.blob.etag}},
    write:async(path,count,etag)=>{try{await put(path,JSON.stringify({count}),{...opts,contentType:'application/json',addRandomSuffix:false,allowOverwrite:!!etag,...(etag?{ifMatch:etag}:{})});return true}catch(e){if(/PreconditionFailed|AlreadyExists/.test(e?.name||'')||/already exists|precondition failed/i.test(e?.message||''))return false;throw e}}
  });
}
