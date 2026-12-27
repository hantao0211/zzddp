import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {ReadingStore} from "../src/server/reading/store";
import {ReadingHTTP} from "../src/server/reading/http";
import type {Viewer} from "../src/domain/accounts";
import {readingLedgerPage} from "../src/server/reading/ledger";
import {repeatPurchase,rewardTimerRemaining,timerClock} from "../src/domain/reward-timer";
const parent:Viewer={id:randomUUID(),name:"模拟家长",username:"parent",role:"parent"};
const child:Viewer={id:randomUUID(),name:"模拟孩子",username:"child",role:"child"};
const other:Viewer={...child,id:randomUUID()};
function fixture(){const dir=mkdtempSync(join(tmpdir(),"reward-timer-"));let now=Date.parse("2026-12-12T02:00:00Z");let store=new ReadingStore(dir,()=>now);store.award("test",store.today(),100,"模拟余额","test",parent.id);return{get s(){return store},advance:(ms:number)=>{now+=ms},restart(){store.close();store=new ReadingStore(dir,()=>now)},close(){store.close();rmSync(dir,{recursive:true,force:true})}};}
function buy(s:ReadingStore,minutes=20,more:Record<string,unknown>={}){const reward=s.saveReward({title:"模拟游戏",cost:2,durationMinutes:minutes,...more},parent.id);const id=randomUUID();s.redeem(id,reward.id,child);return{id,reward};}
function action(s:ReadingStore,id:string,action:"start"|"pause"|"resume"|"finish",viewer=child){return s.shop.timers.change(id,{action,requestId:randomUUID(),version:s.shop.timers.view(id,viewer)?.version??0},viewer).timer!;}
test("approval does not consume time; explicit start, pause, resume survive restart and finish exactly once",()=>{const f=fixture();try{const {id}=buy(f.s);assert.equal(f.s.shop.timers.view(id,child)?.state,"waiting");assert.throws(()=>action(f.s,id,"start"),/先批准/);f.s.decide(id,"approved",parent.id);f.advance(600000);assert.equal(f.s.shop.timers.view(id)?.remainingMs,1200000);assert.throws(()=>f.s.decide(id,"fulfilled",parent.id),/开始使用/);action(f.s,id,"start");f.advance(123456);let t=action(f.s,id,"pause");assert.equal(t.remainingMs,1076544);f.advance(3600000);f.restart();assert.equal(f.s.shop.timers.view(id)?.remainingMs,1076544);t=action(f.s,id,"resume");assert.equal(t.state,"running");f.advance(1076543);assert.equal(f.s.shop.timers.view(id)?.remainingMs,1);f.advance(1);assert.equal(f.s.shop.timers.view(id)?.state,"finished");assert.throws(()=>action(f.s,id,"resume"),/时间已用完/);assert.equal(f.s.balance(),98);assert.equal(f.s.redemptions()[0].status,"fulfilled");}finally{f.close()}});
test("request replay and stale cross-device actions cannot restart or rewind a timer",()=>{const f=fixture();try{const{id}=buy(f.s);f.s.decide(id,"approved",parent.id);const input={action:"start",version:0,requestId:randomUUID()};f.s.shop.timers.change(id,input,child);f.advance(1234);assert.equal(f.s.shop.timers.change(id,input,child).timer?.remainingMs,1198766);assert.throws(()=>f.s.shop.timers.change(id,{...input,requestId:randomUUID()},child),/已在其他页面更新/);const pause={action:"pause",version:1,requestId:randomUUID()};f.s.shop.timers.change(id,pause,child);action(f.s,id,"resume");f.advance(1000);assert.equal(f.s.shop.timers.change(id,pause,child).timer?.state,"running");assert.throws(()=>f.s.shop.timers.change(id,{...pause,requestId:randomUUID()},child),/其他页面/);assert.throws(()=>f.s.shop.timers.change(id,{...input,action:"resume"},child),/原操作不一致/);}finally{f.close()}});
test("only the requesting child or a parent may control an entitlement",()=>{const f=fixture();try{const{id}=buy(f.s);f.s.decide(id,"approved",parent.id);assert.equal(f.s.shop.timers.view(id,other)?.canControl,false);assert.throws(()=>action(f.s,id,"start",other),/自己的兑换/);action(f.s,id,"start",parent);assert.equal(action(f.s,id,"pause",child).state,"paused");}finally{f.close()}});
test("duration is frozen with each contract, independent of edits, deletion and other redemptions",()=>{const f=fixture();try{const{id,reward}=buy(f.s);const updated=f.s.saveReward({title:reward.title,cost:2,durationMinutes:30,revision:reward.revision,changeReason:"延长新兑换时长"},parent.id,reward.id);const second=randomUUID();f.s.redeem(second,reward.id,child,{revision:updated.revision,repeatOf:id+":waiting"});f.s.decide(id,"approved",parent.id);f.s.decide(second,"approved",parent.id);assert.equal(action(f.s,id,"start").durationMinutes,20);f.advance(10000);assert.equal(action(f.s,second,"start").durationMinutes,30);action(f.s,id,"pause");assert.equal(f.s.shop.timers.view(second)?.state,"running");f.s.shop.remove(reward.id,{revision:updated.revision},parent);assert.equal(f.s.shop.timers.view(id)?.state,"paused");assert.ok(f.s.redemptions(child).find(r=>r.id===id)?.timer);}finally{f.close()}});
test("started entitlement never gets an unused-refund; unstarted expiry and cancellation keep old accounting",()=>{const f=fixture();try{const{id}=buy(f.s,20,{useDays:1});f.s.decide(id,"approved",parent.id);action(f.s,id,"start");action(f.s,id,"pause");assert.throws(()=>f.s.decide(id,"rejected",parent.id),/状态/);f.advance(86400000*10);f.s.shop.expire();assert.equal(f.s.balance(),98);assert.equal(f.s.shop.timers.view(id)?.state,"paused");assert.equal(action(f.s,id,"resume").state,"running");const next=buy(f.s,30,{useDays:1});f.s.decide(next.id,"approved",parent.id);f.advance(86400000*2);assert.throws(()=>action(f.s,next.id,"start"),/不能开始/);assert.equal(f.s.balance(),98);const cancel=buy(f.s);f.s.decide(cancel.id,"rejected",parent.id);assert.equal(f.s.shop.timers.view(cancel.id),null);assert.equal(f.s.balance(),98);}finally{f.close()}});
test("free redemption gets full timer without minting currency or consuming another gift",()=>{const f=fixture();try{const{id,reward}=buy(f.s,20,{monthlyFreeCount:1,monthLimit:6});f.s.decide(id,"approved",parent.id);action(f.s,id,"start");f.advance(60000);action(f.s,id,"pause");action(f.s,id,"resume");assert.equal(f.s.balance(),100);assert.equal(f.s.shop.reward(reward.id).usage.monthFreeCount,1);assert.equal(f.s.shop.reward(reward.id).usage.monthCount,1);}finally{f.close()}});
test("duration validation, ordinary products and historical purchases retain their meaning",()=>{const f=fixture();try{for(const d of [0,-1,1.5,1441])assert.throws(()=>buy(f.s,d));assert.throws(()=>buy(f.s,20,{kind:"shopping",monthlyBudgetCents:10000}),/固定小脚步/);const r=f.s.saveReward({title:"普通奖励",cost:2},parent.id),id=randomUUID();f.s.redeem(id,r.id,child);f.s.decide(id,"approved",parent.id);f.s.saveReward({title:r.title,cost:2,revision:r.revision,changeReason:"增加计时",durationMinutes:30},parent.id,r.id);assert.equal(f.s.shop.timers.view(id),null);f.s.decide(id,"fulfilled",parent.id);assert.equal(f.s.redemptions()[0].timer,null);}finally{f.close()}});
test("active timers remain visible beyond recent 100 purchases",()=>{const f=fixture();try{const{id}=buy(f.s);f.s.decide(id,"approved",parent.id);action(f.s,id,"start");action(f.s,id,"pause");for(let i=0;i<105;i++)f.s.db.prepare("INSERT INTO redemptions VALUES(?,?,?,?,?,?,?,?)").run(randomUUID(),randomUUID(),"模拟旧兑换",0,"approved",child.id,f.s.time(),f.s.time());assert.ok(f.s.redemptions(child).find(r=>r.id===id)?.timer);assert.ok(f.s.snapshot(child).redemptions.find(r=>r.id===id)?.timer?.canControl);}finally{f.close()}});
test("HTTP routes allow owned child timers but retain parent-only approval",async()=>{const f=fixture();try{const{id}=buy(f.s);const http=new ReadingHTTP(f.s);async function call(path:string,method:string,body:unknown,viewer=child){let status=0,text="";const res={writeHead(code:number){status=code},end(v:string){text=v},headersSent:false};await http.handle({url:"/assistant-api/reading/"+path,method} as never,res as never,viewer,async()=>body);return{status,data:JSON.parse(text)}}assert.equal((await call("redemptions/"+id,"PATCH",{status:"approved"})).status,403);assert.equal((await call("redemptions/"+id,"PATCH",{status:"approved"},parent)).status,200);assert.equal((await call("redemptions/"+id+"/timer","POST",{action:"start",version:0,requestId:randomUUID()},other)).status,403);assert.equal((await call("redemptions/"+id+"/timer","POST",{action:"start",version:0,requestId:randomUUID()})).status,200);const list=await call("reward-timers","GET",{});assert.equal(list.data.items[0].timer.state,"running");}finally{f.close()}});
test("countdown display respects server deadline, rounds up, and never shows negative time",()=>{const t={state:"running" as const,durationMinutes:20,remainingMs:1200000,observedAt:"2026-12-12T00:00:00Z",endsAt:"2026-12-12T00:20:00Z",version:1,canControl:true};assert.equal(timerClock(rewardTimerRemaining(t,Date.parse(t.endsAt)-1)),"00:01");assert.equal(timerClock(rewardTimerRemaining(t,Date.parse(t.endsAt)+1000)),"00:00");assert.equal(timerClock(3600000),"1:00:00");assert.equal(rewardTimerRemaining({...t,state:"paused"},Date.parse(t.endsAt)+999999),1200000)});

