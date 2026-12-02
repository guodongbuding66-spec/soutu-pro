import {createBlobQuotaAdapter,readQuotaSnapshot} from '../lib/search-quota.js';
let snapshot=null,pending=null;
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
 try{
  if(!snapshot||Date.now()-Date.parse(snapshot.checkedAt)>15000){
   if(!pending)pending=readQuotaSnapshot(createBlobQuotaAdapter()).then(data=>snapshot=data).finally(()=>pending=null);
   await pending;
  }
  return res.status(200).json({...snapshot,scope:'application-reservations',note:'本站 UTC 月度申请计数，不是第三方账户余额；失败的请求也可能占用预算。'});
 }catch{return res.status(503).json({error:'额度账本暂不可读取，请稍后刷新。'})}
}
