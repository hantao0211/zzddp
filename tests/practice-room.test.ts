import { paperKey, paperMarks } from "../src/domain/practice-mark-layout";
import { strict as assert } from "node:assert";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { HomeworkStore } from "../src/server/homework/store";
import { ReadingStore } from "../src/server/reading/store";
import { saveStudentProfile } from "../src/server/reading/student-profile";
import { PracticeStore } from "../src/server/practice/store";
import { PracticeRooms } from "../src/server/practice/rooms";
import { agreeOnMark } from "../src/server/practice/worker";
import type { PracticePaper,PracticeAnswer } from "../src/domain/practice";
import { practiceDocument } from "../src/server/practice/document";
import { paperMark } from "../src/domain/practice-code";
import { readCode } from "../src/services/practice-scan";
import { createAssistantServer } from "../src/server/assistant/server";
import { AssistantStore } from "../src/server/assistant/store";
import { roomRoot } from "../src/domain/practice-room";

const parent={id:randomUUID(),username:"demo",name:"家长",role:"parent" as const};
const child={...parent,role:"child" as const};
const cfg={name:"模拟托班",starts:"2026-12-01",ends:"2026-12-31",subjects:["数学"],answers:true,upload:true};
const paper:PracticePaper={title:"模拟题单",subject:"数学",questions:[1,2,3].map(n=>({id:"q"+n,question:"求和 "+n,answer:"secret"+n,explanation:"解法",estimatedMinutes:5,knowledgePoint:"加法",sourceMistakeIds:["private-source"]}))};
async function setup(){
 const dir=mkdtempSync(join(tmpdir(),"xb-room-"));
 let now=Date.parse("2026-12-12T10:00:00+08:00");
 const homework=new HomeworkStore(join(dir,"hw"),()=>now),reading=new ReadingStore(join(dir,"read"),()=>now);
 saveStudentProfile(reading,{grade:4,semester:1,region:"测试",school:"测试学校"},parent.id);
 const store=new PracticeStore(homework,reading);
 homework.db.prepare("INSERT INTO grading_mistakes(id,first_date,last_date,subject,title,page_id,payload) VALUES(?,?,?,?,?,?,?)")
  .run("private-source",store.today(),store.today(),"数学","课堂练习","private-page",JSON.stringify({question:"1+1=?",expectedAnswer:"2",knowledgePoints:["整数加法"]}));
 const rooms=new PracticeRooms(store);
 async function grant(){
   const g=await rooms.manage(parent,{action:"create",...cfg,total:1});
   const invite=rooms.admin(parent).rooms.find(r=>r.id===g.id)!.invite;
   const auth=await rooms.login({invite,password:g.password},"demo");
   return {...auth,invite,password:g.password,id:g.id};
 }
 const g=await grant();
 const state=()=>rooms.state(rooms.identity(g.session));
 const generate=()=>rooms.generate(g.session,{request:randomUUID(),revision:state().revision,subject:"数学",confirmed:true});
 return {dir,rooms,store,homework,reading,grant,g,state,generate,advance:()=>now=Date.parse("2027-01-01T00:00:00+08:00"),
   close:()=>{homework.close();reading.close();rmSync(dir,{recursive:true,force:true});}};
}

test("room quota is reserved once, refunded on failure, charged on verification only and shared with the family",async()=>{
 const f=await setup();try{
  const {rooms,store,g,state}=f;
  const input={subject:"数学",request:randomUUID(),revision:0,confirmed:true};
  const id=rooms.generate(g.session,input);
  for(let n=0;n<100;n++)assert.equal(rooms.generate(g.session,input),id);
  assert.throws(()=>rooms.generate(g.session,{...input,request:randomUUID()}),/刷新/);
  assert.equal(state().reserved,1);assert.equal(state().available,0);
  assert.equal(store.list().length,1);
  const first=store.claim()!;store.fail(first,"模拟中断");
  assert.equal(state().available,1);
  const next=f.generate();store.savePaper(store.claim()!,paper);
  assert.equal(state().available,0);assert.equal(state().reserved,0);
  assert.equal(store.create("数学",child).id,next);
  assert.throws(()=>store.retry(id,parent),/额度/);
  assert.throws(()=>f.generate(),/额度/);
  assert.equal(f.reading.balance(),0);
  rooms.request("quota",g.session,"demo");rooms.request("quota",g.session,"demo");
  const requests=rooms.admin(parent).requests;
  assert.equal(requests.length,1);
  const add={action:"add",id:g.id,amount:2,nonce:randomUUID(),request:requests[0].id};
  await rooms.manage(parent,add);
  await assert.rejects(rooms.manage(parent,add),/刷新/);
  assert.equal(state().available,2);
  assert.throws(()=>rooms.generate(g.session,{...input,request:randomUUID(),revision:state().revision,confirmed:false}),/同科/);
  const extra=f.generate();assert.notEqual(extra,next);
  store.savePaper(store.claim()!,paper);
  assert.equal(state().available,1);
  rooms.submit(g.session,next,{photos:[{name:"test.jpg",image:Buffer.from([255,216,255,1]).toString("base64")}]});
  assert.equal(store.view(next).photos.length,1);
  const gradeState=()=>state().sheets.find(s=>s.id===next)?.state;
  assert.equal(gradeState(),"submitted");
  assert.throws(()=>rooms.submit(g.session,next,{}),/已有答卷/);
  store.fail(store.claim()!,"批改中断");
  assert.equal(gradeState(),"gradingFailed");
  store.db.prepare("UPDATE practice_tasks SET status='graded' WHERE id=?").run(next);
  assert.equal(gradeState(),"review");
  assert.equal(state().available,1);
  assert.equal(store.list().length,3);
 }finally{f.close();}
});

