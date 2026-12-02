import {randomUUID} from 'node:crypto';
import {del} from '@vercel/blob';
import {createBlobQuotaAdapter,reserveQuota} from '../lib/search-quota.js';
const prefix='qa-quota/'+randomUUID()+'/';
const now=new Date(),period=now.toISOString().slice(0,7),path='quota/v1/serpapi/'+period+'.json';
try{
 const adapter=createBlobQuotaAdapter(prefix);
 const r=await Promise.all(Array.from({length:4},()=>reserveQuota('serpapi',{...adapter,now,limit:2})));
 const persisted=await adapter.read(path);
 const allowed=r.filter(x=>x.allowed).length;
 console.log('LIVE_QUOTA_SMOKE '+JSON.stringify({attempts:4,allowed,blocked:r.length-allowed,storedCount:persisted?.count,passed:allowed===2&&persisted?.count===2}));
 if(allowed!==2||persisted?.count!==2)process.exitCode=1;
}catch(e){console.log('LIVE_QUOTA_SMOKE '+JSON.stringify({passed:false,errorClass:e?.name||'Error'}));process.exitCode=1}
finally{try{await del(prefix+path);console.log('LIVE_QUOTA_CLEANUP success')}catch{console.log('LIVE_QUOTA_CLEANUP failed');process.exitCode=1}}