test("a parent completes all 60 minutes with 55:46 left, without another charge or refund",()=>{
 const f=fixture();
 try{
  const {id,reward}=buy(f.s,60);
  f.s.decide(id,"approved",parent.id);
  action(f.s,id,"start");
  f.advance(254000);
  const before=f.s.shop.timers.view(id,parent)!;
  assert.equal(timerClock(before.remainingMs),"55:46");
  assert.ok(before.canFinish);
  assert.ok(!f.s.shop.timers.view(id,child)?.canFinish);
  const request={requestId:randomUUID(),action:"finish",version:before.version};
  assert.throws(()=>f.s.shop.timers.change(id,request,child),/只有家长/);
  assert.throws(()=>f.s.shop.timers.change(id,{...request,version:0},parent),/其他页面/);
  assert.equal(f.s.shop.timers.change(id,request,parent).timer?.state,"finished");
  f.restart();
  const saved=f.s.shop.timers.change(id,request,parent).timer!;
  assert.equal(saved.remainingMs,0);assert.equal(saved.durationMinutes,60);
  assert.equal(saved.endsAt,null);assert.ok(saved.finishedByParent);assert.ok(!saved.canFinish);
  assert.equal(f.s.redemptions(child)[0].status,"fulfilled");
  assert.equal(f.s.shop.reward(reward.id).usage.monthCount,1);
  assert.throws(()=>action(f.s,id,"resume"),/已用完/);
  assert.throws(()=>action(f.s,id,"finish",parent),/已用完/);
  assert.throws(()=>f.s.decide(id,"rejected",parent.id),/状态已变化/);
  assert.equal(f.s.balance(),98);
 }finally{f.close();}
});
test("full-use recording supports pending, approved and paused purchases independently",()=>{
 const f=fixture();
 try{
  for(const state of ["waiting","ready","paused"]){
   const {id}=buy(f.s,30,{useDays:2});
   if(state!=="waiting")f.s.decide(id,"approved",parent.id);
   if(state==="paused"){action(f.s,id,"start");f.advance(300000);action(f.s,id,"pause");}
   const saved=action(f.s,id,"finish",parent);
   assert.equal(saved.remainingMs,0);assert.equal(saved.durationMinutes,30);
   assert.equal(f.s.redemptions()[0].useUntil,"2026-12-13");
   assert.equal(f.s.redemptions()[0].status,"fulfilled");
  }
  const free=buy(f.s,15,{monthlyFreeCount:1,monthLimit:2});
  action(f.s,free.id,"finish",parent);
  assert.equal(f.s.shop.reward(free.reward.id).usage.monthFreeCount,1);
  const cancelled=buy(f.s);f.s.decide(cancelled.id,"rejected",parent.id);
  assert.throws(()=>action(f.s,cancelled.id,"finish",parent));
  const expired=buy(f.s,15,{useDays:1});f.s.decide(expired.id,"approved",parent.id);
  f.advance(2*86400000);
  assert.throws(()=>action(f.s,expired.id,"finish",parent));
  assert.equal(f.s.balance(),94);
 }finally{f.close();}
});

