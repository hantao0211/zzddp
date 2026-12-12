// Isolated synthetic timer acceptance server; no production database, credentials or AI.
import {createServer} from "node:http";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {ReadingStore} from "../../src/server/reading/store";
import {ReadingHTTP} from "../../src/server/reading/http";
import type {Viewer} from "../../src/domain/accounts";
const dir=process.env.REWARD_TIMER_QA_DIR||"";
if(!dir.endsWith("/reward-timer-qa"))throw Error("Only synthetic QA directory allowed");
const child:Viewer={id:"20000000-0000-4000-8000-000000000001",username:"child",name:"模拟孩子",role:"child"};
const parent:Viewer={id:"20000000-0000-4000-8000-000000000002",username:"parent",name:"模拟家长",role:"parent"};
let offset=0;const store=new ReadingStore(join(dir,"db"),()=>Date.now()+offset),http=new ReadingHTTP(store);
if(!store.rewards().length){store.award("qa",store.today(),100,"模拟余额","test",parent.id);for(const [title,minutes,cost] of [["模拟游戏20分钟",20,1],["模拟游戏30分钟",30,3],["模拟游戏一小时",60,7],["模拟普通奖励",null,5]] as const){const reward=store.saveReward({title,cost,durationMinutes:minutes,ongoing:true,monthLimit:6,monthlyFreeCount:minutes===20?2:0,icon:"game",description:"模拟使用约定，遵守约定时间。"},parent.id);if(minutes){const id=randomUUID();store.redeem(id,reward.id,child);store.decide(id,"approved",parent.id);}}}
const server=createServer(async(req,res)=>{const viewer=req.headers.cookie?.includes("qa-role=parent")?parent:child;
const body=async()=>{const chunks:Buffer[]=[];for await(const c of req)chunks.push(Buffer.from(c));return JSON.parse(Buffer.concat(chunks).toString()||"{}");};
if(req.url==="/qa/role"){const v=await body();res.setHeader("Set-Cookie",`qa-role=${v.role==="parent"?"parent":"child"}; Path=/; SameSite=Strict`);res.end("{}");return;}
if(req.url==="/qa/advance"){offset+=(await body()).milliseconds;res.end("{}");return;}
if(req.url?.startsWith("/assistant-api/reading/")){await http.handle(req,res,viewer,body);return;}
const pathname=new URL(req.url!,"http://localhost").pathname;const file=pathname==="/qa.js"?"qa.js":pathname==="/qa.css"?"qa.css":"index.html";res.setHeader("Content-Type",file.endsWith("js")?"text/javascript":file.endsWith("css")?"text/css":"text/html; charset=utf-8");res.end(readFileSync(join(dir,file)));});server.listen(24165,"127.0.0.1");
