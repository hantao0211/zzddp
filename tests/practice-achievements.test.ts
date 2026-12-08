import {rewardInbox} from "../src/server/practice/reward-inbox";
import assert from "node:assert/strict";
import test from "node:test";
import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {randomUUID} from "node:crypto";
import {Readable} from "node:stream";
import type {IncomingMessage,ServerResponse} from "node:http";
import {ReadingStore} from "../src/server/reading/store";
import {HomeworkStore} from "../src/server/homework/store";
import {PracticeStore} from "../src/server/practice/store";
import {PracticeHTTP} from "../src/server/practice/http";
import type {PracticePaper,PracticeGrade,PracticeSubject} from "../src/domain/practice";
import type {Viewer} from "../src/domain/accounts";
const child:Viewer={id:randomUUID(),username:"synthetic",name:"模拟读者",role:"child"};
function setup(){const dir=mkdtempSync(join(tmpdir(),"practice-achievements-"));let now=Date.parse("2026-12-07T12:00:00+08:00"),index=0;
 const reading=new ReadingStore(join(dir,"reading"),()=>now),homework=new HomeworkStore(join(dir,"homework"),()=>now),store=new PracticeStore(homework,reading);
 function task(correct=5,complete=true){const n=index++,day="2026-12-"+String(7+Math.floor(n/3)).padStart(2,"0");now=Date.parse(day+"T12:00:00+08:00");const subject=(["语文","数学","英语"] as PracticeSubject[])[n%3],id=randomUUID();const paper:PracticePaper={title:"模拟练习",subject,questions:Array.from({length:5},(_,i)=>({id:"q"+i,sourceMistakeIds:["synthetic-source"],knowledgePoint:"模拟知识",question:"模拟题目"+i,answer:"答案",explanation:"依据",estimatedMinutes:3}))};
 homework.db.prepare("INSERT INTO practice_tasks(id,date,subject,scope,status,stage,profile,sources,paper,version,actor,reward_day,created_at,updated_at) VALUES(?,?,?,'curricular','ready','grading','{}','[]',?,1,?,?,?,?)").run(id,day,subject,JSON.stringify(paper),child.id,day,store.time(),store.time());
 const photo=randomUUID();homework.db.prepare("INSERT INTO practice_photos VALUES(?,?,?,?,?,?)").run(photo,id,photo,"synthetic.jpg",4,store.time());
 homework.db.prepare("INSERT INTO practice_submissions VALUES(?,?,?,?,?)").run(id,1,JSON.stringify([photo]),child.id,store.time());
 const answers=paper.questions.map((q,i)=>({questionId:q.id,studentAnswer:"作答",expectedAnswer:"答案",verdict:i<correct?"correct" as const:"wrong" as const,confidence:"high" as const,explanation:"模拟依据",evidenceIds:[photo]}));store.saveGrade(store.row(id),{scopeComplete:complete,note:"",answers});return id;
 }
 return{dir,reading,homework,store,task,now:(day:string)=>now=Date.parse(day+"T12:00:00+08:00"),close(){homework.close();reading.close();rmSync(dir,{recursive:true,force:true});}};
}
test("practice rewards share a daily base cap across subjects and preserve old awards",()=>{const f=setup();try{
 const a=f.task(),b=f.task(),c=f.task();assert.equal(f.reading.balance(),2);assert.equal(f.store.view(a).rewarded,2);assert.equal(f.store.view(b).rewarded,0);assert.equal(f.store.view(c).rewarded,0);assert.equal(f.store.rewards.eligible("英语",f.store.today()),false);assert.equal(f.store.rewards.credit(a,"语文",f.store.today(),child.id),2);
 f.task();assert.equal(f.reading.balance(),4);
 f.now("2026-12-09");f.reading.award("practice:数学:2026-12-09",f.store.today(),2,"旧科目奖励","practice",child.id);f.reading.award("practice:英语:2026-12-09",f.store.today(),2,"旧科目奖励","practice",child.id);assert.equal(f.store.rewards.credit("new","语文",f.store.today(),child.id),0);assert.equal(f.reading.balance(),8);
 }finally{f.close();}});