test("independent grants, explicit family shares, permissions, PIN reset and expiry",async()=>{
 const f=await setup();try{
  const {rooms,store,g}=f;
  const other=await f.grant();
  const task=store.create("数学",child);store.savePaper(store.claim()!,paper);
  assert.throws(()=>rooms.access(g.session,task.id),/授权/);
  await rooms.manage(parent,{action:"share",id:g.id,task:task.id,enabled:true});
  assert.equal(rooms.access(g.session,task.id,"answers").item.id,task.id);
  assert.equal(f.state().available,1);
  assert.throws(()=>rooms.access(other.session,task.id),/授权/);
  await rooms.manage(parent,{action:"edit",id:g.id,...cfg,answers:false,upload:false});
  assert.throws(()=>rooms.access(g.session,task.id,"answers"),/授权/);
  assert.throws(()=>rooms.submit(g.session,task.id,{}),/授权/);
  assert.throws(()=>rooms.admin(child),/授权/);
  await assert.rejects(rooms.manage(child,{action:"revoke",id:g.id}),/授权/);
  rooms.request("password",g.invite,"demo");
  const reset=await rooms.manage(parent,{id:g.id,action:"reset",request:rooms.admin(parent).requests[0].id});
  assert.throws(()=>rooms.identity(g.session),/密码/);
  const auth=await rooms.login({invite:g.invite,password:reset.password},"demo");
  await rooms.manage(parent,{action:"revoke",id:other.id});
  assert.throws(()=>rooms.identity(other.session));
  f.advance();assert.throws(()=>rooms.identity(auth.session));
 }finally{f.close();}
});

test("teacher cookie cannot read household data, and worksheet API excludes keys and sources",async()=>{
 const f=await setup();
 const store=new AssistantStore(f.dir);
 const server=createAssistantServer({rooms:f.rooms,origin:"https://localhost",accessHash:"a".repeat(32)+":"+"b".repeat(64),store,ai:()=>{throw Error("no AI");}});
 try{
  const task=f.generate();f.store.savePaper(f.store.claim()!,paper);
  await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  const address=server.address();if(!address||typeof address==="string")throw Error();
  const base="http://127.0.0.1:"+address.port;
  const headers={"x-forwarded-proto":"https",origin:"https://localhost","Content-Type":"application/json",cookie:""};
  const {request}=await import("node:http");
  function call(path:string,value?:unknown){
   return new Promise<{status:number;body:string;cookie?:string;bytes:Buffer;cache?:string;attachment?:string}>((resolve,reject)=>{
    const req=request(base+path,{method:value?"POST":"GET",headers:{...headers,host:"localhost"}},res=>{
      const chunks:Buffer[]=[];res.on("data",c=>chunks.push(c));res.on("end",()=>{
        const bytes=Buffer.concat(chunks);
        resolve({status:res.statusCode!,body:bytes.toString(),bytes,cache:res.headers["cache-control"],cookie:res.headers["set-cookie"]?.[0],attachment:res.headers["content-disposition"]});
      });
    });req.on("error",reject);req.end(value?JSON.stringify(value):undefined);
   });
  }
  assert.equal((await call(roomRoot+"state")).status,401);
  assert.equal((await call(roomRoot+"trial",{})).status,401);
  assert.equal((await call(roomRoot+"items/"+task+"/original?v=1")).status,401);
  const login=await call(roomRoot+"login",{invite:f.g.invite,password:f.g.password});
  assert.equal(login.status,200);assert.match(login.cookie!,/HttpOnly/);
  headers.cookie=login.cookie!.split(";")[0];
  assert.equal((await call("/assistant-api/admin/pending-requests")).status,401);
  assert.equal((await call(roomRoot+"manage")).status,403);
  assert.equal((await call(roomRoot+"manage",{action:"reveal",id:f.g.id})).status,403);
  assert.equal((await call(roomRoot+"quick-link",{id:f.g.id})).status,403);
  assert.equal((await call("/assistant-api/learning/practice/state")).status,401);
  const doc=roomRoot+"items/"+task+"/document";
  const response=await call(doc);
  assert.equal(response.status,200);assert.doesNotMatch(response.body,/secret|private-source|expectedAnswer|explanation|测试学校/);
  assert.match((await call(doc+"?answers=1")).body,/secret1/);
  const trial=JSON.parse((await call(roomRoot+"trial",{})).body);
  assert.equal(trial.id,JSON.parse((await call(roomRoot+"trial",{})).body).id);
  const testDoc=roomRoot+"items/"+trial.id+"/document";
  assert.doesNotMatch((await call(testDoc)).body,/"answer"|"explanation"|private-source/);
  if(existsSync("/usr/bin/weasyprint")){
    for(const key of [false,true]){
      const response=await call(testDoc+"?format=pdf"+(key?"&answers=1":""));
      assert.equal(response.status,200);
      assert.match(decodeURIComponent(response.attachment!),key?/attachment;.*参考答案\.pdf/:/attachment;.*题单\.pdf/);
      assert.equal(response.bytes.subarray(0,5).toString(),"%PDF-");
      const text=execFileSync("pdftotext",["-","-"],{input:response.bytes,encoding:"utf8"}).replace(/\s/g,"");
      assert.ok(text.includes("测试练习")&&text.includes(trial.id.toUpperCase()));
      assert.equal(text.includes("参考答案"),key);
      assert.equal(text.includes("先算36"),key);
    }
  }
  await f.rooms.manage(parent,{action:"edit",...cfg,id:f.g.id,answers:false});
  assert.equal((await call(testDoc+"?answers=1&format=pdf")).status,403);
  assert.equal((await call(doc+"?answers=1")).status,403);
  const original=roomRoot+"items/"+task+"/original?v=1";
  assert.equal((await call(original)).status,403);
  const payload={photos:[{name:"class.jpg",image:Buffer.from([255,216,255,4]).toString("base64")}]};
  assert.equal((await call(roomRoot+"items/"+task+"/submit",payload)).status,200);
  const photo=await call(original);
  assert.equal(photo.status,200);assert.equal(JSON.parse(photo.body).photos[0].image,payload.photos[0].image);
  assert.doesNotMatch(photo.body,/private-source|secret|class.jpg/);
  const pages=await call(original+"&view=pages");
  const id=JSON.parse(photo.body).photos[0].id;
  assert.deepEqual(JSON.parse(pages.body),{photos:[{id}],answers:[]});
  assert.match(pages.cache!,/no-store/);
  const src=original+"&photo="+id;
  for(const suffix of ["","&size=screen","&size=screen&delivery=study"]){
    const page=await call(src+suffix);
    assert.equal(page.status,200);
    assert.match(page.cache!,/no-store/);
    assert.equal(page.bytes.toString("base64"),payload.photos[0].image);
  }
  assert.equal((await call(original+"&photo="+randomUUID())).status,403);
  assert.equal((await call(src.replace("v=1","v=2"))).status,403);
  await f.rooms.manage(parent,{action:"edit",...cfg,id:f.g.id,upload:false});
  assert.equal((await call(src+"&size=screen&delivery=study")).status,403);
  assert.equal((await call(roomRoot+"items/"+task+"/original?v=2")).status,403);
 }finally{server.close();f.close();}
});

