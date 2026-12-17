import test from "node:test";
import {strict as assert} from "node:assert";
import {originalKey,RoomPaperCache} from "../src/services/room-paper-cache";
import type {RoomPaperView,RoomSheet,TeacherRoom} from "../src/domain/practice-room";

const paper=(n:number,size=12):RoomPaperView=>({photos:Array.from({length:n},(_,i)=>({id:String(i),image:"a".repeat(size)})),answers:[]});
const sheet:RoomSheet={id:"one",title:"测试",state:"done",subject:"数学",date:"2026-12-15",photoVersion:1};
const room:TeacherRoom={id:"teacher",name:"模拟",starts:"2026-12-01",ends:"2027-01-01",subjects:["数学"],answers:true,upload:true,total:12,available:1,reserved:0,pending:null,sheets:[sheet],revision:1};
const key=originalKey(room,sheet);

test("ten photos fit, reading refreshes recency and eviction drops whole sheets",async()=>{
 const cache=new RoomPaperCache();
 const read=(id:string,n:number)=>cache.read(id,async()=>paper(n));
 const first=await read("a",3),second=await read("b",3);
 await read("c",3);await read("d",1);
 assert.equal(await read("a",3),first);
 await read("e",1);
 assert.equal(await read("a",3),first);
 assert.notEqual(await read("b",3),second);
});

test("byte budget applies even below ten photos and oversized entries do not evict others",async()=>{
 const cache=new RoomPaperCache();
 const read=(id:string,mb:number)=>cache.read(id,async()=>paper(1,mb*1024*1024));
 const a=await read("a",6);
 assert.notEqual(await read("b",11),await read("b",11));
 assert.equal(await read("a",6),a);
 await read("c",5);
 assert.notEqual(await read("a",6),a);
});

test("coalesce reads, retry errors, never repopulate after logout",async()=>{
 const cache=new RoomPaperCache();
 let resolve!:(p:RoomPaperView)=>void;
 const first=cache.read(key,()=>new Promise(done=>{resolve=done;}));
 const joined=cache.read(key,async()=>assert.fail());
 cache.clear();resolve(paper(1));assert.equal(await first,await joined);
 await assert.rejects(cache.read(key,async()=>{throw Error("offline")}));
 const next=await cache.read(key,async()=>paper(1));assert.notEqual(next,await first);
});

test("permission changes, different submissions, grading, unsharing and expiry invalidate originals",async t=>{
 t.mock.timers.enable({apis:["Date"],now:1000});
 const cache=new RoomPaperCache(),read=()=>cache.read(key,async()=>paper(1));
 const a=await read();cache.sync(room);assert.equal(await read(),a);
 t.mock.timers.tick(300000);assert.notEqual(await read(),a);
 for(const patch of [{revision:2},{id:"elsewhere"},{upload:false},{sheets:[]},{sheets:[{...sheet,photoVersion:2}]},{sheets:[{...sheet,state:"review" as const}]}]){
  const b=await read();cache.sync({...room,...patch});assert.notEqual(await read(),b);
 }
 const b=await read();cache.sync({...room,sheets:[],trial:sheet});assert.equal(await read(),b);
});