test("weekly achievements count sheets across subjects, including wrong answers and zero-point completions",()=>{const f=setup();try{
 for(let i=0;i<4;i++)f.task(0);assert.equal(f.store.achievements.state(f.store.today()).completed,4);assert.equal(f.store.achievements.state(f.store.today()).items[0].eligible,false);
 f.task(0);let day=f.store.today(),state=f.store.achievements.state(day);assert.equal(state.completed,5);assert.equal(state.items[0].eligible,true);assert.equal(state.items[1].eligible,false);
 const balance=f.reading.balance();assert.equal(f.store.achievements.claim({day,target:"completed"},child).pointsAdded,2);assert.equal(f.reading.balance(),balance+2);
 for(let i=0;i<5;i++)f.task(0);day=f.store.today();state=f.store.achievements.state(day);assert.equal(state.completed,10);assert.equal(state.items[1].eligible,true);const before=f.reading.balance();assert.equal(f.store.achievements.claim({day,target:"correct"},child).pointsAdded,5);assert.equal(f.reading.balance(),before+5);
 const reopened=new PracticeStore(f.homework,f.reading);assert.equal(reopened.achievements.claim({day,target:"completed"},child).pointsAdded,0);assert.equal(reopened.achievements.claim({day,target:"correct"},child).pointsAdded,0);
 f.now("2026-12-14");assert.equal(f.store.achievements.state(f.store.today()).completed,0);assert.equal(f.store.achievements.state(day).items.every(i=>i.claimed),true);
 }finally{f.close();}});
test("resubmission across weeks neither duplicates a sheet nor moves its first completion",()=>{const f=setup();try{
 const id=f.task(0),grade=JSON.parse(f.store.row(id).result!) as PracticeGrade;f.now("2026-12-14");f.homework.db.prepare("UPDATE practice_tasks SET version=2 WHERE id=?").run(id);const photos=f.homework.db.prepare("SELECT photos FROM practice_submissions WHERE practice_id=? AND version=1").get(id)!.photos;
 f.homework.db.prepare("INSERT INTO practice_submissions VALUES(?,?,?,?,?)").run(id,2,photos,child.id,f.store.time());f.store.saveGrade(f.store.row(id),{...grade,answers:grade.answers.map(a=>({...a,verdict:"correct"}))});
 assert.equal(f.store.achievements.state("2026-12-07").completed,1);assert.equal(f.store.achievements.state("2026-12-14").completed,0);
 }finally{f.close();}});
test("incomplete sheets wait for completion; parent confirmation counts once and repair days do not add sheets",()=>{const f=setup();try{
 const id=f.task(0,false);assert.equal(f.store.achievements.state(f.store.today()).completed,0);
 f.store.manualComplete(id,"已核对整份完成",{...child,role:"parent"});assert.equal(f.store.achievements.state(f.store.today()).completed,1);
 f.store.manualComplete(id,"重复确认",{...child,role:"parent"});const card=f.reading.wallet.state().practiceRepairCards![0];f.reading.wallet.usePracticeRepair(card.id,{date:"2026-12-06"},{...child,role:"parent"});assert.equal(f.store.achievements.state(f.store.today()).completed,1);
 }finally{f.close();}});
test("claim failure rolls back receipt and ledger and never invokes boost multiplication",()=>{const f=setup();try{
 for(let i=0;i<5;i++)f.task();const day=f.store.today(),balance=f.reading.balance();f.reading.boosts.match=()=>{throw Error("Achievement must not call boost matcher");};
 f.reading.db.exec("CREATE TRIGGER fail_practice_claim BEFORE INSERT ON ledger WHEN NEW.kind='practice_achievement' BEGIN SELECT RAISE(ABORT,'synthetic failure');END;");assert.throws(()=>f.store.achievements.claim({day,target:"completed"},child),/synthetic/);assert.equal(f.reading.balance(),balance);assert.equal(f.reading.db.prepare("SELECT count(*) n FROM practice_achievement_claims").get()!.n,0);
 f.reading.db.exec("DROP TRIGGER fail_practice_claim");assert.equal(f.store.achievements.claim({day,target:"completed"},child).pointsAdded,2);assert.equal(f.reading.balance(),balance+2);
 }finally{f.close();}});
test("practice achievement HTTP validates dates and rejects client-supplied points",async()=>{const f=setup();try{
 const http=new PracticeHTTP(f.store);async function request(path:string,method:string,data?:unknown){let status=0,text="";const req=Readable.from(data?[JSON.stringify(data)]:[]) as IncomingMessage;Object.assign(req,{url:"/assistant-api/learning/practice"+path,method,headers:{"content-type":"application/json"}});const res={writeHead(s:number){status=s;},end(v:string){text=v;}} as ServerResponse;await http.handle(req,res,child);return{status,data:JSON.parse(text)};}
 assert.equal((await request("/achievements?day=2026-12-07","GET")).status,200);assert.equal((await request("/achievements?day=2026-12-31","GET")).status,400);assert.equal((await request("/achievements/claim","POST",{day:f.store.today(),target:"completed",points:999})).status,400);
 }finally{f.close();}});