test("printed worksheet and answer keys encode distinct IDs readable from pixels",()=>{
 const ids=[randomUUID(),"b270db7c-5f25-4bc9-ba35-6a60ba887bf2","4c7f5066-530d-4a10-a86f-8c0fef1ec24d","1df42e1f-7c42-41fb-adce-3f532c050143"];
 for(const id of ids)for(const answers of [false,true]){
  const {n,d}=paperMark(id,answers),side=n*6;
  const pixels=new Uint8ClampedArray(side*side*4).fill(255);
  for(const m of d.matchAll(/M(\d+) (\d+)h/g))for(let y=0;y<6;y++)for(let x=0;x<6;x++){
   const idx=((Number(m[2])*6+y)*side+Number(m[1])*6+x)*4;pixels.fill(0,idx,idx+3);
  }
  assert.deepEqual(readCode(pixels,side,side),{id,answers});
  const html=practiceDocument(paper,"测试", "2026-12-01",answers,id);
  assert.ok(html.includes(d));assert.ok(html.includes(id.toUpperCase()));
 }
});
test("a blank square cannot identify a worksheet",()=>{
 assert.equal(readCode(new Uint8ClampedArray(200*200*4).fill(255),200,200),undefined);
});
test("place grading marks only on the matching photo with agreeing coordinates",()=>{
 const a:PracticeAnswer={questionId:"a",verdict:"wrong",expectedAnswer:"2",studentAnswer:"1",explanation:"",confidence:"high",mark:{photo:"p",x:80,y:200},evidenceIds:["p"]};
 assert.equal(agreeOnMark(a,a)?.y,200);
 assert.equal(agreeOnMark(a,{...a,mark:{...a.mark!,y:400}}),null);
 assert.equal(agreeOnMark(a,{...a,evidenceIds:[]}),null);
 assert.equal(agreeOnMark(a,{...a,mark:undefined}),null);
});

test("upgrade preserves old practice identifiers, answers, queue order and daily uniqueness",()=>{
 const dir=mkdtempSync(join(tmpdir(),"xb-old-room-"));
 const homework=new HomeworkStore(join(dir,"hw")),reading=new ReadingStore(join(dir,"reading"));
 try{
  homework.db.exec(`CREATE TABLE practice_tasks(id TEXT PRIMARY KEY,date TEXT NOT NULL,subject TEXT NOT NULL,scope TEXT NOT NULL DEFAULT 'curricular',status TEXT NOT NULL,stage TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',profile TEXT NOT NULL,sources TEXT NOT NULL,paper TEXT,result TEXT,attempts INTEGER NOT NULL DEFAULT 0,version INTEGER NOT NULL DEFAULT 0,actor TEXT NOT NULL,reward_day TEXT,rewarded INTEGER,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(date,subject,scope))`);
  const id=randomUUID();
  const add="INSERT INTO practice_tasks(id,date,subject,status,stage,profile,sources,paper,result,actor,created_at,updated_at,rewarded) VALUES(?,?,'数学','graded','grading','{}','[]',?,'{}','demo','','',2)";
  homework.db.prepare(add).run(id,reading.today(),JSON.stringify(paper));
  const old=homework.db.prepare("SELECT * FROM practice_tasks").get();
  const store=new PracticeStore(homework,reading);
  assert.deepEqual({...store.row(id)},{...old,room_slot:""});
  assert.throws(()=>homework.db.prepare(add).run(randomUUID(),reading.today(),JSON.stringify(paper)),/UNIQUE/);
  assert.equal(new PracticeStore(homework,reading).row(id).rewarded,2);
  assert.deepEqual(homework.db.prepare("PRAGMA foreign_key_check").all(),[]);
 }finally{homework.close();reading.close();rmSync(dir,{recursive:true,force:true});}
});

test("failed generation is bounded even when failures refund the room quota",async()=>{
 const f=await setup();try{
  assert.deepEqual(f.rooms.recommend(f.g.session),{subject:"数学"});
  for(let i=0;i<3;i++){f.generate();f.store.fail(f.store.claim()!,"模拟中断");}
  assert.throws(()=>f.generate(),/十分钟/);assert.equal(f.state().available,1);
  assert.throws(()=>f.rooms.generate(f.g.session,{request:randomUUID(),subject:"语文",revision:3,confirmed:true}),/授权/);
 }finally{f.close();}
});