test("timed repeat checks current state under the debit lock and replays only one purchase",()=>{
 const f=fixture();
 try{
  const {id,reward}=buy(f.s,60);
  const repeat=(repeatOf?:string,requestId=randomUUID())=>f.s.redeem(requestId,reward.id,child,{revision:reward.revision,repeatOf});
  const stale=()=>assert.throws(()=>repeat(),/本次没有扣/);
  stale();
  f.s.decide(id,"approved",parent.id);
  assert.throws(()=>repeat(id+":waiting"),/本次没有扣/);
  action(f.s,id,"start");stale();
  action(f.s,id,"pause");stale();
  action(f.s,id,"resume");f.advance(3600000);
  assert.throws(()=>repeat(id+":running"),/本次没有扣/);
  stale();assert.equal(f.s.balance(),98);
  const receipt=readingLedgerPage(f.s,{page:1}).items[0].receipt!;
  assert.equal(receipt.finishedAt,f.s.time());assert.equal(receipt.timerState,"finished");
  const confirmed=repeatPurchase(f.s.redemptions(),reward.id,f.s.now())!.confirmation;
  const second=randomUUID();
  repeat(confirmed,second);repeat(confirmed,second);
  assert.throws(()=>repeat(confirmed),/本次没有扣/);
  assert.equal(f.s.balance(),96);assert.equal(f.s.shop.reward(reward.id).usage.monthCount,2);
 }finally{f.close();}
});

