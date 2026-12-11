import assert from "node:assert/strict";
import test from "node:test";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {ReadingStore} from "../src/server/reading/store";
import {ReadingHTTP} from "../src/server/reading/http";
import type {Viewer} from "../src/domain/accounts";
import type {IncomingMessage,ServerResponse} from "node:http";
const parent:Viewer={id:randomUUID(),name:"家长示例",username:"parent",role:"parent"},child:Viewer={...parent,role:"child"};
function fixture(){const dir=mkdtempSync(join(tmpdir(),"shop-order-"));const store=new ReadingStore(dir,()=>Date.parse("2026-12-11T10:00:00+08:00"));return{store,close:()=>{store.close();rmSync(dir,{recursive:true,force:true});}};}
const add=(s:ReadingStore,title:string,cost:number,icon:"meal"|"game"|"shopping"="meal")=>s.saveReward({title,cost,icon,active:true},parent.id);
test("default groups meals last; explicit ordering survives restart and keeps contracts unchanged",()=>{const f=fixture();try{
 const small=add(f.store,"小餐示例",2),game=add(f.store,"游戏示例",7,"game"),large=add(f.store,"大餐示例",20),shopping=add(f.store,"购物示例",1,"shopping"),medium=add(f.store,"中餐示例",5);
 assert.deepEqual(f.store.rewards().map(r=>r.id),[shopping.id,game.id,small.id,medium.id,large.id]);
 f.store.award("balance",f.store.today(),30,"模拟余额","test",parent.id);f.store.redeem(randomUUID(),game.id,child);
 const rewards=f.store.rewards().map(r=>[r.id,r.revision,r.version,r.usage]),contracts=f.store.redemptions(),balance=f.store.balance(),initial=f.store.shop.order();
 const ids=[large.id,shopping.id,game.id,medium.id,small.id];f.store.shop.setOrder({revision:initial.revision,ids},parent);
 assert.deepEqual(f.store.rewards().map(r=>r.id),ids);assert.equal(f.store.balance(),balance);assert.deepEqual(f.store.redemptions(),contracts);
 assert.deepEqual(f.store.rewards().map(r=>[r.id,r.revision,r.version,r.usage]).sort(),rewards.sort());
 const reopened=new ReadingStore(f.store.directory,f.store.now);try{assert.deepEqual(reopened.rewards().map(r=>r.id),ids);}finally{reopened.close();}
 // Retry of a response lost after saving is safe.
 assert.deepEqual(f.store.shop.setOrder({revision:initial.revision,ids},parent).items.map(r=>r.id),ids);
}finally{f.close();}});
test("concurrent reorder, additions, deletion, duplicates and unknown IDs cannot silently overwrite",()=>{const f=fixture();try{
 const a=add(f.store,"一",2),b=add(f.store,"二",5),c=add(f.store,"三",20),initial=f.store.shop.order();
 f.store.shop.setOrder({revision:initial.revision,ids:[c.id,b.id,a.id]},parent);
 assert.throws(()=>f.store.shop.setOrder({revision:initial.revision,ids:[b.id,a.id,c.id]},parent),/顺序已被更新/);
 let current=f.store.shop.order();for(const ids of [[a.id,a.id,c.id],[a.id,b.id,randomUUID()],[a.id,b.id]])assert.throws(()=>f.store.shop.setOrder({revision:current.revision,ids},parent),/清单已变化/);
 const d=add(f.store,"新增",1,"game");assert.deepEqual(f.store.rewards().map(r=>r.id),[c.id,b.id,a.id,d.id]);assert.throws(()=>f.store.shop.setOrder({revision:current.revision,ids:current.items.map(r=>r.id)},parent),/清单已变化/);
 current=f.store.shop.order();f.store.shop.remove(b.id,{revision:b.revision},parent);assert.throws(()=>f.store.shop.setOrder({revision:current.revision,ids:current.items.map(r=>r.id)},parent),/清单已变化/);assert.deepEqual(f.store.rewards().map(r=>r.id),[c.id,a.id,d.id]);
 assert.throws(()=>f.store.shop.setOrder({revision:current.revision,ids:[]},child),/家长/);
}finally{f.close();}});
test("HTTP exposes sorting only to parents and saves complete ordering",async()=>{const f=fixture();try{
 const a=add(f.store,"小餐",2),b=add(f.store,"大餐",20),http=new ReadingHTTP(f.store);
 async function request(method:string,viewer:Viewer,body:unknown={}){let status=0,result:any;await http.handle({url:"/assistant-api/reading/reward-order",method} as IncomingMessage,{writeHead:(s:number)=>{status=s;},end:(body:string)=>{result=JSON.parse(body);}} as unknown as ServerResponse,viewer,async()=>body);return{status,result};}
 assert.equal((await request("GET",child)).status,403);assert.equal((await request("PATCH",child)).status,403);
 const state=await request("GET",parent);assert.equal(state.status,200);const saved=await request("PATCH",parent,{revision:state.result.revision,ids:[b.id,a.id]});assert.equal(saved.status,200);assert.deepEqual(saved.result.items.map((r:any)=>r.id),[b.id,a.id]);
}finally{f.close();}});