import { PracticeWorker } from "../src/server/practice/worker";
import type { StructuredAI } from "../src/server/ai/provider";
test("a teacher's worksheet follows the family 15-minute worker, marks, retest and reward lifecycle",async()=>{
 const f=await setup();
 try{
  const calls:string[]=[];
  const ai:StructuredAI={async run(task,schema,metadata:any){
   calls.push(task);
   if(task==="generate_practice"){
    assert.equal(metadata.targetMinutes,15);
    assert.equal(metadata.mistakes[0].id,"private-source");
    return schema.parse(paper);
   }
   if(task==="verify_practice")return schema.parse({approved:true,checks:paper.questions.map(q=>({questionId:q.id,correct:true,reason:"模拟核验"}))});
   if(task==="grade_practice")return schema.parse({scopeComplete:true,note:"",answers:paper.questions.map((q,i)=>({
     questionId:q.id,studentAnswer:i?q.answer:"other",expectedAnswer:q.answer,verdict:i?"correct":"wrong",confidence:"high",
     evidenceIds:[metadata.pages[0]],explanation:"模拟解释",mark:{photo:metadata.pages[0],x:100,y:(i+1)*200}
   }))});
   throw Error(task);
  }};
  const worker=new PracticeWorker(f.store,()=>ai);
  const id=f.generate();
  await worker.tick();
  assert.equal(f.store.view(id).status,"ready");
  assert.equal(f.reading.balance(),0);
  f.rooms.submit(f.g.session,id,{photos:[{name:"synthetic.jpg",image:Buffer.from([255,216,255,1]).toString("base64")}]});
  await worker.tick();
  const home=f.store.view(id);
  assert.equal(home.status,"graded");
  assert.equal(home.result!.answers[0].mark?.photo,home.photos[0].id);
  assert.equal(f.state().sheets[0].state,"done");
  assert.equal(f.store.stats("private-source","curricular").wrong,1);
  assert.deepEqual(f.store.candidates().map(c=>c.id),["private-source"]);
  assert.equal(f.store.achievements.state(f.store.today()).completed,1);
  f.store.syncRewards();
  assert.equal(f.reading.balance(),2);
  assert.equal(f.store.rewards.credit(randomUUID(),"英语",f.store.today(),child.id),1);assert.equal(f.reading.balance(),3);
  assert.deepEqual(calls,["generate_practice","verify_practice","grade_practice","grade_practice"]);
 }finally{f.close();}
});

test("only parents can reveal a saved PIN, and encrypted copies are bound to their room",async()=>{
 const f=await setup();try{
  const {rooms,g,store}=f;
  const reveal={action:"reveal",id:g.id};
  assert.equal((await new PracticeRooms(store).manage(parent,reveal)).password,g.password);
  assert.equal(rooms.admin(parent).rooms[0].canRevealPassword,true);
  assert.doesNotMatch(JSON.stringify(rooms.admin(parent).rooms[0]),/"(password|hash|sealed|proof)":/);
  assert.doesNotMatch(JSON.stringify(f.state()),/"(password|hash|sealed|canRevealPassword|invite|proof)":/);
  await assert.rejects(rooms.manage(child,reveal),/授权/);
  const other=await f.grant();
  const select=store.db.prepare("select sealed from room_passwords where room=?");
  const sealed=select.get(g.id)!.sealed as Uint8Array;
  assert.equal(sealed.length,34);
  store.db.prepare("update room_passwords set sealed=? where room=?").run(sealed,other.id);
  await assert.rejects(rooms.manage(parent,{...reveal,id:other.id}),/无法查看/);
  await rooms.manage(parent,{action:"reset",id:g.id,password:"001234"});
  assert.equal((await rooms.manage(parent,reveal)).password,"001234");
  assert.notDeepEqual(select.get(g.id)!.sealed,sealed);
  assert.equal((await rooms.login({invite:g.invite,password:"001234"},"demo")).room.id,g.id);
  await rooms.manage(parent,{action:"revoke",id:g.id});
  assert.equal(select.get(g.id),undefined);
  await assert.rejects(rooms.manage(parent,reveal),/授权/);
 }finally{f.close();}
});

test("existing grants can share a quick link without a PIN reset, and reset invalidates it even for the same PIN",async()=>{
 const f=await setup();try{
  const {rooms,g,store}=f;
  store.db.exec("DELETE FROM room_passwords");
  assert.equal(rooms.admin(parent).rooms[0].canRevealPassword,false);
  await assert.rejects(rooms.manage(parent,{action:"reveal",id:g.id}),/旧授权/);
  assert.throws(()=>rooms.quickLink(child,{id:g.id}),/授权/);
  const proof=rooms.quickLink(parent,{id:g.id}).proof;
  assert.ok(proof);
  assert.equal(rooms.quickLink(parent,{id:g.id}).proof,proof);
  const input={id:g.id,invite:g.invite,proof};
  const auth=await rooms.login(input,"demo");
  assert.equal(auth.room.available,1);
  const other=await f.grant();
  await assert.rejects(rooms.login({...input,id:other.id,invite:other.invite},"demo"),/失效/);
  await assert.rejects(rooms.login({...input,id:other.id},"demo"),/失效/);
  await rooms.manage(parent,{action:"reset",id:g.id,password:g.password});
  assert.throws(()=>rooms.identity(auth.session));
  await assert.rejects(rooms.login(input,"demo"),/失效/);
  const replacement=rooms.quickLink(parent,{id:g.id});
  assert.notEqual(replacement.proof,proof);
  await assert.rejects(rooms.login(input,"demo"),/失效/);
  assert.equal((await rooms.login({...input,...replacement},"demo")).room.id,g.id);
  await rooms.manage(parent,{action:"revoke",id:g.id});
  await assert.rejects(rooms.login({...input,...replacement},"demo"),/授权/);
  const second={id:other.id,invite:other.invite,...rooms.quickLink(parent,{id:other.id})};
  f.advance();
  await assert.rejects(rooms.login(second,"demo"),/到期/);
 }finally{f.close();}
});