test("today uses the Shanghai completion day, even across midnight and older than 100 purchases",()=>{
 const f=fixture();
 try{
  const {id,reward}=buy(f.s,60);
  f.advance(13.5*3600000);f.s.decide(id,"approved",parent.id);action(f.s,id,"start");
  f.advance(3600000);
  for(let i=0;i<101;i++)f.s.db.prepare("INSERT INTO redemptions VALUES(?,?,?,?,?,?,?,?)").run(randomUUID(),randomUUID(),"其他兑换",0,"fulfilled",child.id,f.s.time(),f.s.time());
  assert.equal(repeatPurchase(f.s.redemptions(),reward.id,f.s.now())?.record.id,id);
  assert.throws(()=>f.s.redeem(randomUUID(),reward.id,child),/本次没有扣/);
  f.advance(23.5*3600000);
  const next=randomUUID();f.s.redeem(next,reward.id,child);
  action(f.s,next,"finish",parent);
  const latest=readingLedgerPage(f.s,{page:1}).items[0];
  assert.equal(latest.receipt?.finishedAt,f.s.time());assert.equal(latest.receipt?.finishedByParent,true);
  assert.throws(()=>f.s.redeem(randomUUID(),reward.id,child),/本次没有扣/);
 }finally{f.close();}
});

test("refund receipts link by purchase across pages without exposing keys or merging identical titles",()=>{
 const f=fixture();
 try{
  const {id,reward}=buy(f.s,20);const first=f.s.time();
  for(let i=0;i<10;i++)f.s.award("other"+i,f.s.today(),1,"其他记录","test",parent.id);
  f.advance(53000);f.s.decide(id,"rejected",parent.id);
  const refunded=f.s.time();
  f.advance(1000);const next=randomUUID();f.s.redeem(next,reward.id,child);
  const items=readingLedgerPage(f.s,{page:1}).items;
  assert.equal(items[0].receipt?.refundedAt,undefined);
  assert.equal(items[1].receipt?.appliedAt,first);assert.equal(items[1].createdAt,refunded);
  assert.equal(items[1].receipt?.refundedPoints,2);assert.equal(items[1].receipt?.status,"rejected");
  assert.deepEqual(readingLedgerPage(f.s,{page:2}).items.find(x=>x.kind==="redeem")?.receipt,items[1].receipt);
  assert(!JSON.stringify(items).includes(id));
  assert(!items[1].receipt?.duplicateCorrection);
  f.s.audit("maintenance","reward:duplicate-finish-reversed",id);
  const corrected=readingLedgerPage(f.s,{page:1}).items;
  assert.equal(corrected[1].receipt?.duplicateCorrection,true);
  assert(!corrected[0].receipt?.duplicateCorrection);
  assert.equal(f.s.balance(),108);
 }finally{f.close();}
});