test("reward inbox distinguishes claimable items, reviews and historical books, then advances one tier",()=>{const f=setup();try{
 const old=f.reading.addBook({title:"Imported history",totalPages:600,shelfStatus:"finished"},child.id);
 const book=f.reading.addBook({title:"Current reading",totalPages:600},child.id);
 f.reading.save({id:randomUUID(),version:0,bookId:book.id,date:f.store.today(),startPage:1,endPage:600,minutes:600,summary:"人物在困难中互相帮助。"},child);
 let inbox=rewardInbox(f.store);assert.equal(inbox.items.some(i=>i.bookId===old.id),false);assert.equal(inbox.items.find(i=>i.bookId===book.id)?.status,"needsReview");assert.equal(inbox.count,3);assert.equal(inbox.items.filter(i=>i.period==="term").length,1);assert.equal(inbox.points,27);
 f.reading.achievements.saveReview(book.id,{revision:0,rating:3.5,reflection:"喜欢人物互相帮助的部分。"},child);inbox=rewardInbox(f.store);assert.equal(inbox.count,4);assert.equal(inbox.points,33);
 const first=inbox.items.find(i=>i.period==="term")!;f.reading.achievements.claim({period:"term",day:f.store.today(),target:15},child);inbox=rewardInbox(f.store);assert.equal(inbox.items.some(i=>i.id===first.id),false);assert.equal(inbox.items.filter(i=>i.period==="term").length,1);assert.match(inbox.items.find(i=>i.period==="term")!.title,/600/);
 f.reading.achievements.claimBook(book.id,child);assert.equal(rewardInbox(f.store).items.some(i=>i.bookId===book.id),false);
 f.now("2026-12-14");assert.equal(rewardInbox(f.store).items.find(i=>i.period==="week")!.day,"2026-12-13");
 for(let i=0;i<10;i++)f.task();assert.equal(rewardInbox(f.store).items.filter(i=>i.kind==="practice").length,1);f.store.achievements.claim({day:f.store.today(),target:"completed"},child);assert.equal(rewardInbox(f.store).items.find(i=>i.kind==="practice")!.points,5);
 }finally{f.close();}});

test("backend task thresholds persist, preserve old receipts, reject reversed tiers and skip disabled first tier",async()=>{const {rewardSettings,saveRewardSettings}=await import('../src/server/reading/reward-settings');const f=setup();try{
 f.task();f.task();const parent={...child,role:'admin' as const};let v=rewardSettings(f.reading);assert.deepEqual(v.practice.weeklyTasks,{first:{goal:5,points:2},second:{goal:10,points:5}});
 saveRewardSettings(f.reading,{...v,practice:{...v.practice,weeklyTasks:{first:{goal:1,points:4},second:{goal:2,points:3}}}},parent);assert.equal(f.store.achievements.claim({day:f.store.today(),target:'completed'},child).pointsAdded,4);
 v=rewardSettings(f.reading);saveRewardSettings(f.reading,{...v,practice:{...v.practice,weeklyTasks:{first:{goal:2,points:8},second:{goal:3,points:5}}}},parent);assert.equal(f.store.achievements.state(f.store.today()).items[0].points,4);assert.equal(f.store.achievements.claim({day:f.store.today(),target:'completed'},child).pointsAdded,0);assert.equal(f.store.achievements.state(f.store.today()).items[1].eligible,false);f.task();assert.equal(f.store.achievements.claim({day:f.store.today(),target:'correct'},child).pointsAdded,5);
 v=rewardSettings(f.reading);assert.throws(()=>saveRewardSettings(f.reading,{...v,practice:{...v.practice,weeklyTasks:{first:{goal:5,points:2},second:{goal:4,points:5}}}},parent));
 f.now('2026-12-14');saveRewardSettings(f.reading,{...v,practice:{...v.practice,weeklyTasks:{first:{goal:1,points:0},second:{goal:2,points:2}}}},parent);assert.equal(f.store.achievements.state(f.store.today()).items[0].eligible,false);
 }finally{f.close();}});
test("old question-rule data upgrades to sheet defaults and old claimed slots cannot be paid again",()=>{const f=setup();try{
 f.reading.db.prepare("INSERT INTO settings VALUES('practice_reward_rules',?)").run(JSON.stringify({completed:{goal:20,points:2},correct:{goal:15,points:1}}));
 f.reading.db.prepare("INSERT INTO practice_achievement_claims VALUES(?,?,?,?,?)").run('practice-achievement:week:2026-12-07:completed',2,child.id,f.reading.time(),'{}');
 const s=f.store.achievements.state(f.store.today());assert.equal(s.items[0].claimed,true);assert.equal(s.items[0].goal,5);assert.equal(s.items[1].goal,10);assert.equal(s.items[1].points,5);assert.equal(f.store.achievements.claim({day:f.store.today(),target:'completed'},child).pointsAdded,0);
 }finally{f.close();}});