test("parents edit total quota without overwriting concurrent additions or removing existing sheets",async()=>{
 const f=await setup();try{
  const {rooms,g,store,state}=f;
  const edit=(total:number,previousTotal:number)=>rooms.manage(parent,{action:"edit",id:g.id,...cfg,total,previousTotal});
  await edit(4,1);assert.equal(state().available,4);
  const task=f.generate();
  await assert.rejects(edit(0,4),/不能低于/);
  await edit(1,4);assert.equal(state().available,0);
  store.savePaper(store.claim()!,paper);
  await assert.rejects(edit(0,1),/不能低于/);
  await rooms.manage(parent,{action:"add",id:g.id,amount:3,nonce:randomUUID()});
  await assert.rejects(edit(2,1),/刷新/);
  await edit(2,4);
  assert.equal(state().available,1);
  assert.equal(rooms.access(g.session,task).item.id,task);
 }finally{f.close();}
});

test("a trial reuses one sheet, grades twice with the worker but never posts a formal attempt or reward",async()=>{
 const f=await setup();
 try{
  const {rooms,g,store,state}=f;
  const row=rooms.identity(g.session);
  await rooms.manage(parent,{action:"edit",id:g.id,...cfg,total:0,previousTotal:1});
  const trial=rooms.trials.open(row);
  for(let n=0;n<100;n++)assert.equal(rooms.trials.open(row).id,trial.id);
  const {paper}=rooms.document(g.session,trial.id,false);
  assert.equal(paper.subject,"数学");
  const other=await f.grant();
  assert.throws(()=>rooms.document(other.session,trial.id,false),/授权/);
  const payload={photos:[{name:"demo.jpg",image:Buffer.from([255,216,255,1]).toString("base64")}]};
  assert.throws(()=>rooms.submit(other.session,trial.id,payload),/授权/);
  assert.throws(()=>rooms.submit(g.session,trial.id,{photos:[...payload.photos,...payload.photos]}),/重复/);
  rooms.submit(g.session,trial.id,payload);
  assert.throws(()=>rooms.submit(g.session,trial.id,payload),/正在批改/);
  let calls=0;
  const ai:StructuredAI={async run(task,schema,metadata:any,images){
   calls++;assert.equal(task,"grade_practice");
   assert.deepEqual(metadata.profile,{});
   assert.ok(!JSON.stringify(metadata).includes("private-source"));
   assert.equal(images?.length,1);
   return schema.parse({scopeComplete:true,note:"",answers:paper.questions.map((q,i)=>({
    questionId:q.id,studentAnswer:i?q.answer:"84",expectedAnswer:q.answer,verdict:i?"correct":"wrong",
    confidence:"high",explanation:"模拟",evidenceIds:[metadata.pages[0]],mark:{photo:metadata.pages[0],x:140,y:200+100*i}
   }))});
  }};
  await new PracticeWorker(store,()=>ai).tick();
  assert.equal(calls,2);
  assert.deepEqual(rooms.trials.view(row)?.results?.map(a=>a.verdict),["wrong","correct","correct"]);
  const original=rooms.original(g.session,trial.id,1);
  assert.equal(original.photos[0].image,payload.photos[0].image);
  assert.equal(original.answers[0].mark?.photo,original.photos[0].id);
  assert.equal(rooms.trials.view(row)?.photoVersion,1);
  assert.ok(!JSON.stringify(rooms.trials.view(row)).includes(payload.photos[0].image));
  assert.throws(()=>rooms.original(other.session,trial.id,1),/授权/);
  assert.throws(()=>rooms.original(g.session,trial.id,2),/刷新/);
  store.db.prepare("UPDATE room_trials SET photos=NULL WHERE id=?").run(trial.id);
  assert.equal(rooms.trials.view(row)?.needsOriginal,true);
  assert.throws(()=>rooms.restore(other.session,trial.id,payload),/授权/);
  assert.throws(()=>rooms.restore(g.session,trial.id,{photos:[{name:"different.jpg",image:Buffer.from([255,216,255,41]).toString("base64")}]}),/不一致/);
  rooms.restore(g.session,trial.id,payload);
  assert.deepEqual(rooms.original(g.session,trial.id,1),original);
  assert.throws(()=>rooms.restore(g.session,trial.id,payload),/无需补回/);
  assert.equal(calls,2);
  assert.throws(()=>rooms.submit(g.session,trial.id,payload),/已有批改/);
  await rooms.manage(parent,{action:"edit",...cfg,id:g.id,answers:false});
  assert.equal(rooms.trials.view(rooms.identity(g.session))?.results?.[0].answer,undefined);
  assert.throws(()=>rooms.document(g.session,trial.id,true),/授权/);
  assert.doesNotMatch(JSON.stringify(rooms.original(g.session,trial.id,1)),/studentAnswer|expectedAnswer|explanation|evidenceIds/);
  assert.equal(state().available,0);assert.equal(state().sheets.length,0);
  assert.equal(store.list().length,0);assert.equal(store.stats("private-source","curricular").attempts,0);
  assert.equal(store.achievements.state(store.today()).completed,0);
  store.syncRewards();assert.equal(f.reading.balance(),0);
  for(const t of ["practice_results","practice_mistakes","practice_history","practice_submissions","practice_photos"])
   assert.equal(store.db.prepare("select count(*) n from "+t).get()?.n,0);
  await rooms.manage(parent,{action:"edit",...cfg,id:g.id,upload:false});
  assert.throws(()=>rooms.submit(g.session,trial.id,payload),/授权/);
 }finally{f.close();}
});

test("trial upload permission is checked again before grading and temporary photos are cleared on failure",async()=>{
 const f=await setup();try{
  const {rooms,g,store}=f;
  const row=rooms.identity(g.session),t=rooms.trials.open(row);
  const payload={photos:[{name:"demo.jpg",image:Buffer.from([255,216,255,2]).toString("base64")}]};
  let calls=0;
  const worker=new PracticeWorker(store,()=>({async run(){calls++;throw Error("mock interruption");}}));
  rooms.submit(g.session,t.id,payload);await worker.tick();
  assert.equal(calls,1);assert.equal(rooms.trials.view(row)?.state,"failed");
  assert.equal(store.db.prepare("SELECT photos FROM room_trials").get()?.photos,null);
  rooms.submit(g.session,t.id,payload);await rooms.manage(parent,{action:"revoke",id:g.id});
  await worker.tick();assert.equal(calls,1);
  assert.equal(store.db.prepare("SELECT * FROM room_trials").get(),undefined);
  assert.equal(f.reading.balance(),0);
 }finally{f.close();}
});

