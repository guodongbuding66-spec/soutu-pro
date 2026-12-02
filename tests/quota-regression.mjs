import assert from 'node:assert/strict';
import {reserveQuota,readQuotaSnapshot} from '../lib/search-quota.js';
import {supplierClues} from '../api/supplier-search.js';
let state=null,version=0;
const read=async()=>state?{...state}:null;
const write=async(path,count,etag)=>{if((state?.etag||undefined)!==etag)return false;state={count,etag:String(++version)};return true};
const cfg={read,write,limit:3,now:new Date('2026-12-02T00:00:00Z')};
const rs=await Promise.all(Array.from({length:5},()=>reserveQuota('serpapi',cfg)));
assert.equal(rs.filter(x=>x.allowed).length,3);assert.equal(state.count,3);
assert.equal((await reserveQuota('serpapi',cfg)).allowed,false);
await assert.rejects(reserveQuota('serpapi',{...cfg,read:async()=>({count:-1,etag:'bad'})}));
assert.deepEqual(supplierClues('OEM ODM manufacturer factory MOQ'),['OEM','ODM','制造商','工厂','MOQ']);
assert.deepEqual(supplierClues('A product listing'),[]);
assert.equal((await reserveQuota('upload',{read:async()=>({count:300,etag:'x'}),write:async()=>{throw Error('unexpected write')}})).allowed,false);
console.log('Quota concurrency and supplier evidence regression passed');

const view=await readQuotaSnapshot({now:new Date('2026-12-02T00:00:00Z'),read:async path=>path.includes('/serpapi/')?{count:7}:null});
assert.equal(view.period,'2026-12');assert.deepEqual(view.rows.find(x=>x.provider==='serpapi'),{provider:'serpapi',limit:220,used:7,remaining:213});assert.equal(view.rows.find(x=>x.provider==='upload').remaining,300);
await assert.rejects(readQuotaSnapshot({read:async()=>({count:-1})}));