test("sharing a worksheet never shares family or another grant's photos, even with upload permission",async()=>{
 const f=await setup();
 try{
  const {rooms,store,g}=f,other=await f.grant();
  const task=store.create("数学",child);store.savePaper(store.claim()!,paper);
  for(const grant of [g,other])await rooms.manage(parent,{action:"share",id:grant.id,task:task.id,enabled:true});
  const upload={photos:[{name:"private.jpg",image:Buffer.from([255,216,255,10]).toString("base64")}]};
  rooms.submit(g.session,task.id,upload);
  assert.equal(f.state().sheets[0].photoVersion,1);
  assert.equal(rooms.state(rooms.identity(other.session)).sheets[0].photoVersion,undefined);
  assert.throws(()=>rooms.original(other.session,task.id,1),/授权/);
  const page=rooms.original(g.session,task.id,1,true).photos[0].id;
  assert.throws(()=>rooms.originalPage(other.session,task.id,1,page),/授权/);
  store.fail(store.claim()!,"失败");
  store.submit(task.id,{photos:[{name:"family.jpg",image:Buffer.from([255,216,255,11]).toString("base64")}]},child);
  assert.equal(f.state().sheets[0].photoVersion,undefined);
  for(const version of [1,2]){
    assert.throws(()=>rooms.original(g.session,task.id,version),/授权/);
    assert.throws(()=>rooms.originalPage(g.session,task.id,version,page),/授权/);
  }
 }finally{f.close();}
});

test("parent reminders count open applications only, including older redemptions, and exclude expired grants",async()=>{
 const f=await setup();try{
  const {rooms,g,reading}=f,now=reading.time();
  assert.throws(()=>rooms.pendingRequests(child),/授权/);
  rooms.request("quota",g.session,"demo");rooms.request("quota",g.session,"demo");
  rooms.request("password",g.invite,"demo");
  const insert=reading.db.prepare("INSERT INTO redemptions VALUES(?,?,?,?,?,?,?,?)");
  insert.run("waiting","reward","玩游戏",2,"pending","demo",now,now);
  for(let i=0;i<101;i++)insert.run(randomUUID(),"reward","已兑换",2,"fulfilled","demo",now,now);
  reading.db.prepare("INSERT INTO wishes(id,title,description,actor_id,status,created_at,updated_at) VALUES('w','书','','demo','pending',?,?)").run(now,now);
  reading.db.prepare("INSERT INTO activity_claims VALUES('a','running','day','{}','pending','demo',?)").run(now);
  assert.deepEqual(rooms.pendingRequests(parent),{quota:1,password:1,shop:1,wishes:1,activities:1});
  assert.ok(reading.redemptions(parent).some(r=>r.id==="waiting"));
  const quota=rooms.admin(parent).requests.find(q=>q.kind==="quota")!;
  await rooms.manage(parent,{action:"deny",id:g.id,request:quota.id});
  reading.db.exec("UPDATE redemptions SET status='cancelled' WHERE id='waiting'; UPDATE wishes SET status='rejected'; UPDATE activity_claims SET status='approved'");
  assert.deepEqual(rooms.pendingRequests(parent),{quota:0,password:1,shop:0,wishes:0,activities:0});
  f.advance();
  assert.deepEqual(rooms.pendingRequests(parent),{quota:0,password:0,shop:0,wishes:0,activities:0});
 }finally{f.close();}
});

test("room and family share first and later rates, a daily cap and one receipt per sheet",async()=>{
 const f=await setup();try{
  const {store,reading}=f;
  reading.db.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('practice_reward_rules',?)").run(JSON.stringify({dailyPoints:4}));
  assert.equal(f.state().dailyPoints,4);
  const roomId=f.generate(),homeId=randomUUID();
  assert.equal(store.rewards.credit(homeId,"语文",store.today(),child.id),2);
  assert.equal(store.rewards.credit(roomId,"数学",store.today(),"room:"+f.g.id),1);
  assert.equal(store.rewards.credit(roomId,"数学",store.today(),"room:"+f.g.id),1);
  assert.equal(store.rewards.credit(randomUUID(),"英语",store.today(),child.id),1);
  assert.equal(store.rewards.credit(randomUUID(),"数学",store.today(),"room:"+f.g.id),0);
  assert.equal(reading.balance(),4);
  assert.match(practiceDocument(paper,"托班小练习",store.today(),false,roomId,false,f.state().rewardRules),/首份 \+2，之后每份 \+1，每天最多 4 个基础小脚步.*15分钟小练习/);
  assert.doesNotMatch(practiceDocument(paper,"测试练习",store.today(),false,roomId,true,f.state().rewardRules),/每天最多/);
  assert.match(practiceDocument(paper,"托班小练习",store.today(),false,roomId,false,{...f.state().rewardRules!,dailyPoints:0}),/已关闭/);
 }finally{f.close();}
});

test("daily 2/1/5 uses submission day, survives restarts, keeps zero receipts and respects old base awards",async()=>{
 const f=await setup();try{
  const {store,reading}=f;
  assert.deepEqual(f.state().rewardRules,{firstPoints:2,laterPoints:1,dailyPoints:5});
  const day=store.today(),ids=Array.from({length:5},()=>randomUUID());
  for(const [i,amount] of [2,1,1,1,0].entries()){
    assert.equal(store.rewards.next(day),amount);
    assert.equal(store.rewards.credit(ids[i],"数学",day,parent.id),amount);
  }
  assert.equal(reading.balance(),5);
  const reopened=new PracticeStore(f.homework,reading);
  assert.equal(reopened.rewards.credit(ids[4],"数学",day,parent.id),0);
  assert.equal(reopened.rewards.credit(ids[0],"数学",day,parent.id),2);
  assert.equal(reading.balance(),5);
  const prior="2026-12-11";
  reading.award("practice:daily:"+prior,prior,2,"旧奖励","practice",parent.id);
  assert.equal(reopened.rewards.next(prior),1);
  assert.equal(reopened.rewards.credit(randomUUID(),"语文",prior,parent.id),1);
  assert.equal(reopened.rewards.next("2026-12-13"),2);
  assert.equal(reading.balance(),8);
 }finally{f.close();}
});

test("only a formal worksheet can display the current offer; print and answer sheets stay distinct",async()=>{
 const f=await setup();try{
  const {rewardRules,offer}=f.state(),id=randomUUID();
  assert.equal(offer?.points,2);
  assert.match(practiceDocument(paper,"托班小练习",f.store.today(),false,id,false,rewardRules,offer),/打印时预计 2 个小脚步/);
  f.store.rewards.credit(id,"英语",f.store.today(),parent.id);
  assert.equal(f.state().offer?.points,1);
  assert.doesNotMatch(practiceDocument(paper,"托班小练习",f.store.today(),true,id,false,rewardRules,offer),/打印时预计/);
  const trial=practiceDocument(paper,"测试练习",f.store.today(),false,id,true,rewardRules,offer);
  assert.match(trial,/仅供演示/);assert.doesNotMatch(trial,/打印时预计|首份/);
 }finally{f.close();}
});

test("expired unused room papers no longer block a new sheet, but remain charged and cannot accept photos",async()=>{
 const f=await setup();
 try{
  const task=f.generate(),row=f.store.row(task);
  f.store.savePaper(row,paper);
  f.store.db.prepare("UPDATE practice_tasks SET updated_at=? WHERE id=?").run("2026-11-28T16:00:00Z",task);
  assert.equal(f.state().sheets[0].state,"ready");
  f.store.db.prepare("UPDATE practice_tasks SET updated_at=? WHERE id=?").run("2026-11-28T15:59:59Z",task);
  assert.equal(f.state().sheets[0].state,"expired");
  assert.equal(f.state().available,0);
  assert.throws(()=>f.rooms.allowSubmit(f.g.session,task),/过期/);
  assert.throws(()=>f.rooms.document(f.g.session,task,false),/过期/);
  assert.throws(()=>f.rooms.submit(f.g.session,task,{}),/过期/);
 }finally{f.close();}
});

test("parents can renew expired access without resetting the password, quota or submission window",async()=>{
 const f=await setup();
 try{
  const {rooms,g}=f;
  const item=f.generate();
  f.store.savePaper(f.store.row(item),paper);
  f.advance();
  const login=()=>rooms.login({invite:g.invite,password:g.password},"demo");
  await assert.rejects(login);
  await assert.rejects(rooms.manage(parent,{action:"edit",...cfg,id:g.id,ends:"2026-12-30"}));
  await rooms.manage(parent,{action:"edit",...cfg,id:g.id,ends:"2027-01-01"});
  const auth=await login();
  const renewed=rooms.state(rooms.identity(auth.session));
  assert.equal(renewed.ends,"2027-01-01");
  assert.equal(renewed.available,0);
  assert.equal(renewed.sheets[0].state,"expired");
 }finally{f.close();}
});

test("room and family use the same per-blank evidence without exposing solutions or duplicating rewards",async()=>{
 const f=await setup();
 try{
  const draft=structuredClone(paper);
  draft.questions[0].question="补全单个算式：____ + ____ = 7，第一空填3。";
  draft.questions[0].answer="3；4";
  draft.questions[1].question="下面有____项符合要求。①偶数 ②奇数";
  draft.questions[1].answer="1";
  draft.questions[2].question="计算。\n72÷12\n计算过程：\n______\n______";
  draft.questions[2].answer="6";
  let passes=0;
  const ai:StructuredAI={async run(task,schema,metadata:any){
   if(task==="generate_practice")return schema.parse(draft);
   if(task==="verify_practice")return schema.parse({approved:true,checks:draft.questions.map(q=>({questionId:q.id,correct:true,reason:"模拟核验"}))});
   assert.equal(task,"grade_practice");
   passes++;
   assert.deepEqual(metadata.questions.map((q:{singleResponse:boolean})=>q.singleResponse),[false,true,true]);
   const targets=metadata.questions[0].targets;
   assert.deepEqual(targets,[{sub:0,blank:1},{sub:0,blank:2}]);
   assert.ok(!("answer" in metadata.questions[0]));
   const photo=metadata.pages[0];
   const reading={confidence:"high",evidenceIds:[photo],explanation:"模拟依据"};
   return schema.parse({scopeComplete:true,note:"",answers:draft.questions.map((q,i)=>({
    ...reading,questionId:q.id,studentAnswer:q.answer,expectedAnswer:q.answer,verdict:"correct",
    ...(i===0?{parts:targets.map((t:{blank:number})=>({...t,...reading,mark:{photo,x:200*t.blank,y:200},
      studentAnswer:t.blank===1?"3":"9",expectedAnswer:t.blank===1?"3":"4",verdict:t.blank===1?"correct":"wrong"}))}:{})
   }))});
  }};
  const id=f.generate(), worker=new PracticeWorker(f.store,()=>ai);
  await worker.tick();
  f.rooms.submit(f.g.session,id,{photos:[{name:"test.jpg",image:Buffer.from([255,216,255,1]).toString("base64")}]});
  await worker.tick();
  assert.equal(passes,2);
  const home=f.store.view(id);
  assert.equal(home.result!.answers[0].verdict,"wrong");
  assert.equal(home.result!.answers[0].parts?.[1].studentAnswer,"9");
  const original=f.rooms.original(f.g.session,id,1);
  assert.deepEqual(original.answers[0].parts?.map(p=>p.verdict),["correct","wrong"]);
  assert.doesNotMatch(JSON.stringify(original),/studentAnswer|expectedAnswer|explanation|evidenceIds|secret/);
  assert.equal(f.store.stats("private-source","curricular").wrong,1);
  assert.equal(f.reading.balance(),2);
  f.store.reviewAnswer(id,"q1",{verdict:"correct",studentAnswer:"3；4",expectedAnswer:"3；4",reason:"重新核对"},parent);
  assert.equal(f.store.view(id).result!.answers[0].parts,undefined);
  assert.equal(f.reading.balance(),2);
 }finally{f.close();}
});

test("only the submitting room sees the first confirmed blank, with no answer text",async()=>{
 const f=await setup();
 try {
  const id=f.generate();
  f.store.db.prepare("UPDATE practice_tasks SET status='ready',paper=? WHERE id=?").run(JSON.stringify(paper),id);
  f.rooms.submit(f.g.session,id,{photos:[{name:"test.jpg",image:Buffer.from([255,216,255,1]).toString("base64")}]});
  const result={answers:[{questionId:"q2",verdict:"blank",parts:[{sub:1,blank:2,verdict:"blank",expectedAnswer:"private-key"}]}]};
  const save=()=>f.store.db.prepare("UPDATE practice_tasks SET status='graded',result=? WHERE id=?").run(JSON.stringify(result),id);
  save();
  const sheet=f.state().sheets[0];
  assert.equal(sheet.firstBlank,"第2题（1）第2空");
  assert.doesNotMatch(JSON.stringify(sheet),/private-key/);
  result.answers[0].verdict="uncertain";
  result.answers[0].parts.push({sub:1,blank:1,verdict:"uncertain",expectedAnswer:"private-key"});
  save();
  assert.equal(f.state().sheets[0].firstBlank,"第2题（1）第2空");
  assert.equal(f.state().sheets[0].hasUncertain,true);
  assert.equal(f.state().sheets[0].firstReview,"第2题（1）第1空");
  assert.doesNotMatch(JSON.stringify(f.state().sheets[0]),/private-key/);
  result.answers[0].verdict="blank";
  result.answers[0].parts=[{sub:1,blank:1,verdict:"wrong",expectedAnswer:"private-key"},
    {sub:2,blank:1,verdict:"blank",expectedAnswer:"private-key"}];
  save();
  assert.equal(f.state().sheets[0].firstBlank,"第2题第2空");
  assert.equal(f.state().sheets[0].hasUncertain,false);
  assert.equal(f.state().sheets[0].firstReview,undefined);
  f.store.db.prepare("UPDATE practice_submissions SET actor='family' WHERE practice_id=?").run(id);
  assert.equal(f.state().sheets[0].firstBlank,undefined);
 }finally{f.close();}
});

test("two-page submission keeps later marks when one reading misses a question and one blank is unclear",async()=>{
 const f=await setup();
 try {
  const draft=structuredClone(paper);
  draft.questions[1].question="填空：____ + ____ = 10，第一空填4。";
  draft.questions[1].answer="4；6";
  draft.questions[2].question="计算 2+5。";
  draft.questions[2].answer="7";
  const rounds:string[]=[];
  const ai:StructuredAI={async run(task,schema,metadata:any,_images,scope){
   assert.equal(task,"grade_practice");
   rounds.push(scope!.round!);
   const [front,back]=metadata.pages;
   const reading={confidence:"high",evidenceIds:[front],explanation:"示例",verdict:"correct"};
   const answers=[
    {...reading,questionId:"q1",studentAnswer:"1",expectedAnswer:"1"},
    {...reading,questionId:"q2",studentAnswer:"",expectedAnswer:"4；6",parts:[
     {...reading,sub:0,blank:1,studentAnswer:"4",expectedAnswer:"4",
      evidenceIds:[scope!.round==="one"?front:"unrelated"]},
     {...reading,sub:0,blank:2,verdict:"blank",studentAnswer:scope!.round==="one"?"未答题":"",
      expectedAnswer:"",explanation:"猜测忘记了",mark:{photo:front,x:600,y:500}}
    ]},
    {...reading,questionId:"q3",studentAnswer:"7",expectedAnswer:"7",evidenceIds:[back],mark:{photo:back,x:180,y:240}}
   ];
   if(scope!.round==="one")answers.shift();
   return schema.parse({scopeComplete:true,note:"猜测忘记了",answers:answers.reverse()});
  }};
  const id=f.generate();
  f.store.savePaper(f.store.claim()!,draft);
  f.rooms.submit(f.g.session,id,{photos:[1,2].map(n=>({name:n+".jpg",image:Buffer.from([255,216,255,n]).toString("base64")}))});
  await new PracticeWorker(f.store,()=>ai).tick();
  assert.deepEqual(rounds,["one","two"]);
  const view=f.store.view(id);
  assert.equal(view.status,"graded",view.note);
  assert.deepEqual(view.result!.answers.map(a=>a.verdict),["uncertain","uncertain","correct"]);
  assert.equal(view.result!.scopeComplete,false);
  assert.doesNotMatch(JSON.stringify(view.result),/unrelated|忘记/);
  assert.equal(f.reading.balance(),0);
  const sheet=f.state().sheets[0];
  assert.equal(sheet.firstBlank,"第2题第2空");
  assert.equal(sheet.hasUncertain,true);
  const original=f.rooms.original(f.g.session,id,1,true);
  const rows=paperMarks(original.answers);
  assert.deepEqual(rows.map(r=>r.mark?.photo),[undefined,undefined,original.photos[0].id,original.photos[1].id]);
  assert.deepEqual(paperKey(rows).text.filter(t=>t.verdict).map(t=>t.value),["?","?","○","✓"]);
  assert.doesNotMatch(JSON.stringify(original),/expectedAnswer|studentAnswer|secret/);
 }finally{f.close();}
});
