import {repeatedAnswers} from "../src/server/practice/answer-diversity";
import { inkDetailSheet } from "../src/server/practice/exam-ink-detail";
import { practiceHistoryState } from "../src/server/practice/history";

import { inflateSync } from "node:zlib";
import { questionFromParts, assembleReadings, cropGeometry } from "../src/server/practice/exam-local-reading";
import { examDateLabel } from "../src/domain/exam-date";
import { LearnedMemories } from "../src/server/homework/memory";
import { checkRereadEvidence, examReadingChecks } from "../src/domain/assessment";
import assert from "node:assert/strict";
import test from "node:test";
import { AIRecoveryError, AIServiceError } from "../src/server/ai/provider";
import {inferLearningScope,emptyRetestStats,practiceWeight,PracticePaperSchema} from "../src/domain/practice";
test("course scope requires explicit evidence and keeps ambiguous tasks out of both pools",()=>{assert.equal(inferLearningScope("课外英语练习"),"extracurricular");assert.equal(inferLearningScope("课堂练习"),"curricular");assert.equal(inferLearningScope("英语U7练习"),"unknown");assert.equal(inferLearningScope("课内外综合练习"),"unknown");assert.equal(inferLearningScope("课内和课外"),"unknown");});
test("practice weighting balances repeated errors, spaced review and successful retests",()=>{const candidate={occurrences:1,lastDate:"2026-11-22",stats:emptyRetestStats()},today="2026-11-23",base=practiceWeight(candidate,today);assert.ok(practiceWeight({...candidate,occurrences:5},today)>base);assert.ok(practiceWeight({...candidate,lastDate:"2026-10-01"},today)>base);assert.ok(practiceWeight({...candidate,stats:{...candidate.stats,attempts:4,correct:4,consecutivePasses:2}},today)<base);});
test("practice papers enforce a short actual workload rather than a fixed question count",()=>{const q={id:"q",sourceMistakeIds:["m"],knowledgePoint:"模拟",question:"模拟完整题目",answer:"答案",explanation:"依据",estimatedMinutes:5};assert.equal(PracticePaperSchema.safeParse({title:"模拟练习",subject:"数学",questions:[q,q,q]}).success,true);assert.equal(PracticePaperSchema.safeParse({title:"太长",subject:"数学",questions:Array(8).fill(q)}).success,false);});

import {mkdtempSync,rmSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {DailyReportSchema, UploadInputSchema} from "../src/domain/homework";
import {HomeworkStore} from "../src/server/homework/store";
import { HomeworkHTTP } from "../src/server/homework/http";
import {ReadingStore} from "../src/server/reading/store";
import {studentProfile,saveStudentProfile} from "../src/server/reading/student-profile";
import {PracticeStore} from "../src/server/practice/store";
import {submitFamilyPages} from "../src/server/practice/answer-pages";
import {PracticeWorker,reconcilePractice} from "../src/server/practice/worker";
import { formatPracticeQuestionText } from "../src/domain/practice-question-text";
import { handwritingLayout } from "../src/domain/practice-handwriting";
import {practiceDocument} from "../src/server/practice/document";
import type {PracticePaper,PracticeGrade} from "../src/domain/practice";
import type {StructuredAI} from "../src/server/ai/provider";
import type {Viewer} from "../src/domain/accounts";
import {HomeworkExecution} from "../src/server/homework/execution";
const child:Viewer={id:randomUUID(),username:"child",name:"模拟孩子",role:"child"},parent:Viewer={id:randomUUID(),username:"parent",name:"模拟家长",role:"parent"};
function setup(){const dir=mkdtempSync(join(tmpdir(),"practice-test-"));let now=Date.parse("2026-11-23T10:00:00+08:00");const homework=new HomeworkStore(join(dir,"learning"),()=>now),reading=new ReadingStore(join(dir,"reading"),()=>now);saveStudentProfile(reading,{grade:4,semester:2,region:"模拟地区",school:"模拟学校"},parent.id);const store=new PracticeStore(homework,reading);const seed=(subject="数学",title="课堂练习",id: string=randomUUID())=>{const q={id,kind:"objective",label:"第1题",question:"1+1等于几？",studentAnswer:"3",expectedAnswer:"2",verdict:"wrong",confidence:"high",explanation:"1加1等于2。",knowledgePoints:["整数加法"],cause:"计算错误",causeExplanation:"可能需要重新核对计算。",nextStep:"再算一次。",evidence:[{fileId:"synthetic-page",page:1,excerpt:"模拟"}],sourcePartLabels:[],verification:"agreed"};homework.db.prepare("INSERT INTO grading_mistakes(id,first_date,last_date,subject,title,page_id,payload) VALUES(?,?,?,?,?,?,?)").run(id,reading.today(),reading.today(),subject,title,"synthetic-page",JSON.stringify(q));return id;};return{dir,homework,reading,store,seed,time:(day:string)=>now=Date.parse(day+"T10:00:00+08:00"),close(){homework.close();reading.close();rmSync(dir,{recursive:true,force:true});}};}
test("practice history filters before pagination, covers older sheets and retains open details",()=>{
 const f=setup();
 try {
   const insert=f.store.db.prepare(`INSERT INTO practice_tasks
     (id,date,subject,status,stage,profile,sources,paper,actor,created_at,updated_at)
     VALUES (?,?,'数学',?,'generation','{"grade":4,"semester":2}','[]','{"questions":[]}',?,?,?)`);
   const ids=Array.from({length:68},(_,i)=>{
     const day=new Date(Date.parse(f.store.today())-i*86400000).toISOString().slice(0,10);
     const id=randomUUID();
     insert.run(id,day,i%2===1&&i<14||i===67?"ready":"graded",child.id,day,day);
     return id;
   });
   function read(query:string) {
     const state=practiceHistoryState(f.store,new URLSearchParams(query));
     assert.ok(state.history);
     return {...state,history:state.history};
   }
   assert.equal(practiceHistoryState(f.store,new URLSearchParams()).items.length,60);
   const first=read("page=1");
   assert.equal(first.history.pages,12);
   assert.equal(first.history.total,67);
   assert.equal(first.history.ready,7);
   assert.equal(first.history.hasExpired,true);
   assert.deepEqual(first.items.map(i=>i.id),[1,3,5,7,9,11].map(i=>ids[i]));
   assert.equal(first.history.pinned[0].id,ids[0]);
   const last=read("page=999&selected="+ids[5]);
   assert.deepEqual(last.items.map(i=>i.id),[ids[66]]);
   assert.ok(last.history.pinned.some(i=>i.id===ids[5]));
   assert.equal(last.history.page,12);
   assert.equal(last.history.targets.some(i=>i.id===ids[67]),false);
   const all=Array.from({length:12},(_,i)=>read("expired=1&page="+(i+1)).items).flat();
   assert.equal(new Set(all.map(i=>i.id)).size,68);
   assert.equal(all.at(-1)?.status,"expired");
   assert.deepEqual(read("page=2&ready=1&expired=1").items.map(i=>i.id),[ids[13]]);
   f.store.db.prepare("UPDATE practice_tasks SET status='grading' WHERE id=?").run(ids[13]);
   const changed=read("page=2&ready=1&selected="+ids[13]);
   assert.equal(changed.history.page,1);
   assert.ok(changed.history.pinned.some(i=>i.id===ids[13]&&i.status==="grading"));
   f.time("2027-01-01");
   assert.equal(read("page=2&ready=1").history.onlyReady,false);
   assert.equal(read("page=-5").history.page,1);
   assert.equal(f.reading.balance(),0);
 } finally { f.close(); }
});

const jpeg=(n=1)=>Buffer.from([255,216,255,224,n,2,3,4]).toString("base64");

test("homework uploads have a curricular default and an explicit extracurricular choice", () => {
  const f = setup();
  try {
    const date = f.store.today();
    const files = [{ name: "模拟照片.jpg", size: 12, sha256: "a".repeat(64) }];
    const standard = f.homework.begin({ date, kind: "homework", files });
    assert.equal(standard.scopeSource?.scope, "curricular");
    assert.throws(() => f.homework.begin({ date, kind: "homework", files, scope: "extracurricular" }), /已有归属/);
    const extra = f.homework.begin({
      date, kind: "homework", scope: "extracurricular", files: [{ ...files[0], sha256: "b".repeat(64) }],
    });
    assert.equal(extra.scopeSource?.scope, "extracurricular");
    assert.equal(UploadInputSchema.safeParse({ date, kind: "memo", files, scope: "curricular" }).success, false);
    const memo = f.homework.begin({ date, kind: "memo", files });
    const assignments = ["普通练习", "课外拓展", "课内外综合"].map(title => ({
      subject: "数学", title, requirement: title, format: "written", evidence: [{ fileId: "memo", page: 1, excerpt: title }],
    }));
    f.homework.db.prepare("UPDATE uploads SET result=? WHERE id=?")
      .run(JSON.stringify({ date, readable: true, assignments, uncertainties: [] }), memo.id);
    assert.deepEqual(f.homework.scopes.entries(f.homework.upload(memo.id)!).map(source => source.scope), ["curricular", "extracurricular", "unknown"]);
    f.homework.db.prepare("DELETE FROM homework_source_scopes WHERE source_kind='memo-default' AND source_id=?").run(memo.id);
    assert.deepEqual(f.homework.scopes.entries(f.homework.upload(memo.id)!).map(source => source.scope), ["unknown", "extracurricular", "unknown"]);
    assert.equal(f.homework.begin({ date, kind: "memo", files }).id, memo.id);
    assert.equal(f.homework.scopes.entries(f.homework.upload(memo.id)!)[0].scope, "unknown");
  } finally { f.close(); }
});

test("mistakes inherit their exact source, while question edits and other assignments stay independent", () => {
  const f = setup();
  try {
    const date = f.store.today();
    const ids = ["old1", "old2", "old3", "fresh", "neighbor"].map(() => f.seed("数学", "已上传作业"));
    const upload = f.homework.begin({ date, kind: "homework", scope: "extracurricular",
      files: [{ name: "模拟课外.jpg", size: 12, sha256: "b".repeat(64) }] });
    f.homework.setPages(upload.files[0].id, [{ id: "fresh-page", file_id: upload.files[0].id, number: 1 }]);
    const link = f.homework.db.prepare("UPDATE grading_mistakes SET page_id=? WHERE id=?");
    ids.forEach((id, index) => link.run(["old-page", "old-page", "old-page2", "fresh-page", "neighbor-page"][index], id));
    const task = (id: string, title: string, pages: string[]) => ({
      id, title, subject: "数学", requirement: title, format: "written", memoEvidence: [], coverage: "complete",
      evidence: pages.map(fileId => ({ fileId, page: 1, excerpt: "模拟" })), missing: [],
    });
    const report = DailyReportSchema.parse({ date, memoId: null, updatedAt: "", uncertainties: [], unassigned: [],
      tasks: [task("old", "原作业", ["old-page", "old-page2"]), task("neighbor", "课外模拟作业", ["neighbor-page"])] });
    f.homework.db.prepare("INSERT INTO days(date,report) VALUES(?,?)").run(date, JSON.stringify(report));
    const getScopes = () => ids.map(id => f.store.candidates("数学").find(candidate => candidate.id === id)?.scope);
    assert.deepEqual(getScopes(), ["unknown", "unknown", "unknown", "extracurricular", "extracurricular"]);
    assert.deepEqual(f.store.selectSources("数学"), []);
    const source = f.store.candidates().find(item => item.id === ids[0])!.scopeSource!;
    assert.equal(source.title, "原作业");
    const numberOfJobs = f.homework.db.prepare("SELECT count(*) AS n FROM jobs").get();
    f.homework.scopes.set(source, "curricular");
    assert.deepEqual(getScopes(), ["curricular", "curricular", "curricular", "extracurricular", "extracurricular"]);
    f.store.classify(ids[0], "extracurricular", parent);
    assert.deepEqual(getScopes(), ["extracurricular", "curricular", "curricular", "extracurricular", "extracurricular"]);
    const items = new PracticeHTTP(f.store).mistakes("数学", "extracurricular", 0).items;
    const corrected = items.find(item => item.id === ids[0])!;
    assert.equal(corrected.scopeSource, undefined, "Manual classification stays independent of the source assignment");
    assert.deepEqual(corrected.provenance, { kind: "assignment", title: "原作业" });
    assert.equal(corrected.pageId, "old-page");
    assert.deepEqual(items.find(item => item.id === ids[3])?.provenance, { kind: "unmatched", title: undefined });
    assert.deepEqual(new Set(f.store.candidates("数学").filter(c=>c.scope==="curricular").map(c=>c.id)),new Set(ids.slice(1,3)));
    const picks=f.store.selectSources("数学");
    assert.equal(picks.length,1,"with two eligible originals keep one for the next sheet");
    assert.ok(ids.slice(1,3).includes(picks[0].id));
    assert.deepEqual(f.homework.db.prepare("SELECT count(*) AS n FROM jobs").get(), numberOfJobs);
  } finally { f.close(); }
});

test("mistake provenance can recover a unique named assignment from historical grading", () => {
  const f = setup();
  try {
    const id = f.seed("数学", "已上传作业");
    const date = f.store.today();
    const addRun = (runId: string, taskId: string, title: string) => {
      f.homework.db.prepare(`INSERT INTO grading_runs(id,date,primary_page_id,source,active,status,created_at,updated_at)
        VALUES(?,?,?,?,0,'done',?,?)`).run(runId, date, "synthetic-page",
          JSON.stringify({ subject: "数学", assigned: true, title, taskIds: [taskId] }), date, date);
      f.homework.db.prepare("INSERT INTO grading_occurrences VALUES(?,?,?)").run(id, runId, "q1");
    };
    const http = new PracticeHTTP(f.store);
    addRun("old-one", "old-task", "模拟校本练习");
    assert.deepEqual(http.mistakes("数学", undefined, 0).items[0].provenance, { kind: "assignment", title: "模拟校本练习" });
    addRun("old-two", "another-task", "模拟另一项练习");
    assert.deepEqual(http.mistakes("数学", undefined, 0).items[0].provenance, { kind: "unmatched", title: undefined });
  } finally { f.close(); }
});
function fakeAI(mode:"correct"|"wrong"|"uncertain"|"blank"="correct",confidence:"high"|"medium"="high"){const calls:string[]=[];let passes=0;const ai:StructuredAI={async run(task,schema,metadata:any){calls.push(task);if(task==="generate_practice")return schema.parse({title:"模拟15分钟练习",subject:metadata.subject,questions:[1,2,3].map(n=>({id:"q"+n,sourceMistakeIds:[metadata.mistakes[0].id],knowledgePoint:"整数加法",question:`${n}+0等于几？`,answer:String(n),explanation:"加0不变。",estimatedMinutes:5}))});if(task==="verify_practice")return schema.parse({approved:true,checks:metadata.candidate.questions.map((q:any)=>({questionId:q.id,correct:true,reason:"已独立计算。"}))});if(task==="grade_practice"){passes++;return schema.parse({scopeComplete:true,note:"",answers:metadata.questions.map((q:any,i:number)=>({questionId:q.id,studentAnswer:mode==="blank"?"":String(mode==="wrong"&&i===0?8:mode==="uncertain"&&passes%2===0&&i===0?9:i+1),expectedAnswer:String(i+1),verdict:mode==="blank"?"blank":mode==="wrong"&&i===0?"wrong":"correct",confidence,explanation:"模拟解答依据。",evidenceIds:[metadata.pages[0]]}))});}throw Error("Unexpected AI task "+task);}};return{ai,calls};}

test("only classified curricular mistakes can generate; a date and subject own one persistent paper",async()=>{const f=setup();try{const id=f.seed("数学","英语课外拓展"),unknown=f.seed("英语","U7练习");assert.throws(()=>f.store.create("数学",child),/课内错题/);assert.throws(()=>f.store.classify(unknown,"curricular",child),/家长/);f.store.classify(id,"curricular",parent);const paper=f.store.create("数学",child);assert.equal(f.store.create("数学",parent).id,paper.id);assert.equal(f.store.candidates("英语")[0].scope,"unknown");const provider=fakeAI(),worker=new PracticeWorker(f.store,()=>provider.ai);await worker.tick();assert.equal(f.store.view(paper.id).status,"ready");assert.deepEqual(provider.calls,["generate_practice","verify_practice"]);assert.ok(!("answer" in f.store.view(paper.id).paper!.questions[0]));assert.equal(await worker.tick(),false);}finally{f.close();}});
test("actual completed work earns two regardless of correctness, exactly once, and updates retest statistics",async()=>{const f=setup();try{const source=f.seed(),provider=fakeAI("wrong"),worker=new PracticeWorker(f.store,()=>provider.ai),paper=f.store.create("数学",child);await worker.tick();f.store.submit(paper.id,{photos:[{name:"模拟答卷",image:jpeg()}]},child);const version=f.store.row(paper.id).version;f.store.submit(paper.id,{photos:[{name:"换个名字",image:jpeg()}]},child);assert.equal(f.store.row(paper.id).version,version);await worker.tick();assert.equal(f.store.view(paper.id).status,"graded");assert.equal(f.reading.balance(),2);assert.equal(f.store.view(paper.id).rewarded,2);f.store.syncRewards();assert.equal(f.reading.balance(),2);assert.equal(f.reading.snapshot(child).growth.earned,2);const stats=f.store.stats(source,"curricular");assert.equal(stats.attempts,3);assert.equal(stats.correct,2);assert.equal(stats.wrong,1);assert.equal(stats.passRate,67);assert.equal(f.store.candidates().filter(c=>c.origin==="practice").length,0);f.store.submit(paper.id,{photos:[{name:"重传",image:jpeg()}]},child);assert.equal(f.reading.balance(),2);assert.equal(provider.calls.length,4);assert.throws(()=>f.store.submit(paper.id,{photos:[{name:"另一张",image:jpeg(2)}]},child),/已完成批改/);}finally{f.close();}});
test("unclear or blank answers never become wrong retests; parents can confirm real completion without changing verdicts",async()=>{const f=setup();try{const source=f.seed(),provider=fakeAI("uncertain"),worker=new PracticeWorker(f.store,()=>provider.ai),paper=f.store.create("数学",child);await worker.tick();f.store.submit(paper.id,{photos:[{name:"模拟答卷",image:jpeg()}]},child);await worker.tick();assert.equal(f.reading.balance(),0);assert.equal(f.store.view(paper.id).result!.answers[0].verdict,"uncertain");assert.equal(f.store.stats(source,"curricular").attempts,2);assert.equal(f.store.stats(source,"curricular").uncertain,1);assert.throws(()=>f.store.manualComplete(paper.id,"实际完成",child),/家长/);f.store.manualComplete(paper.id,"家长看过完整答卷，实际都写了。",parent);f.store.manualComplete(paper.id,"再次确认",parent);assert.equal(f.reading.balance(),2);assert.equal(f.store.view(paper.id).result!.answers[0].verdict,"uncertain");assert.equal((f.store.db.prepare("SELECT COUNT(*) AS n FROM practice_manual_reviews").get() as any).n,1);}finally{f.close();}});
test("new uploads replace the grading set and preserve history; incomplete attempts do not inflate rates",async()=>{const f=setup();try{const source=f.seed(),blank=fakeAI("blank"),worker=new PracticeWorker(f.store,()=>blank.ai),paper=f.store.create("数学",child);await worker.tick();f.store.submit(paper.id,{photos:[{name:"空白",image:jpeg()}]},child);await worker.tick();assert.equal(f.reading.balance(),0);f.store.submit(paper.id,{photos:[{name:"补齐",image:jpeg(2)}]},child);assert.equal(f.store.currentPhotos(f.store.row(paper.id)).length,1);assert.equal(f.store.photos(paper.id).length,2);const correct=fakeAI(),second=new PracticeWorker(f.store,()=>correct.ai);await second.tick();assert.equal(f.reading.balance(),2);assert.equal(f.store.stats(source,"curricular").attempts,3);assert.equal((f.store.db.prepare("SELECT COUNT(*) AS n FROM practice_history").get() as any).n,2);}finally{f.close();}});
test("different old papers completed on the same day earn first and follow-up rewards, even after restart reconciliation",async()=>{const f=setup();try{f.seed();const provider=fakeAI(),worker=new PracticeWorker(f.store,()=>provider.ai),old=f.store.create("数学",child);await worker.tick();f.time("2026-11-24");const current=f.store.create("数学",child);await worker.tick();f.store.submit(old.id,{photos:[{name:"旧答卷",image:jpeg()}]},child);await worker.tick();assert.equal(f.reading.balance(),2);assert.throws(()=>f.store.submit(current.id,{photos:[{name:"复用同图",image:jpeg()}]},child),/另一份练习/);f.store.submit(current.id,{photos:[{name:"新答卷",image:jpeg(2)}]},child);await worker.tick();assert.equal(f.reading.balance(),3);assert.equal(f.store.view(current.id).rewarded,1);assert.equal(f.store.rewards.credit(old.id,"数学",f.reading.today(),child.id),2);assert.equal(f.reading.balance(),3);}finally{f.close();}});
test("practice question layout restores option and answer lines without flattening existing paragraphs", () => {
  assert.equal(formatPracticeQuestionText("选出正确句子。 A. Option one B. Option two C. Option three 你的答案：______"),
    "选出正确句子。\nA. Option one\nB. Option two\nC. Option three\n你的答案：______");
  assert.equal(formatPracticeQuestionText("读句子。\r\n（1） 第一题 （2） 第二题 作答区： （1） ____ （2） ____"),
    "读句子。\n（1） 第一题\n（2） 第二题\n作答区：\n（1） ____\n（2） ____");
  assert.equal(formatPracticeQuestionText("The first number is 2.5. Mr. A. came to class."), "The first number is 2.5. Mr. A. came to class.");
  assert.equal(formatPracticeQuestionText("题干\n\n另一段"), "题干\n\n另一段");
});

test("the mistake endpoint bounds each page and keeps same-day pages disjoint", async () => {
  const f = setup();
  for (let n = 0; n < 21; n++) f.seed("数学", "课堂练习");
  f.seed("英语", "课堂练习");
  f.seed("数学", "课外拓展");
  const homework = new HomeworkHTTP(f.homework, undefined, new PracticeHTTP(f.store));
  const server = createServer((req, res) => void homework.handle(req, res, parent));
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const endpoint = `http://127.0.0.1:${address.port}/assistant-api/learning/mistakes?subject=数学&scope=curricular`;
    const pages = await Promise.all([0, 10, 20].map(async offset => {
      const response = await fetch(`${endpoint}&limit=10&offset=${offset}`);
      assert.equal(response.status, 200);
      return await response.json() as { total: number; items: { id: string }[] };
    }));
    assert.deepEqual(pages.map(page => page.total), [21, 21, 21]);
    assert.deepEqual(pages.map(page => page.items.length), [10, 10, 1]);
    assert.equal(new Set(pages.flatMap(page => page.items.map(item => item.id))).size, 21);
    const legacy = await fetch(endpoint);
    assert.equal((await legacy.json()).items.length, 21);
    assert.equal((await fetch(endpoint + "&limit=31")).status, 400);
  } finally {
    server.close();
    f.close();
  }
});

test("print documents escape all supplied text and never leak answers in a child question sheet",()=>{const paper:PracticePaper={title:'<script>bad</script>',subject:"数学",questions:[{id:"q",sourceMistakeIds:["m"],knowledgePoint:"加法",question:'1+1？<img onerror="bad">',answer:"SECRET-ANSWER",explanation:"SECRET-SOLUTION",estimatedMinutes:5}]};const plain=practiceDocument(paper,"4年级第2学期","2026-11-23");assert.ok(!plain.includes('<script>'));assert.ok(plain.includes('&lt;img'));assert.ok(!plain.includes("SECRET-ANSWER"));assert.ok(practiceDocument(paper,"模拟阶段","2026-11-23",true).includes("SECRET-ANSWER"));});

test("parent correction preserves original AI result and audit, and a later retest updates the original source chain",async()=>{const f=setup();try{const root=f.seed(),provider=fakeAI("wrong"),worker=new PracticeWorker(f.store,()=>provider.ai),p=f.store.create("数学",child);await worker.tick();f.store.submit(p.id,{photos:[{name:"答卷",image:jpeg()}]},child);await worker.tick();const original=(f.store.db.prepare("SELECT result FROM practice_history WHERE practice_id=?").get(p.id) as any).result;assert.throws(()=>f.store.reviewAnswer(p.id,"q1",{verdict:"correct",studentAnswer:"1",expectedAnswer:"1",reason:"核对"},child),/家长/);f.store.reviewAnswer(p.id,"q1",{verdict:"correct",studentAnswer:"1",expectedAnswer:"1",reason:"家长逐字核对原答卷"},parent);assert.equal((f.store.db.prepare("SELECT result FROM practice_history WHERE practice_id=?").get(p.id) as any).result,original);assert.equal(f.store.stats(root,"curricular").passRate,100);assert.equal(f.reading.balance(),2);assert.equal((f.store.db.prepare("SELECT COUNT(*) AS n FROM practice_manual_reviews").get() as any).n,1);
 f.store.reviewAnswer(p.id,"q1",{verdict:"wrong",studentAnswer:"8",expectedAnswer:"1",reason:"核对更正"},parent);assert.equal(f.store.stats(root,"curricular").wrong,1);
 assert.equal(f.store.db.prepare("SELECT count(*) n FROM practice_mistakes").get()?.n,0);
 f.store.db.prepare("INSERT INTO practice_mistakes VALUES(?,?,?,?,?,?,?,?,?,?,1)").run("legacy",p.id,"q1","数学","curricular","模拟","1","模拟",JSON.stringify([root]),f.store.today());
 assert.deepEqual(f.store.sourceChain(["legacy",root]),["legacy",root]);
 assert.equal(f.store.candidates().some(c=>c.origin==="practice"),false);
 }finally{f.close();}});
test("blank retests remain separate from uncertain and excluded from confirmed pass rates",async()=>{const f=setup();try{const source=f.seed(),ai=fakeAI("blank"),worker=new PracticeWorker(f.store,()=>ai.ai),p=f.store.create("数学",child);await worker.tick();f.store.submit(p.id,{photos:[{name:"空白答卷",image:jpeg()}]},child);await worker.tick();const s=f.store.stats(source,"curricular");assert.equal(s.blank,3);assert.equal(s.uncertain,0);assert.equal(s.passRate,null);assert.equal(s.lastVerdict,"blank");assert.equal(f.reading.balance(),0);}finally{f.close();}});
for(const mode of ["accept","refuse","tamper","mismatch"] as const){
 test("practice repairs only rejected IDs and verifies the assembled sheet: "+mode,async()=>{
  const f=setup();
  try{
   f.seed();const p=f.store.create("数学",child),base=fakeAI();
   let checks=0,repairs=0,scope="",original:PracticePaper;
   const ai:StructuredAI={async run(task,schema,metadata:any,images){
    if(task==="generate_practice"&&!metadata.repair){
     scope=metadata.scopeRule;
     assert.match(scope,/课内的来源错题/);
     assert.match(metadata.currentScope,/仅复习来源/);
     original=await base.ai.run(task,PracticePaperSchema,metadata,[]);
     original.questions[1].question="先算加法，再进行尚未学过的额外运算。";
     return schema.parse(original);
    }
    if(task==="generate_practice"){
     repairs++;
     assert.equal(metadata.scopeRule,scope);
     assert.deepEqual(metadata.repair.map((r:any)=>r.question.id),["q2"]);
     const q=original.questions[1];
     return schema.parse({questions:[{...q,id:mode==="tamper"?"q1":q.id,question:"1+1等于几？",explanation:"两个1相加等于2。"}]});
    }
    assert.equal(task,"verify_practice");
    assert.equal(metadata.scopeRule,scope);
    assert.match(metadata.instructions,/不能额外要求约成最简分数/);
    checks++;
    if(checks===2){
     assert.deepEqual(metadata.candidate.questions[0],original.questions[0]);
     assert.deepEqual(metadata.candidate.questions[2],original.questions[2]);
     assert.equal(metadata.candidate.questions[1].question,"1+1等于几？");
    }
    const pass=checks===2&&mode==="accept";
    const answers=metadata.candidate.questions.map((q:any)=>({
     questionId:mode==="mismatch"?"q1":q.id,correct:q.id!=="q2"||pass,
     reason:"模拟范围检查",issue:"scope",
    }));
    return schema.parse({approved:pass,checks:answers.reverse()});
   }};
   const worker=new PracticeWorker(f.store,()=>ai);
   await worker.tick();
   const view=f.store.view(p.id);
   assert.equal(view.status,mode==="accept"?"ready":"failed",view.note);
   assert.equal(checks,mode==="accept"||mode==="refuse"?2:1);
   assert.equal(repairs,mode==="mismatch"?0:1);
   if(mode==="refuse")assert.match(view.note,/第 2 题超出已确认的学习范围/);
   if(mode!=="accept"){assert.equal(view.paper,null);assert.equal(view.rewardEligible,false);assert.equal(view.rewardPoints,0);}
   assert.equal(f.reading.balance(),0);
  }finally{f.close();}
 });
}

test("pre-fix scope rejection can reuse the second draft once, only on a parent request",async()=>{
 const f=setup();
 try{
  f.seed();const p=f.store.create("数学",child),row=f.store.row(p.id),base=fakeAI();
  const draft=await base.ai.run("generate_practice",PracticePaperSchema,{subject:"数学",mistakes:JSON.parse(row.sources)},[]);
  const cache=f.store.db.prepare("INSERT INTO analysis_cache VALUES(?,?)");
  cache.run("practice-generate-v1:"+p.id+":2",JSON.stringify(draft));
  cache.run("practice-verify-v2:"+p.id+":2:old",JSON.stringify({approved:false,checks:[]}));
  f.store.db.prepare("UPDATE practice_tasks SET status='failed',attempts=2 WHERE id=?").run(p.id);
  const worker=new PracticeWorker(f.store,()=>base.ai);base.calls.length=0;
  assert.equal(await worker.tick(),false);
  assert.equal(f.store.view(p.id).retryAllowed,true);
  assert.throws(()=>f.store.retry(p.id,child),/家长/);
  f.store.retry(p.id,parent);
  assert.throws(()=>f.store.retry(p.id,parent),/上限/);
  await worker.tick();
  assert.deepEqual(base.calls,["verify_practice"]);
  assert.equal(f.store.view(p.id).status,"ready");
  assert.deepEqual(JSON.parse(f.store.row(p.id).paper!),draft);
  assert.equal(f.reading.balance(),0);
  assert.equal(f.store.create("数学",child).id,p.id);
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM analysis_cache WHERE key=?").get("practice-verify-v2:"+p.id+":2:old")!.n,1);
 }finally{f.close();}
});

test("failed generation requires parent retry, remains bounded, and never publishes unverified questions",async()=>{const f=setup();try{f.seed();const good=fakeAI(),bad:StructuredAI={async run(task,schema,metadata,images){if(task==="verify_practice")return schema.parse({approved:false,checks:[]});return good.ai.run(task,schema,metadata,images);}},worker=new PracticeWorker(f.store,()=>bad),p=f.store.create("数学",child);await worker.tick();assert.equal(f.store.view(p.id).status,"failed");assert.equal(f.store.view(p.id).paper,null);assert.equal(await worker.tick(),false);assert.throws(()=>f.store.retry(p.id,child),/家长/);f.store.retry(p.id,parent);await worker.tick();assert.equal(f.store.view(p.id).retryAllowed,true);f.store.retry(p.id,parent);await worker.tick();assert.equal(f.store.view(p.id).retryAllowed,false);assert.throws(()=>f.store.retry(p.id,parent),/上限/);assert.equal(good.calls.length,3);assert.equal(f.reading.balance(),0);}finally{f.close();}});
test("invalid grading is not cached; a parent retry can recover without a new upload",async()=>{const f=setup();try{f.seed();const good=fakeAI();let malformed=true;const ai:StructuredAI={async run(task,schema,metadata,images){const v:any=await good.ai.run(task,schema,metadata,images);if(task==="grade_practice"&&malformed)for(const a of v.answers)a.questionId="invented-"+a.questionId;return v;}},worker=new PracticeWorker(f.store,()=>ai),p=f.store.create("数学",child);await worker.tick();f.store.submit(p.id,{photos:[{name:"答卷",image:jpeg()}]},child);await worker.tick();assert.equal(f.store.view(p.id).status,"failed");malformed=false;f.store.retry(p.id,parent);await worker.tick();assert.equal(f.store.view(p.id).status,"graded");assert.equal(f.reading.balance(),2);assert.equal(f.store.photos(p.id).length,1);}finally{f.close();}});
import {CurriculumStore} from "../src/server/practice/materials";
import {PracticeHTTP} from "../src/server/practice/http";
import {createServer,type IncomingMessage} from "node:http";
import {Readable} from "node:stream";
function materialDraft(scope="curricular"){return{id:randomUUID(),subject:"数学",scope,kind:"textbook",grade:4,semester:2,title:"模拟学校教材",version:"待核对",unit:"第一单元",content:"仅根据提供的范围复习"};}
function incoming(bytes:Buffer){const request=Readable.from([bytes.subarray(0,3),bytes.subarray(3)]) as IncomingMessage;request.headers={"content-length":String(bytes.length),"content-type":"application/octet-stream"};return request;}
test("curriculum saves originals idempotently, indexes only selected pages and respects classification and grade",async()=>{const f=setup();try{const m=new CurriculumStore(f.store),draft=materialDraft(),saved=m.save(draft,parent.id);assert.equal(m.save(draft,parent.id).revision,saved.revision);assert.throws(()=>m.save({...draft,title:"另一标题"},parent.id),/刚被更新/);const id=randomUUID(),bytes=Buffer.from(jpeg(),"base64");m.reserve(saved.id,{id,name:"模拟原件.jpg",bytes:bytes.length});await m.receive(id,incoming(bytes));assert.deepEqual(readFileSync(m.path(id)),bytes);assert.equal(m.file(id).stored,1);const job=m.index(id,{first:1,last:1});assert.equal(m.index(id,{first:1,last:1}).id,job.id);assert.throws(()=>m.index(id,{first:1,last:9}));assert.throws(()=>m.index(id,{first:2,last:2}),/照片只有一页/);assert.equal(m.context("数学",4,2).length,1);m.save({...draft,scope:"extracurricular",revision:saved.revision},parent.id);assert.equal(m.context("数学",4,2).length,0);assert.equal(m.context("数学",3,2).length,0);assert.equal(m.file(id).stored,1);}finally{f.close();}});
test("indexed page corrections retain original text, require a current revision, and do not overwrite other pages",()=>{const f=setup();try{const m=new CurriculumStore(f.store),d=materialDraft(),saved=m.save(d,parent.id),file=randomUUID();m.reserve(d.id,{id:file,name:"模拟.pdf",bytes:10});f.store.db.prepare("INSERT INTO curriculum_pages VALUES(?,?,?,?,?,?)").run(d.id,file,2,"识别原文","第一单元",JSON.stringify(["整数"]));const page=m.pages(d.id).items[0];m.editPage(d.id,file,2,{text:"核对后的原文",unit:"第一单元",knowledgePoints:["整数加法"],revision:page.revision},parent.id);assert.equal(m.pages(d.id).items[0].text,"核对后的原文");assert.throws(()=>m.editPage(d.id,file,2,{text:"过期覆盖",unit:"",knowledgePoints:[],revision:page.revision},parent.id),/刚被更新/);assert.equal((f.store.db.prepare("SELECT COUNT(*) AS n FROM curriculum_page_edits").get() as any).n,1);}finally{f.close();}});
test("practice HTTP enforces parent permissions, hides answers, and validates pagination and raw uploads",async()=>{const f=setup(),http=new PracticeHTTP(f.store),server=createServer((req,res)=>void http.handle(req,res,req.headers["x-test-role"]==="parent"?parent:child));await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));const base=`http://127.0.0.1:${(server.address() as any).port}/assistant-api/learning/practice/`,call=(path:string,method="GET",value?:unknown,role="child")=>fetch(base+path,{method,headers:{"x-test-role":role,...(value===undefined?{}:{"Content-Type":"application/json"})},body:value===undefined?undefined:JSON.stringify(value)});try{const source=f.seed(),worker=new PracticeWorker(f.store,()=>fakeAI().ai),p=f.store.create("数学",child);await worker.tick();assert.equal((await call("state")).status,200);const item=await(await call("items/"+p.id)).json();assert.ok(!("answer" in item.paper.questions[0]));assert.equal((await call(`items/${p.id}/document?answers=1`)).status,403);assert.equal((await call(`items/${p.id}/document?answers=1&format=pdf`)).status,403);assert.equal((await call(`items/${p.id}/document?answers=1`,"GET",undefined,"parent")).status,200);const answerPath=`items/${p.id}/document?answers=1&format=json`;
 assert.equal((await call(answerPath)).status,403);
 const response=await call(answerPath,"GET",undefined,"parent");assert.equal(response.status,200);assert.match(response.headers.get("cache-control")??"",/no-store/);
 const answers=await response.json();assert.ok(answers.questions[0].answer);assert.ok(answers.questions[0].explanation);
 assert.equal((await call("materials","POST",materialDraft())).status,403);assert.equal((await call("scopes/"+source,"PATCH",{scope:"extracurricular"})).status,403);assert.equal((await call("scopes/"+source,"PATCH",{scope:"unknown"},"parent")).status,200);const d=materialDraft();assert.equal((await call("materials","POST",d,"parent")).status,200);assert.equal((await call(`materials/${d.id}/pages?offset=-1`)).status,400);assert.equal((await call("generate","POST",{subject:"体育"})).status,400);assert.equal((await call("files/"+randomUUID(),"PUT",{},"parent")).status,404);assert.equal((await call(`items/${p.id}/complete`,"POST",{reason:"未做"})).status,403);assert.equal(f.reading.balance(),0);}finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));f.close();}});

import {SYSTEM_HELP} from "../src/domain/system-help";
test("system help retains structured existing workflows and accurately describes practice availability",()=>{assert.equal(typeof SYSTEM_HELP,"object");assert.ok(SYSTEM_HELP.workflows.length>10);assert.match(SYSTEM_HELP.practiceAndCurriculum,/2个小脚步/);assert.ok(!SYSTEM_HELP.unavailable.includes("真实针对练习自动发布"));});
test("neither wrong nor uncertain retests create notebook entries",async()=>{const f=setup();try{f.seed();const ai=fakeAI("wrong"),worker=new PracticeWorker(f.store,()=>ai.ai),p=f.store.create("数学",child);await worker.tick();f.store.submit(p.id,{photos:[{name:"答卷",image:jpeg()}]},child);await worker.tick();assert.equal(f.store.candidates().filter(c=>c.origin==="practice").length,0);f.store.reviewAnswer(p.id,"q1",{verdict:"uncertain",studentAnswer:"",expectedAnswer:"1",reason:"原字迹不足以判错"},parent);assert.equal(f.store.candidates().filter(c=>c.origin==="practice").length,0);assert.equal(f.store.view(p.id).result!.answers[0].verdict,"uncertain");assert.equal(f.reading.balance(),2);}finally{f.close();}});
test("source reclassification during AI generation prevents publishing an extracurricular question set",async()=>{const f=setup();try{const id=f.seed(),provider=fakeAI(),p=f.store.create("数学",child);const ai:StructuredAI={async run(task,schema,metadata,images){const result=await provider.ai.run(task,schema,metadata,images);if(task==="verify_practice")f.store.classify(id,"extracurricular",parent);return result;}};await new PracticeWorker(f.store,()=>ai).tick();assert.equal(f.store.view(p.id).status,"failed");assert.equal(f.store.view(p.id).paper,null);assert.match(f.store.view(p.id).note,/归属/);assert.throws(()=>f.store.retry(p.id,parent),/课内错题/);}finally{f.close();}});
test("parent confirmation requires actual answers and removes stale AI pending notes",async()=>{const f=setup();try{f.seed();const ai=fakeAI("uncertain"),worker=new PracticeWorker(f.store,()=>ai.ai),p=f.store.create("数学",child);await worker.tick();f.store.submit(p.id,{photos:[{name:"答卷",image:jpeg()}]},child);await worker.tick();assert.throws(()=>f.store.reviewAnswer(p.id,"q1",{verdict:"correct",studentAnswer:"",expectedAnswer:"1",reason:"核对"},parent),/实际作答/);f.store.reviewAnswer(p.id,"q1",{verdict:"correct",studentAnswer:"1",expectedAnswer:"1",reason:"核对完成"},parent);assert.equal(f.store.view(p.id).note,"家长已核对更正本次结果。");assert.equal(f.reading.balance(),2);}finally{f.close();}});

test("undated papers show their original upload time until an exam date is supplied",()=>{
  const f=setup();
  try {
    const exams=f.store.exams;
    const manifest={pages:[{sha:"a".repeat(64),bytes:100}]};
    const {exam}=exams.reserve(manifest);
    const uploadedAt="2026-09-14T16:05:00.000Z";
    f.store.db.prepare("UPDATE exams SET created_at=? WHERE id=?").run(uploadedAt,exam.id);
    assert.equal(exams.reserve(manifest).uploadedAt,uploadedAt);
    const row=exams.list(0,1).items[0];
    assert.equal(row.date,null);
    assert.equal(examDateLabel(row.date,row.uploadedAt),"上传于 2026-09-15 00:05");
    const {id,pages,done,status,...meta}=exam;
    exams.editMeta(id,{previous:meta,meta:{...meta,date:"2026-09-01",kind:"期中考试"}},parent.id);
    const detail=exams.detail(id);
    assert.equal(detail.uploadedAt,uploadedAt);
    assert.equal(examDateLabel(detail.exam.date,detail.uploadedAt),"2026-09-01");
    assert.equal(f.store.milestones.snapshot().exams[0].uploadedAt,uploadedAt);
  }finally{f.close();}
});

test("marked exams retain independent pages, scoped mistakes, teacher evidence and dated statistics",()=>{
  const f=setup();
  try {
    const {store}=f, exams=store.exams, http=new PracticeHTTP(store);
    const meta={title:"模拟测验",grade:4,semester:1,subject:"英语",kind:"单元测验",scope:"curricular",date:f.store.today(),score:9,maximum:10,unit:"U2"} as const;
    const manifest={meta,pages:[{sha:"a".repeat(64),bytes:100},{sha:"b".repeat(64),bytes:100}]};
    const exam=exams.reserve(manifest);
    assert.equal(exams.reserve(manifest).exam.id,exam.exam.id);
    const template={label:"单选题 第1题",question:"阅读理解，选择正确答案。",studentAnswer:"A",teacherMark:"老师画叉",expectedAnswer:"B",correction:"订正为B",verdict:"wrong",confident:true,knowledgePoints:["近义词辨析"],cause:"原因待确认",causeExplanation:""} as const;
    const result={coverage:"complete",note:"",questions:[template,{...template,label:"第2题",verdict:"correct",teacherMark:"老师画勾"},{...template,label:"第3题",teacherMark:""}]};
    const page=exam.pages[0].id;
    exams.savePage(page,result);exams.savePage(page,result);
    assert.equal(exams.detail(exam.exam.id).questions.length,3);
    assert.equal(http.mistakes(undefined,undefined,0).analysis.wrongRate,null,"missing second page excludes whole paper rate");
    exams.savePage(exam.pages[1].id,{coverage:"complete",note:"",questions:[{...template,label:"第4题",verdict:"correct",teacherMark:"老师画勾"}]});
    const filter=new URLSearchParams("form=单选题&form=填空题&scene=阅读理解&source=单元测验");
    const first=http.mistakes("英语","curricular",0,10,filter);
    assert.equal(first.total,1);assert.equal(first.items[0].provenance?.title,meta.title);
    const analysis=http.mistakes("英语","curricular",0).analysis;
    assert.equal(analysis.known,3);assert.equal(analysis.wrongRate,33);assert.equal(analysis.unknown,1);assert.equal(analysis.sources,1);
    const id=first.items[0].id;
    assert.equal(store.selectSources("英语")[0].id,id);
    assert.ok(first.items[0].imageUrl?.includes(page));
    store.analysis.saveEdit(id,{revision:0,tags:{knowledge:["主谓一致"]}},parent.id);
    assert.equal(http.mistakes("英语",undefined,0,10,new URLSearchParams("knowledge=主谓一致")).total,1);
    const byGroup=http.mistakes("英语",undefined,0,10,new URLSearchParams("knowledge=语法与句型"));
    assert.equal(byGroup.total,1);
    assert.deepEqual(byGroup.options.knowledge,["语法与句型"]);
    assert.equal(byGroup.analysis.focus[0].name,"语法与句型");
    assert.deepEqual(byGroup.items[0].tags?.knowledge,["主谓一致"]);
    assert.deepEqual(store.selectSources("英语")[0].knowledgePoints,["主谓一致"]);
    assert.throws(()=>store.analysis.saveEdit(id,{revision:0,tags:{}},parent.id));
    exams.editMeta(exam.exam.id,{previous:meta,meta:{...meta,scope:"extracurricular"}},parent.id);
    assert.equal(store.selectSources("英语").length,0);
    exams.review(page,{id,revision:1,value:{...template,verdict:"correct",teacherMark:"家长核对老师画勾"}},parent.id);
    assert.equal(http.mistakes("英语",undefined,0).total,0);
    assert.equal(exams.detail(exam.exam.id).questions.find(q=>q.id===id)?.correction,"订正为B");
    assert.equal(store.db.prepare("SELECT count(*) n FROM exam_reviews").get()?.n,2);
    assert.equal(store.db.prepare("SELECT count(*) n FROM uploads").get()?.n,0);
  } finally {f.close();}
});

test("exam intake keeps clear outcomes and enlarges disputed writing, resuming cached groups after a failure",async t=>{
  const f=setup();
  try{
    const exams=f.store.exams;
    const paper=exams.reserve({pages:["a","b"].map(c=>({sha:c.repeat(64),bytes:100}))});
    const [one,two]=paper.pages;
    const result={coverage:"complete",note:"",questions:[]};
    exams.savePage(two.id,result);
    f.store.db.prepare("UPDATE exam_pages SET status='queued' WHERE id=?").run(one.id);
    const crops:number[][]=[];
    t.mock.method(exams as unknown as {aiImage:(id:string,region?:number[])=>unknown},"aiImage",async(id:string,region?:number[])=>{
      if(region)crops.push(region);
      return {fileId:id,mimeType:"image/jpeg",base64:jpeg()};
    });
    const targets=Array.from({length:7},(_,i)=>({label:String(i+1),anchor:"第"+(i+1)+"题",box:[10,30,400,130],slots:1}));
    const calls:string[]=[];
    const worker=new PracticeWorker(f.store,()=>({async run(task,schema,metadata,images){
      assert.ok(images?.length);
      check("整理中");
      if(task==="read_marked_exam"){
        if(!calls.length){calls.push("attempt");throw new AIServiceError("NETWORK_ERROR",true,"模拟连接中断");}
        return schema.parse({...result,questions:[{label:"清晰题"},...targets].map(({label},i)=>({label,
          question:"第"+label+"题",studentAnswer:"初读",teacherMark:"勾",expectedAnswer:"",correction:"",
          verdict:i?"uncertain":"correct",confident:i===0,knowledgePoints:[],cause:"原因待确认",causeExplanation:""}))});
      }
      if(task==="locate_exam_answers"){
        assert.deepEqual((metadata as {requested:{label:string}[]}).requested.map(t=>t.label),targets.map(t=>t.label));
        calls.push("index");
        return schema.parse({targets,coverage:"complete",note:""});
      }
      const group=(metadata as {targets?:Array<{label:string,targetId:number}>}).targets;
      assert.ok(group);assert.equal(task,"transcribe_exam_answers");
      assert.deepEqual(images?.map(i=>i.fileId),group.map(t=>"target-"+t.targetId));
      const start=group[0].label;
      calls.push(start);
      const questions=group.map(({label})=>({label,question:"模拟题"+label,studentAnswer:"1",teacherMark:"勾",
        expectedAnswer:"",correction:"",verdict:"correct",confident:true,knowledgePoints:[],cause:"原因待确认",causeExplanation:""}));
      if(start==="6" && calls.length===4)throw new AIServiceError("NETWORK_ERROR",true,"模拟分组连接中断");
      const groups=questions.map(({label,...q})=>({targetId:Number(label),located:true,questions:[{...q,part:"",mark:"tick"}]}));
      if(start==="6" && groups.length===2)groups[1]={targetId:7,located:false,questions:[]};
      if(start==="7"){
        assert.deepEqual(crops.at(-1),[0,0,1000,215]);
        groups[0].questions=[{...groups[0].questions[0],part:"(1)"},{...groups[0].questions[0],part:"(2)"}];
      }
      return schema.parse({...result,groups});
    }}));
    function check(status:string){
      assert.equal(exams.detail(paper.exam.id).exam.status,status);
      assert.equal(exams.list(0,10).items[0].status,status);
    }
    await worker.tick();check("等待识读");
    await worker.tick();check("识读未完成");
    await worker.tick();assert.deepEqual(calls,["attempt","index","1","6"]);
    assert.equal(exams.detail(paper.exam.id).questions.length,0);
    assert.equal(exams.list(0,10).items[0].firstFailedPage,1);
    exams.retry(one.id);check("等待识读");
    await worker.tick();check("已整理");
    assert.deepEqual(calls,["attempt","index","1","6","6","7"]);
    assert.deepEqual(exams.detail(paper.exam.id).questions.map(q=>q.label),["清晰题",...targets.map(t=>t.label)]);
    assert.equal(exams.page(two.id).attempts,0);
  }finally{f.close();}
});

test("photos alone admit marked mistakes before metadata and preserve edits as later pages arrive",()=>{
  const f=setup();
  try {
    const {store}=f, exams=store.exams, http=new PracticeHTTP(store);
    const manifest={pages:["1","2","3"].map(c=>({sha:c.repeat(64),bytes:100}))};
    const {exam,pages}=exams.reserve(manifest);
    assert.equal(exam.subject,null);
    const marked={label:"添括号 第3题",question:"给算式添上括号",studentAnswer:"",teacherMark:"该题右侧有叉",expectedAnswer:"",correction:"",verdict:"wrong",confident:true,knowledgePoints:["运算顺序"],cause:"原因待确认",causeExplanation:""};
    const page={coverage:"complete",note:"",questions:[marked]};
    exams.savePage(pages[1].id,{...page,metadata:{date:"无日期",grade:17,score:"不详"}});
    const book=http.mistakes(undefined,undefined,0);
    assert.equal(book.total,1);assert.equal(book.items[0].subject,"科目待补充");
    assert.equal(book.items[0].scope,"curricular");assert.equal(book.items[0].date,"");
    assert.equal(http.mistakes("语文",undefined,0).total,0);
    assert.equal(http.mistakes(undefined,undefined,0,10,new URLSearchParams("grain=week")).analysis.trends[0].period,"测验日期待补充");
    exams.savePage(pages[0].id,{...page,questions:[],metadata:{title:"小练习",subject:"数学",grade:4}});
    assert.equal(http.mistakes("数学",undefined,0).total,1);
    const {id,pages:_count,done,status,...previous}=exams.detail(exam.id).exam;
    assert.equal(previous.maximum,null);assert.equal(previous.semester,null);
    exams.editMeta(id,{previous,meta:{...previous,title:"家长核对的名称"}},parent.id);
    exams.savePage(pages[2].id,{...page,questions:[],metadata:{title:"另一个标题",grade:5}});
    const saved=exams.reserve(manifest);
    assert.equal(saved.exam.title,"家长核对的名称");assert.equal(saved.exam.grade,null);
    assert.equal(saved.questions.length,1);assert.equal(saved.questions[0].pageId,pages[1].id);
  }finally{f.close();}
});

test("exam photo scope honors selection and merges clear source evidence across pages",()=>{
  const f=setup();
  try{
    const exams=f.store.exams, manifest={pages:["1","2"].map(c=>({sha:c.repeat(64),bytes:40}))};
    const page={coverage:"complete",note:"",questions:[]};
    const outside={scope:"extracurricular",scopeEvidence:"星星校外辅导班单元测验"};
    const auto=exams.reserve(manifest);
    assert.equal(auto.exam.scope,"curricular");
    exams.savePage(auto.pages[1].id,{...page,metadata:{scope:"extracurricular"}});
    assert.equal(exams.detail(auto.exam.id).exam.scope,"curricular");
    exams.savePage(auto.pages[1].id,{...page,metadata:outside});
    exams.savePage(auto.pages[0].id,{...page,metadata:{scope:"curricular"}});
    assert.equal(exams.reserve(manifest).exam.scope,"extracurricular");
    for(const [index,scope] of ["curricular","extracurricular"].entries()){
      const input={scope,pages:[{sha:String(index+3).repeat(64),bytes:40}]};
      const paper=exams.reserve(input);
      exams.savePage(paper.pages[0].id,{...page,metadata:scope==="curricular"?outside:{scope:"curricular"}});
      assert.equal(exams.reserve(input).exam.scope,scope);
      assert.throws(()=>exams.reserve({...input,scope:scope==="curricular"?"extracurricular":"curricular"}),/已经上传/);
    }
  }finally{f.close();}
});

test("homework classification preserves the original stage, skips duplicate attempts and keeps old wrong-only evidence out of rates",()=>{
  const f=setup();
  try{
    const {store}=f;
    const profile=studentProfile(f.reading)!;
    saveStudentProfile(f.reading,{...profile,semester:1},parent.id);
    const id=f.seed("英语","课内 U1"),db=store.db;
    const q=JSON.parse(String(db.prepare("SELECT payload FROM grading_mistakes WHERE id=?").get(id)!.payload));
    const day=store.today(),source={title:"课内 U1",subject:"英语",primaryPageId:"synthetic-page",date:day,taskIds:["task"]};
    const result={version:"grading-v2",scopeComplete:true,note:"",questions:[{...q,label:"单项选择 第1题"},{...q,id:"q2",label:"判断题 第2题",verdict:"correct"}]};
    for(const run of ["one","two"]){
      db.prepare("INSERT INTO grading_runs(id,date,primary_page_id,source,status,result,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run(run,day,"synthetic-page",JSON.stringify(source),"done",JSON.stringify(result),day,day);
      db.prepare("INSERT INTO grading_occurrences VALUES(?,?,?)").run(id,run,q.id);
    }
    const http=new PracticeHTTP(store),slice=()=>http.mistakes("英语",undefined,0);
    assert.equal(slice().analysis.known,2);assert.equal(slice().analysis.wrongRate,50);
    assert.deepEqual(slice().items[0].tags?.stage,["4年级上学期"]);
    saveStudentProfile(f.reading,{...studentProfile(f.reading)!,grade:5},parent.id);
    db.prepare("UPDATE grading_runs SET result=? WHERE id='two'").run(JSON.stringify({...result,note:"仅更正说明"}));
    assert.deepEqual(slice().items[0].tags?.stage,["4年级上学期"]);
    assert.equal(db.prepare("SELECT count(*) n FROM analysis_grade_history").get()?.n,1);
    f.seed("英语","课外历史");assert.equal(slice().analysis.wrongRate,null);
  }finally{f.close();}
});

test("exam explanations use the selected photo, keep the verdict independent and scope learned checks to future papers",async t=>{
  const f=setup();
  try{
    const exams=f.store.exams;
    const meta={title:"模拟卷",subject:"数学",date:f.store.today(),unit:"",kind:null,scope:null,grade:null,semester:null,score:null,maximum:null};
    const paper=(sha:string,subject:string)=>exams.reserve({meta:{...meta,subject},pages:[{sha:sha.repeat(64),bytes:100}]});
    const first=paper("a","数学"),pageId=first.pages[0].id;
    const value={label:"三（2）",question:"模拟题",studentAnswer:"两种写法",teacherMark:"题号旁有红字",expectedAnswer:"",correction:"",verdict:"uncertain",confident:false,knowledgePoints:[],cause:"原因待确认",causeExplanation:""};
    exams.savePage(pageId,{coverage:"partial",note:"",questions:[value]});
    const question=()=>exams.detail(first.exam.id).questions[0];
    const q=question(),cmd={requestId:randomUUID(),questionId:q.id,revision:q.revision,note:"看看答案下边的勾。",reuseWhenVerified:true};
    exams.explain(pageId,cmd,child.id);exams.explain(pageId,cmd,child.id);
    assert.throws(()=>exams.explain(pageId,{...cmd,requestId:randomUUID()},child.id),/正在看/);
    t.mock.method(exams as unknown as {aiImage:(id:string)=>unknown},"aiImage",async(id:string)=>({fileId:id,mimeType:"image/jpeg",base64:jpeg()}));
    let firstCrop=true;
    let checkKind:"marks"|"answers"="marks";
    let proposedMethod:{condition:string;action:string}|null=null;
    const seen:string[][]=[];
    const ai:StructuredAI={async run(task,schema,raw,images){
      const input=raw as {questionId:string;familyNote:string;readingChecks:string[]};
      if(task==="locate_exam_answers")return schema.parse({targets:[{label:value.label,anchor:value.question,box:[10,20,340,150],slots:1}],coverage:"complete",note:""});
      if(task==="transcribe_exam_answers"){
        if(firstCrop){
          firstCrop=false;
          return schema.parse({groups:[{targetId:1,located:true,questions:[{...value,studentAnswer:"",teacherMark:"",part:"印刷题干",mark:"unclear"}]}]});
        }
        assert.ok(!JSON.stringify(input).includes(cmd.note));
        return schema.parse({groups:[{targetId:1,located:true,questions:[{...value,part:"",mark:"tick"}]}]});
      }
      if(task==="recover_exam_handwriting")return schema.parse({items:[]});
      if(task==="explain_exam_reading"){
        assert.equal(input.familyNote,cmd.note);assert.equal(images?.[0].fileId,pageId);assert.equal(images?.length,2);
        return schema.parse({proposedMethod,answerMarks:[{position:"作答处",handwriting:"解释时误改的字",mark:"cross"}],questionId:q.id,located:true,reply:"红勾在这题作答下方。",evidence:"第2小题答案下方有勾。",check:checkKind,change:{...value,verdict:"correct",teacherMark:"作答下方有勾"}});
      }
      assert.equal(task,"read_marked_exam");seen.push(input.readingChecks);
      assert.ok(!JSON.stringify(input).includes(cmd.note));
      return schema.parse({coverage:"partial",note:"",questions:[]});
    }};
    const worker=new PracticeWorker(f.store,()=>ai);await worker.tick();
    const feedback=question().feedback!;
    assert.equal(feedback.status,"done");assert.equal(question().verdict,"uncertain");
    assert.equal(feedback.result?.change?.studentAnswer,"第1处：两种写法");
    assert.equal(feedback.result?.change?.verdict,"correct");
    assert.deepEqual(exams.readingChecks("数学"),[]);
    exams.learn(pageId,{id:feedback.id,enabled:true});
    const next=async(sha:string,subject:string)=>{const page=paper(sha,subject).pages[0];f.store.db.prepare("UPDATE exam_pages SET status='queued' WHERE id=?").run(page.id);await worker.tick();};
    await next("b","数学");await next("c","语文");
    exams.learn(pageId,{id:feedback.id,enabled:false});await next("d","数学");
    assert.deepEqual(seen,[["核对批注指向的题号和作答位置"],[],[]]);
    const memories = new LearnedMemories(f.homework);
    const evidence = "第2题有勾，第1题有叉，页边的扣分要对照相邻两题。";
    f.store.db.prepare("UPDATE exam_explanations SET result=json_set(result,'$.evidence',?) WHERE id=?").run(evidence, feedback.id);
    assert.equal(memories.catalog().examChecks, undefined);
    exams.learn(pageId, {id:feedback.id, enabled:true});
    assert.deepEqual(memories.catalog().examChecks, [{
      id:feedback.id, subject:"数学", page:1, subsequentExams:0, note:cmd.note, evidence, method:examReadingChecks.marginDeduction,
    }]);
    assert.equal(exams.detail(first.exam.id).savedChecks?.[0].check, "marginDeduction");
    await next("e","数学");
    await next("f","英语");
    assert.equal(memories.catalog().examChecks?.[0].subsequentExams, 1);
    memories.revoke(feedback.id);
    await next("1","数学");
    assert.equal(memories.catalog().examChecks, undefined);
    assert.deepEqual(seen.slice(3), [[examReadingChecks.marginDeduction], [], []]);
    const submitParentNote = async (reuseWhenVerified:boolean) => {
      const requestId=randomUUID();
      exams.explain(pageId,{...cmd,requestId,reuseWhenVerified},parent.id,true);
      await worker.tick();
      return requestId;
    };
    await submitParentNote(false);
    assert.equal(memories.catalog().examChecks,undefined);
    checkKind="answers";
    const autoId=await submitParentNote(true);
    assert.equal(memories.catalog().examChecks?.[0].id,autoId);
    await next("2","数学");
    assert.equal(memories.catalog().examChecks?.[0].subsequentExams,1);
    assert.equal(question().verdict,"uncertain");
    memories.revoke(autoId);
    await submitParentNote(true);
    assert.deepEqual(exams.readingChecks("数学"),[]);
    proposedMethod={condition:"箭头跨过分隔线时",action:"沿箭头找到末端，再核对末端所在答题框"};
    const newId=await submitParentNote(true);
    assert.equal(question().feedback?.learned,false);
    assert.deepEqual(exams.readingChecks("数学"),[]);
    exams.learn(pageId,{id:newId,enabled:true});
    await next("3","数学");
    assert.deepEqual(seen.at(-1),[proposedMethod.condition+"："+proposedMethod.action]);
    assert.equal(memories.catalog().examChecks?.[0].subsequentExams,1);
    assert.equal(exams.detail(first.exam.id).savedChecks?.[0].method,seen.at(-1)?.[0]);
    memories.revoke(newId);

    exams.review(pageId,{id:q.id,revision:1,value:{...value,...feedback.result!.change,confident:true}},parent.id);
    assert.equal(question().verdict,"correct");
    assert.throws(()=>exams.explain(pageId,{...cmd,requestId:randomUUID()},child.id),/已更新/);
  }finally{f.close();}
});

test("recovery reads only unresolved handwriting and preserves clear marks, blank answers and other fields",async t=>{
  const f=setup();
  try{
    const {exams}=f.store;
    const paper=exams.reserve({pages:[{sha:"e".repeat(64),bytes:100}]});
    const page=paper.pages[0];
    const value={label:"按图填写",question:"看图填写三项",studentAnswer:"待辨",
      teacherMark:"批注",expectedAnswer:"",correction:"",verdict:"uncertain",confident:false,knowledgePoints:[],cause:"原因待确认",causeExplanation:""};
    exams.savePage(page.id,{coverage:"complete",note:"",questions:[value]});
    const q=exams.detail(paper.exam.id).questions[0];
    t.mock.method(exams as unknown as {aiImage:(id:string)=>unknown},"aiImage",
      async(id:string,_view?:unknown,pencil=false)=>({fileId:id,base64:pencil?"pencil":"original",mimeType:"image/jpeg"}));
    const ai:StructuredAI={async run(task,schema,raw,images){
      if(task==="locate_exam_answers")return schema.parse({targets:[{label:value.label,anchor:value.question,box:[10,20,340,150],slots:3}],coverage:"complete",note:""});
      if(task==="transcribe_exam_answers")return schema.parse({groups:[{targetId:1,located:true,questions:[
        {...value,part:"甲",mark:"tick",studentAnswer:"月"},{...value,part:"乙",mark:"cross",studentAnswer:""},
        {...value,part:"丙",mark:"blank",studentAnswer:""},{...value,part:"丁",mark:"cross",studentAnswer:"旧读"}]}]});
      if(task==="recover_exam_handwriting"){
        assert.deepEqual((raw as {positions:unknown}).positions,[{targetId:1,index:2,position:"乙"},{targetId:1,index:3,position:"丙"},{targetId:1,index:4,position:"丁"}]);assert.equal((raw as {targets:{label:string}[]}).targets[0].label,value.label);
        assert.deepEqual(images?.map(i=>i.base64),["original","pencil"]);
        return schema.parse({items:[{targetId:1,index:2,handwriting:"日",strokes:"方框内一横"},
          {targetId:1,index:4,handwriting:"目",strokes:"框中两横"},{targetId:1,index:1,handwriting:"多余",strokes:"多余"}]});
      }
      assert.equal(task,"explain_exam_reading");
      return schema.parse({questionId:q.id,located:true,answerMarks:[],evidence:"纸面可见",reply:"已读",
        check:null,change:{...value,verdict:"correct"}});
    }};
    exams.explain(page.id,{questionId:q.id,revision:q.revision,requestId:randomUUID(),note:"请再读"},child.id);
    await new PracticeWorker(f.store,()=>ai).tick();
    const result=exams.detail(paper.exam.id).questions[0].feedback!.result!;
    assert.deepEqual(result.answerMarks?.map(m=>[m.handwriting,m.mark]),[["月","tick"],["日","cross"],["","blank"],["目","cross"]]);
    assert.equal(result.change?.verdict,"wrong");
    assert.match(result.reply,/日（叉）/);
  }finally{f.close();}
});

test("milestones keep partial distributions, protect revisions, and credit an achieved goal exactly once",()=>{
  const f=setup();
  try{
    const {exams,milestones}=f.store;
    const meta={title:"数学期中",kind:"期中考试",date:f.store.today(),subject:"数学",scope:"curricular",grade:4,semester:1,score:108,maximum:120,unit:""};
    const paper=exams.reserve({meta,pages:[{sha:"b".repeat(64),bytes:30}]}).exam.id;
    exams.reserve({meta:{...meta,title:"期末复习",kind:"随堂小测"},pages:[{sha:"c".repeat(64),bytes:30}]});
    const current=()=>milestones.snapshot().exams[0];
    assert.equal(milestones.snapshot().exams.length,1);
    const context={...current().context,classroom:{rank:4,total:36,average:91.5,bands:[{label:"100 分及以上",count:5}]}};
    milestones.saveContext(paper,{context,revision:0});milestones.saveContext(paper,{context,revision:0});
    assert.equal(current().context.year.rank,null);assert.equal(current().revision,1);
    assert.throws(()=>milestones.saveContext(paper,{revision:0,context:{...context,classroom:{...context.classroom,rank:2}}}),/已更新/);
    assert.throws(()=>milestones.saveContext(paper,{revision:1,context:{...context,classroom:{...context.classroom,total:3}}}));
    const goal={subject:"数学",kind:"期中考试",metric:"percent",target:90,points:5,celebration:"去公园野餐"},id=randomUUID(),balance=f.reading.balance();
    milestones.saveGoal({id,goal});milestones.saveGoal({id,goal});
    assert.equal(f.reading.balance(),balance);
    const confirm={action:"confirm",examId:paper};
    const missed=randomUUID();milestones.saveGoal({id:missed,goal:{...goal,target:90.01}});
    assert.throws(()=>milestones.settle(missed,confirm,parent.id),/不能确认/);
    milestones.settle(id,confirm,parent.id);milestones.settle(id,confirm,parent.id);
    assert.equal(f.reading.balance(),balance+5);assert.equal(f.reading.earnedSteps(f.store.today()),5);
    assert.equal(milestones.snapshot().goals.find(g=>g.id===id)?.actual,90);
    const rank=randomUUID();milestones.saveGoal({id:rank,goal:{...goal,metric:"yearRank",target:10,points:0}});
    assert.throws(()=>milestones.settle(rank,confirm,parent.id),/不能确认/);
    const better=randomUUID();milestones.saveGoal({id:better,goal:{...goal,metric:"classRank",target:5,points:0}});
    milestones.settle(better,confirm,parent.id);assert.equal(f.reading.balance(),balance+5);
    milestones.settle(rank,{action:"cancel"},parent.id);assert.equal(milestones.snapshot().goals.find(g=>g.id===rank)?.status,"cancelled");
  }finally{f.close();}
});

test("mixed teacher marks take precedence over a proposed all-correct reread and unread handwriting stays unknown",()=>{
  const change={question:"甲=( )，乙=( )",studentAnswer:"推断值",teacherMark:"有红勾",correction:"",verdict:"correct" as const};
  const old={questionId:"a",located:true,reply:"全对",evidence:"有勾",change,check:null};
  assert.equal(checkRereadEvidence(old,change.question).change,null);
  const unknown=checkRereadEvidence({...old,answerMarks:[{position:"选择题括号",handwriting:"",mark:"unclear"}],change:{...change,question:"选择（ ）"}},"选择（ ）");
  assert.equal(unknown.change,null);assert.equal(unknown.check,null);assert.equal(unknown.evidence,"");
  const first={position:"甲",handwriting:"12",mark:"tick" as const};
  const second={position:"乙",handwriting:"",mark:"cross" as const};
  const review=checkRereadEvidence({...old,answerMarks:[first,second]},change.question);
  assert.equal(review.change?.verdict,"wrong");
  assert.equal(review.change?.studentAnswer,"甲：12；乙：原答看不清");
  assert.equal(checkRereadEvidence({...old,answerMarks:[first,{...second,mark:"tick"}]},change.question).change?.verdict,"correct");
  assert.equal(checkRereadEvidence({...old,answerMarks:[first]},change.question).change,null);
});

test("local exam transcription keeps visible ink independent from marks and the printed reference",()=>{
  const target={targetId:1,label:"二（1）",anchor:"填数",slots:2,box:[0,0,1000,1000] as [number,number,number,number]};
  const base={part:"甲",question:"填数",studentAnswer:"9",teacherMark:"红勾",mark:"tick" as const,
    expectedAnswer:"",correction:"",knowledgePoints:[],cause:"原因待确认" as const,causeExplanation:""};
  const read=(questions:Parameters<typeof assembleReadings>[1]["groups"][0]["questions"])=>assembleReadings([target],
    {groups:[{targetId:1,located:true,questions}]});
  const result=read([base,{...base,part:"乙",studentAnswer:"0",teacherMark:"红叉",mark:"cross",expectedAnswer:"8"}]);
  assert.deepEqual(result.questions.map(q=>[q.studentAnswer,q.verdict]),[["9","correct"],["0","wrong"]]);
  const question=questionFromParts(target,result.questions);
  assert.equal(question.verdict,"wrong");
  assert.equal(question.studentAnswer,"第1处：9；第2处：0");
  assert.equal(question.expectedAnswer,"第2处：8");
  assert.equal(read([base]).partial,true);
  assert.equal(read([base]).questions[0].verdict,"uncertain");
  assert.equal(read([base,{...base,part:"乙",mark:"unmarked",teacherMark:""}]).questions[1].verdict,"uncertain");
  assert.equal(cropGeometry([0,0,1000,1000],1900,2700),"1900x2700+0+0");
});

test("ink detail pairs a coloured annotation with a graphite view and leaves a page without red alone",()=>{
  const w=30,h=30,header=Buffer.from("P6\n30 30\n255\n"),rgb=Buffer.alloc(w*h*3,200);
  assert.equal(inkDetailSheet(Buffer.concat([header,rgb])),undefined);
  for(let y=8;y<20;y++)for(let x=8;x<20;x++){
    const i=(y*w+x)*3;
    rgb[i]=180;rgb[i+1]=20;rgb[i+2]=15;
  }
  rgb.fill(40,(14*w+21)*3,(14*w+22)*3);
  const sheet=inkDetailSheet(Buffer.concat([header,rgb]))!;
  assert.equal(sheet.readUInt32BE(16),500);
  assert.equal(sheet.readUInt32BE(20),100);
  const idat=sheet.indexOf("IDAT");
  const pixels=inflateSync(sheet.subarray(idat+4,idat+4+sheet.readUInt32BE(idat-4)));
  const at=(x:number,y:number)=>y*(500*3+1)+1+x*3;
  assert.equal(pixels[at(125,50)+1],20);
  assert.equal(pixels[at(375,50)+1],245);
  const graphiteX=125+Math.round((21-13.5)*58/11);
  assert.equal(pixels[at(graphiteX,50)],40);
  assert.ok(pixels[at(graphiteX+250,50)]<40);
});

test("mistake book sorts the filtered collection before slicing into pages",()=>{
  const f=setup();
  try {
    const ids=Array.from({length:13},(_,i)=>f.seed("数学","课堂练习","sort-"+String(i).padStart(2,"0")));
    ids.forEach((id,i)=>f.homework.db.prepare("UPDATE grading_mistakes SET last_date=? WHERE id=?").run("2026-11-"+String(i+1).padStart(2,"0"),id));
    f.seed("英语","听写","another-subject");
    const db=f.homework.db;
    db.prepare("INSERT INTO grading_runs(id,date,primary_page_id,source,created_at,updated_at) VALUES('run-sort','2026-11-01','page','{}','','')").run();
    for (const n of [1,2,3]) db.prepare("INSERT INTO grading_occurrences VALUES(?,?,?)").run(ids[0],"run-sort","q"+n);
    const http=new PracticeHTTP(f.store);
    const page=(sort:string,offset:number)=>http.mistakes("数学",undefined,offset,10,new URLSearchParams({sort})).items.map(item=>item.id);
    assert.deepEqual(page("newest",10),ids.slice(0,3).reverse());
    assert.deepEqual(page("oldest",10),ids.slice(10));
    assert.deepEqual(page("leastFrequent",10),[ids[2],ids[1],ids[0]]);
    assert.deepEqual(page("frequent",0),[ids[0],...ids.slice(4).reverse()]);
  } finally { f.close(); }
});


test("knowledge filters group historical points and retain the original study cues",()=>{
  const f=setup();
  try {
    const http=new PracticeHTTP(f.store);
    for(const [index,detail] of ["write down","listen to","planet 拼写","planet的用法","选择题"].entries()){
      const id=f.seed("英语","练习","group-"+index);
      const row=f.homework.db.prepare("SELECT payload FROM grading_mistakes WHERE id=?").get(id)!;
      const q=JSON.parse(String(row.payload));
      q.knowledgePoints=[detail];
      f.homework.db.prepare("UPDATE grading_mistakes SET payload=? WHERE id=?").run(JSON.stringify(q),id);
    }
    const page=(group:string)=>http.mistakes("英语",undefined,0,10,new URLSearchParams({knowledge:group}));
    assert.deepEqual(page("短语与搭配").options.knowledge.sort(),["待分类","短语与搭配","词汇与拼写"].sort());
    assert.equal(page("短语与搭配").total,2);
    assert.equal(page("词汇与拼写").total,2);
    assert.equal(page("待分类").total,1);
    assert.deepEqual(page("短语与搭配").items.flatMap(item=>item.question.knowledgePoints).sort(),["listen to","write down"]);
  } finally { f.close(); }
});

test("handwriting space accounts for subject, authored blank length and response type", () => {
 for (const subject of ["语文","英语"]) {
  const [group] = handwritingLayout("请填空：____。", subject);
  assert.equal(group.segments.find(s => s.width)?.width, 38);
 }
 assert.equal(handwritingLayout("____________________", "英语")[0].segments[1].width, 60);
 assert.equal(handwritingLayout("写一段话介绍你的朋友。", "语文")[0].space, 42);
 assert.equal(handwritingLayout("判断下列说法。", "数学")[0].space, 8);
 assert.ok(handwritingLayout("计算 (35+48)×12。", "数学")[0].segments.every(s => !s.width));
});

test("exam upload notes belong to one multi-page paper and duplicate uploads cannot silently replace them",()=>{
 const f=setup();try{
  const pages=[{sha:"c".repeat(64),bytes:100},{sha:"d".repeat(64),bytes:120}];
  const note="题号打叉表示划去不用做，答案旁的叉表示判错。";
  const paper=f.store.exams.reserve({pages,note});
  assert.equal(paper.pages.length,2);assert.equal(paper.uploadNote,note);
  assert.equal(f.store.exams.reserve({pages,note}).exam.id,paper.exam.id);
  assert.throws(()=>f.store.exams.reserve({pages,note:"不同说明"}),/说明不同/);
  const other=f.store.exams.reserve({pages:[{sha:"e".repeat(64),bytes:100}]});assert.equal(other.uploadNote,"");
 }finally{f.close();}
});

test("deleted exams leave list, mistakes, analytics and milestones, retain records, and can be restored",()=>{
 const f=setup();try{
  const exams=f.store.exams,paper=exams.reserve({meta:{title:"模拟试卷",date:f.store.today(),subject:"数学",kind:"期中考试",scope:"curricular",grade:4,semester:2,score:8,maximum:10,unit:""},pages:[{sha:"f".repeat(64),bytes:100}]});
  const question={label:"第1题",question:"1+1",studentAnswer:"3",teacherMark:"答案旁红叉",expectedAnswer:"2",correction:"",verdict:"wrong",confident:true,knowledgePoints:["加法"],cause:"原因待确认",causeExplanation:""};
  exams.savePage(paper.pages[0].id,{coverage:"complete",note:"",questions:[question]});
  const id=paper.exam.id;assert.equal(f.store.candidates().length,1);assert.equal(f.store.milestones.snapshot().exams.length,1);
  const before=f.store.db.prepare("SELECT payload FROM exam_questions").all();
  exams.archive(id,parent.id);exams.archive(id,parent.id);
  assert.equal(exams.list(0,10).total,0);assert.equal(exams.list(0,10,true).total,1);
  assert.equal(f.store.candidates().length,0);assert.equal(f.store.milestones.snapshot().exams.length,0);
  assert.equal(new PracticeHTTP(f.store).mistakes(undefined,undefined,0).analysis.known,0);
  assert.throws(()=>exams.detail(id),/找不到/);assert.throws(()=>exams.retry(paper.pages[0].id),/不存在/);
  assert.deepEqual(f.store.db.prepare("SELECT payload FROM exam_questions").all(),before);
  assert.throws(()=>exams.reserve({pages:[{sha:"f".repeat(64),bytes:100}]}),/已删除/);
  exams.archive(id,parent.id,true);assert.equal(f.store.candidates().length,1);assert.equal(exams.detail(id).questions.length,1);
  f.store.db.prepare("UPDATE exam_pages SET status='running' WHERE id=?").run(paper.pages[0].id);
  assert.throws(()=>exams.archive(id,parent.id),/正在识读/);
 }finally{f.close();}
});

test("cancelled question numbers are excluded without turning ordinary teacher crosses or unclear marks into exclusions",()=>{
 const target={targetId:1,label:"第1题",anchor:"填空 () ()",box:[0,0,1000,1000] as [number,number,number,number],slots:2};
 const text={question:target.anchor,studentAnswer:"",teacherMark:"题号上黑色叉，整题取消",expectedAnswer:"",correction:"",knowledgePoints:[],cause:"原因待确认" as const,causeExplanation:""};
 const cancelled=assembleReadings([target],{groups:[{targetId:1,located:true,questions:[{...text,part:"",mark:"cancelled"}]}]});
 assert.equal(cancelled.partial,false);assert.equal(cancelled.questions[0].verdict,"excluded");
 const crossed=assembleReadings([{...target,slots:1}],{groups:[{targetId:1,located:true,questions:[{...text,teacherMark:"答案旁红叉",part:"",mark:"cross"}]}]});assert.equal(crossed.questions[0].verdict,"wrong");
 const unclear=assembleReadings([{...target,slots:1}],{groups:[{targetId:1,located:true,questions:[{...text,teacherMark:"",part:"",mark:"cancelled"}]}]});assert.equal(unclear.questions[0].verdict,"uncertain");
 const incomplete=assembleReadings([target],{groups:[{targetId:1,located:true,questions:[{...text,part:"第1空",mark:"cancelled"}]}]});assert.equal(incomplete.partial,true);assert.equal(incomplete.questions[0].verdict,"uncertain");
});

test("excluded exam questions do not count as correct, wrong, unknown, or practice sources",()=>{
 const f=setup();try{
  const paper=f.store.exams.reserve({meta:{title:"模拟",date:f.store.today(),subject:"数学",kind:"单元测验",scope:"curricular",grade:4,semester:2,score:null,maximum:null,unit:""},pages:[{sha:"1".repeat(64),bytes:100}]});
  const template={label:"第1题",question:"1+1",studentAnswer:"",teacherMark:"题号叉，已取消",expectedAnswer:"",correction:"",verdict:"excluded",confident:true,knowledgePoints:[],cause:"原因待确认",causeExplanation:""};
  f.store.exams.savePage(paper.pages[0].id,{coverage:"complete",note:"",questions:[template,{...template,label:"第2题",teacherMark:"勾",studentAnswer:"2",verdict:"correct"}]});
  const analysis=new PracticeHTTP(f.store).mistakes(undefined,undefined,0).analysis;assert.equal(analysis.known,1);assert.equal(analysis.unknown,0);assert.equal(analysis.wrong,0);assert.equal(analysis.wrongRate,0);assert.equal(f.store.candidates().length,0);
 }finally{f.close();}
});

test("exam worker carries per-paper upload notes into each page and never starts archived queued pages",async t=>{
 const f=setup();try{
  const note="本卷题号上的叉表示取消，答案旁叉仍判错。",exams=f.store.exams;
  const paper=exams.reserve({note,pages:[{sha:"2".repeat(64),bytes:100},{sha:"3".repeat(64),bytes:100}]});
  f.store.db.prepare("UPDATE exam_pages SET status='queued' WHERE exam_id=?").run(paper.exam.id);
  t.mock.method(exams as unknown as {aiImage:(id:string)=>unknown},"aiImage",async(id:string)=>({fileId:id,mimeType:"image/jpeg",base64:jpeg()}));
  const contexts:string[]=[],ai:StructuredAI={async run(task,schema,metadata){
   assert.equal(task,"read_marked_exam");assert.equal((metadata as {uploadNote:string}).uploadNote,note);contexts.push(note);
   return schema.parse({coverage:"complete",note:"已核题号处取消标记",questions:[{label:"第1题",question:"填空 () ()",studentAnswer:"",teacherMark:"整题题号黑叉，已取消",expectedAnswer:"",correction:"",verdict:"excluded",confident:true,knowledgePoints:[],cause:"原因待确认",causeExplanation:""}]});
  }};
  const worker=new PracticeWorker(f.store,()=>ai);await worker.tick();await worker.tick();assert.equal(contexts.length,2);
  assert.ok(exams.detail(paper.exam.id).questions.every(q=>q.verdict==="excluded"));
  const queued=exams.reserve({pages:[{sha:"4".repeat(64),bytes:100}]});f.store.db.prepare("UPDATE exam_pages SET status='queued' WHERE exam_id=?").run(queued.exam.id);exams.archive(queued.exam.id,parent.id);
  assert.equal(await worker.tick(),false);assert.equal(contexts.length,2);
 }finally{f.close();}
});

for(const wrapped of [false,true])for(const historical of [false,true])test(`exam ${wrapped?'wrapped limit':'invalid'} whole-page output switches to located reading ${historical?'on historical retry':'in the same attempt'}`,async t=>{
 const f=setup();try{
  const exams=f.store.exams,paper=exams.reserve({pages:[{sha:'9'.repeat(64),bytes:100}]});const id=paper.pages[0].id;
  f.store.db.prepare("UPDATE exam_pages SET status='queued',attempts=? WHERE id=?").run(historical?3:0,id);
  if(historical)f.homework.db.prepare("INSERT INTO homework_ai_calls(day,task,phase,homework_date,title,page_id,attempt,started_at,status,error_code) VALUES(?,'read_marked_exam','recognition',?,'模拟',?,3,?,'failed',?)").run(f.store.today(),f.store.today(),id,new Date().toISOString(),wrapped?'AI_RECOVERY_FAILED':'INVALID_RESULT');
  t.mock.method(exams as unknown as {aiImage:(id:string)=>unknown},'aiImage',async(fileId:string)=>({fileId,mimeType:'image/jpeg',base64:jpeg()}));
  let whole=0;const calls:string[]=[],ai:StructuredAI={async run(task,schema){calls.push(task);
   if(task==='read_marked_exam'){whole++;if(wrapped)throw new AIRecoveryError('NETWORK_ERROR','EXAM_OUTPUT_LIMIT');throw new AIServiceError('INVALID_RESULT',true,'bad shape');}
   if(task==='locate_exam_answers')return schema.parse({coverage:'complete',note:'',targets:[{label:'第1题',anchor:'模拟题',box:[10,10,300,300],slots:1}]});
   assert.equal(task,'transcribe_exam_answers');return schema.parse({groups:[{targetId:1,located:true,questions:[{part:'',question:'模拟题',studentAnswer:'2',teacherMark:'红勾',expectedAnswer:'',correction:'',knowledgePoints:[],cause:'原因待确认',causeExplanation:'',mark:'tick'}]}]});
  }};
  await exams.tick(new HomeworkExecution(f.homework,()=>ai));
  const detail=exams.detail(paper.exam.id);assert.equal(detail.exam.status,'已整理');assert.equal(detail.questions[0].verdict,'correct');assert.equal(whole,historical?0:1);assert.deepEqual(calls.slice(-2),['locate_exam_answers','transcribe_exam_answers']);
 }finally{f.close();}
});

test('exam malformed groups shrink to individual targets and resume only the unfinished child after restart',async t=>{
 const f=setup();try{
  const exams=f.store.exams,paper=exams.reserve({pages:[{sha:'8'.repeat(64),bytes:100}]});const id=paper.pages[0].id;
  f.store.db.prepare("UPDATE exam_pages SET status='queued' WHERE id=?").run(id);
  t.mock.method(exams as unknown as {aiImage:(id:string)=>unknown},'aiImage',async(fileId:string)=>({fileId,mimeType:'image/jpeg',base64:jpeg()}));
  const seen:number[][]=[];let whole=0,bad=true;
  const ai:StructuredAI={async run(task,schema,raw){
   if(task==='read_marked_exam'){whole++;throw new AIServiceError('INVALID_RESULT',true,'bad shape');}
   if(task==='locate_exam_answers')return schema.parse({coverage:'complete',note:'',targets:Array.from({length:5},(_,i)=>({label:'题'+(i+1),anchor:'模拟题'+(i+1),box:[10,10,300,300],slots:1}))});
   assert.equal(task,'transcribe_exam_answers');const targets=(raw as {targets:{targetId:number}[]}).targets;seen.push(targets.map(t=>t.targetId));
   if(targets.length===5)throw new AIRecoveryError('NETWORK_ERROR','RESPONSE_TIMEOUT');
   if(targets.length>1)throw new AIRecoveryError('EXAM_OUTPUT_LIMIT','NETWORK_ERROR');
   if(targets[0].targetId===3&&bad)throw new AIServiceError('NETWORK_ERROR',true,'模拟网络中断');
   return schema.parse({groups:targets.map(t=>({targetId:t.targetId,located:true,questions:[{part:'',question:'模拟题',studentAnswer:'2',teacherMark:'勾',expectedAnswer:'',correction:'',knowledgePoints:[],cause:'原因待确认',causeExplanation:'',mark:'tick'}]}))});
  }};
  await exams.tick(new HomeworkExecution(f.homework,()=>ai));await exams.tick(new HomeworkExecution(f.homework,()=>ai));assert.equal(exams.page(id).status,'failed');assert.match(exams.page(id).note,/模拟网络中断/);
  assert.equal(seen.filter(x=>x.length===1&&x[0]===1).length,1);assert.equal(seen.filter(x=>x.length===1&&x[0]===2).length,1);
  bad=false;exams.retry(id);await exams.tick(new HomeworkExecution(f.homework,()=>ai));
  assert.equal(exams.page(id).status,'done');assert.equal(exams.detail(paper.exam.id).questions.length,5);assert.equal(whole,1);
  assert.equal(seen.filter(x=>x.length===1&&x[0]===1).length,1);assert.equal(seen.filter(x=>x.length===1&&x[0]===3).length,3);assert.ok(exams.detail(paper.exam.id).questions.every(q=>q.verdict==='correct'));
 }finally{f.close();}
});

test('one unreadable target stops after the existing attempt limit; content restriction never triggers splitting',async t=>{
 for(const restricted of [false,true]){
  const f=setup();try{
   const exams=f.store.exams,paper=exams.reserve({pages:[{sha:'7'.repeat(64),bytes:100}]});const id=paper.pages[0].id;
   f.store.db.prepare("UPDATE exam_pages SET status='queued' WHERE id=?").run(id);
   t.mock.method(exams as unknown as {aiImage:(id:string)=>unknown},'aiImage',async(fileId:string)=>({fileId,mimeType:'image/jpeg',base64:jpeg()}));
   const calls:string[]=[],ai:StructuredAI={async run(task,schema){calls.push(task);
    if(restricted)throw new AIServiceError('EXAM_CONTENT_FILTER',false,'输出受限');
    if(task==='locate_exam_answers')return schema.parse({coverage:'complete',note:'',targets:[{label:'1',anchor:'模拟',box:[10,10,300,300],slots:1}]});
    throw new AIServiceError('INVALID_RESULT',true,'bad result');
   }};
   await exams.tick(new HomeworkExecution(f.homework,()=>ai));
   if(!restricted)await exams.tick(new HomeworkExecution(f.homework,()=>ai));
   assert.equal(exams.page(id).status,'failed');assert.equal(exams.page(id).attempts,restricted?1:2);
   assert.equal(calls.filter(c=>c==='read_marked_exam').length,1);assert.equal(calls.filter(c=>c==='transcribe_exam_answers').length,restricted?0:2);
   assert.match(exams.page(id).note,restricted?/输出受限/:/不符合格式/);assert.equal(exams.detail(paper.exam.id).questions.length,0);
  }finally{f.close();}
 }
});

for(const rescue of [true,false])test(`exam clipped answer expands across the row and ${rescue?'replaces the neighboring digit':'keeps an unresolved crop uncertain'}`,async t=>{
 const f=setup();try{
  const exams=f.store.exams,paper=exams.reserve({pages:[{sha:'6'.repeat(64),bytes:100}]});const id=paper.pages[0].id;
  f.store.db.prepare("UPDATE exam_pages SET status='queued' WHERE id=?").run(id);
  const regions:number[][]=[];t.mock.method(exams as unknown as {aiImage:(id:string,region?:number[])=>unknown},'aiImage',async(fileId:string,region?:number[])=>{if(region)regions.push(region);return{fileId,mimeType:'image/jpeg',base64:jpeg()};});
  let reads=0;const ai:StructuredAI={async run(task,schema){
   if(task==='read_marked_exam')throw new AIServiceError('INVALID_RESULT',true,'shape');
   if(task==='locate_exam_answers')return schema.parse({coverage:'complete',note:'',targets:[{label:'第4题',anchor:'绳长4米，求半径',box:[400,400,700,450],slots:1}]});
   assert.equal(task,'transcribe_exam_answers','clipped groups must not send neighboring digits to pencil recovery');reads++;
   const clipped=reads===1||!rescue;
   return schema.parse({groups:[{targetId:1,located:true,questions:[{part:'',question:'绳长4米，求半径',studentAnswer:clipped?'9':'4米',teacherMark:clipped?'本题作答格被裁切，仅见下一行数字':'本题答案4米旁有勾',mark:'tick',correction:'',expectedAnswer:'',knowledgePoints:[],cause:'原因待确认',causeExplanation:''}]}]});
  }};
  await exams.tick(new HomeworkExecution(f.homework,()=>ai));const q=exams.detail(paper.exam.id).questions[0];
  assert.equal(reads,2);assert.deepEqual(regions.at(-1),[0,315,1000,535]);assert.equal(q.studentAnswer,rescue?'4米':'');assert.equal(q.verdict,rescue?'correct':'uncertain');assert.equal(exams.page(id).coverage,rescue?'complete':'partial');
 }finally{f.close();}
});

test('reread can repair raw AI text and append overlooked in-text tasks without overwriting parent decisions',()=>{
 const f=setup();try{
  const exams=f.store.exams,paper=exams.reserve({pages:[{sha:'5'.repeat(64),bytes:100}]});const page=paper.pages[0].id;
  const item={label:'填空(1)',question:'模拟题',studentAnswer:'邻题数字',teacherMark:'作答处被裁切',expectedAnswer:'',correction:'',verdict:'uncertain',confident:false,knowledgePoints:[],cause:'原因待确认',causeExplanation:''};
  const result=(questions:unknown[])=>({coverage:'complete',note:'',questions});exams.savePage(page,result([item]));const old=exams.detail(paper.exam.id).questions[0];
  const repaired={...item,studentAnswer:'4米',teacherMark:'本空红勾',verdict:'correct',confident:true};
  const embedded={...repaired,label:'文中第1段括号',question:'关联词填写',studentAnswer:'不仅'};
  exams.savePage(page,result([embedded,repaired]));let rows=exams.detail(paper.exam.id).questions;
  assert.equal(rows.length,2);assert.equal(rows.find(q=>q.id===old.id)?.studentAnswer,'4米');assert.equal(f.store.db.prepare("SELECT count(*) n FROM analysis_cache WHERE key LIKE 'exam-raw-history:%'").get()?.n,1);
  exams.review(page,{id:old.id,revision:1,value:{...repaired,studentAnswer:'家长核对原答'}},parent.id);
  const audit=f.store.db.prepare('SELECT * FROM exam_reviews ORDER BY rowid').all();
  exams.savePage(page,result([{...repaired,studentAnswer:'AI重新读法'},embedded]));rows=exams.detail(paper.exam.id).questions;
  assert.equal(rows.find(q=>q.id===old.id)?.studentAnswer,'家长核对原答');assert.equal(rows.length,2);assert.deepEqual(f.store.db.prepare('SELECT * FROM exam_reviews ORDER BY rowid').all(),audit);
 }finally{f.close();}
});

test("generation and verification receive the same original answers and retest evidence",async()=>{
 const f=setup();try{f.seed();const p=f.store.create("数学",child),provider=fakeAI();let evidence:unknown;const ai:StructuredAI={async run(task,schema,metadata:any,images){if(task==="generate_practice")evidence=structuredClone(metadata.mistakes);if(task==="verify_practice"){assert.deepEqual(metadata.sourceMistakes,evidence);assert.equal(metadata.sourceMistakes[0].answer,"2");assert.equal(metadata.sourceMistakes[0].retest.attempts,0);assert.match(metadata.instructions,/原题参考答案/);}return provider.ai.run(task,schema,metadata,images);}};await new PracticeWorker(f.store,()=>ai).tick();assert.equal(f.store.view(p.id).status,"ready");assert.equal(f.reading.balance(),0);}finally{f.close();}
});
for(const approved of [true,false])test(`legacy draft is rechecked once with complete evidence, approval ${approved}`,async()=>{
 const f=setup();try{
  f.seed();const p=f.store.create("数学",child),row=f.store.row(p.id),sources=JSON.parse(row.sources),provider=fakeAI();
  const draft=await provider.ai.run("generate_practice",PracticePaperSchema,{subject:"数学",mistakes:sources},[]);
  const old=JSON.stringify({approved:false,checks:[]});f.homework.db.prepare('INSERT INTO analysis_cache VALUES(?,?)').run(`practice-generate-v1:${p.id}:1`,JSON.stringify(draft));f.homework.db.prepare('INSERT INTO analysis_cache VALUES(?,?)').run(`practice-verify-v1:${p.id}:1`,old);f.homework.db.prepare("UPDATE practice_tasks SET status='failed',attempts=1 WHERE id=?").run(p.id);
  f.store.retry(p.id,parent);const called:string[]=[];const ai:StructuredAI={async run(task,schema,metadata:any){called.push(task);assert.equal(task,"verify_practice","saved draft must not be regenerated");assert.deepEqual(metadata.candidate,draft);assert.equal(metadata.sourceMistakes[0].answer,"2");assert.equal(metadata.sourceMistakes[0].retest.attempts,0);return schema.parse({approved,checks:draft.questions.map(q=>({questionId:q.id,correct:approved,reason:approved?"来源证据完整，独立解答一致。":"独立解答与候选答案不同，仍拒绝。"}))});}};
  await new PracticeWorker(f.store,()=>ai).tick();assert.deepEqual(called,["verify_practice"]);assert.equal(f.store.view(p.id).status,approved?"ready":"failed");if(!approved){assert.equal(f.store.view(p.id).paper,null);assert.equal(f.store.view(p.id).retryAllowed,true);}
  assert.equal(f.homework.db.prepare('SELECT result FROM analysis_cache WHERE key=?').get(`practice-verify-v1:${p.id}:1`)!.result,old);assert.equal(f.homework.db.prepare("SELECT count(*) n FROM analysis_cache WHERE key LIKE ?").get(`practice-verify-v2:${p.id}:2:%`)!.n,1);assert.equal(f.reading.balance(),0);
 }finally{f.close();}
});

test("misses reinforce the original once per sheet, cap after two and clear on a full pass",async()=>{
 const f=setup();
 try{
  const id=f.seed(),weights:number[]=[];
  for(const [i,mode] of (["wrong","wrong","wrong","uncertain","correct"] as const).entries()){
   f.time("2026-11-"+(23+i));
   const provider=fakeAI(mode);
   const worker=new PracticeWorker(f.store,()=>provider.ai);
   const item=f.store.create("数学",child);
   await worker.tick();
   f.store.submit(item.id,{photos:[{name:"答卷",image:jpeg(i+1)}]},child);
   await worker.tick();
   const row=f.store.row(item.id);
   const grade=JSON.parse(row.result!) as PracticeGrade;
   if(mode==="wrong"){
    for(const a of grade.answers)a.verdict="wrong";
    f.store.saveGrade(row,grade);
    f.store.saveGrade(row,grade);
   }
   const source=f.store.candidates("数学").find(c=>c.id===id)!;
   assert.equal(source.stats.consecutiveWrongRounds,[1,2,3,3,0][i]);
   assert.equal(source.stats.rounds,i+1);
   weights.push(source.weight);
  }
  assert.ok(weights[1]>weights[0]);
  assert.equal(weights[2],weights[1]);
  assert.equal(weights[3],weights[2]);
  assert.ok(weights[4]<weights[0]);
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM practice_mistakes").get()?.n,0);
 }finally{f.close();}
});

test("household and room reservations rotate within subject, ignoring failed generation and unused source ids",()=>{
 const f=setup();
 try{
  const originals=Array.from({length:10},()=>f.seed());
  const a=f.store.create("数学",child);
  const b=f.store.enqueuePractice("数学","teacher","room");
  assert.ok(a.sources.every(s=>!f.store.view(b).sources.some(t=>t.id===s.id)));
  f.store.fail(f.store.row(b),"模拟中断");
  const first=a.sources[0].id;
  const questions=[1,2,3].map(n=>({id:"q"+n,sourceMistakeIds:[first],knowledgePoint:"加法",question:"计算",answer:"2",explanation:"加法",estimatedMinutes:5}));
  f.store.savePaper(f.store.row(a.id),{title:"课内",subject:"数学",questions});
  const next=f.store.selectSources("数学");
  assert.equal(next.length,4);
  assert.ok(next.every(s=>s.id!==first&&originals.includes(s.id)));
  assert.ok(next.some(s=>a.sources.some(x=>x.id===s.id)));
 }finally{f.close();}
});

test("unsubmitted paper expires only after fourteen Shanghai calendar days from publication",async()=>{
 const f=setup();
 try{
  f.seed();
  const worker=new PracticeWorker(f.store,()=>fakeAI().ai);
  const item=f.store.create("数学",child);
  f.time("2026-11-25"); await worker.tick();
  f.time("2026-12-08");
  assert.equal(f.store.view(item.id).expiresOn,"2026-12-08");
  assert.equal(f.store.view(item.id).status,"ready");
  f.time("2026-12-09");
  const expired=f.store.view(item.id);
  assert.equal(expired.status,"expired");assert.equal(expired.rewardEligible,false);
  assert.ok(expired.paper);assert.equal(expired.photos.length,0);
  assert.throws(()=>f.store.submit(item.id,{photos:[{name:"答卷",image:jpeg()}]},child),/过期/);
  assert.equal(f.store.row(item.id).version,0);
  const submitted=f.store.create("数学",child);await worker.tick();
  f.store.submit(submitted.id,{photos:[{name:"答卷",image:jpeg()}]},child);
  f.time("2027-01-01");
  assert.equal(f.store.view(submitted.id).status,"queued");
  await worker.tick();assert.equal(f.store.view(submitted.id).status,"graded");
 }finally{f.close();}
});

test("only explicit isolated slips get a modest selection discount, overridden by family cause and later misses",()=>{
 const f=setup();
 try{
  const id=f.seed();
  const db=f.store.db;
  const evidence=(reason:string)=>db.prepare("UPDATE grading_mistakes SET payload=json_set(payload,'$.causeExplanation',?) WHERE id=?").run(reason,id);
  const pick=()=>f.store.selectSources("数学")[0];
  const initial=pick().weight;
  for(const text of ["计算错误","可能是抄错数字","不是笔误，方法步骤还不熟","注意避免抄错","并没有抄错数字"]){
    evidence(text);assert.equal(pick().weight,initial);
  }
  evidence("计算过程正确，抄错了数字。");
  assert.equal(pick().weight,initial*.9);
  assert.equal(pick().id,id);
  assert.equal("slipHint" in pick(),false);
  f.store.analysis.saveEdit(id,{revision:0,tags:{cause:["概念理解"]}},parent.id);
  assert.equal(pick().weight,initial);
  f.store.analysis.saveEdit(id,{revision:1,tags:{cause:["笔误"]}},parent.id);
  assert.equal(pick().weight,initial*.9);
 }finally{f.close();}
});

test("review marks persist across readers, undo is shared, invalid batches roll back",()=>{
 const f=setup();
 try{
  const id=f.seed(),http=new PracticeHTTP(f.store);
  const read=()=>http.mistakes("数学",undefined,0).items[0];
  const entry={id,stamp:read().reviewStamp};
  const weight=f.store.candidates()[0].weight;
  assert.equal(read().reviewed,false);
  assert.throws(()=>f.store.markReviewed({reviewed:true,items:[entry,{...entry,id:randomUUID()}]},child),/重新打开/);
  assert.equal(read().reviewed,false);
  f.store.markReviewed({reviewed:true,items:[entry]},child);
  assert.equal(read().reviewed,true);
  assert.equal(new PracticeHTTP(f.store).mistakes("数学",undefined,0).items[0].reviewed,true);
  assert.equal(f.store.candidates()[0].weight,weight);
  f.store.markReviewed({reviewed:false,items:[entry]},parent);
  assert.equal(read().reviewed,false);
  assert.equal(read().reviewAgain,false);
  f.store.markReviewed({reviewed:true,items:[entry]},child);
  f.store.db.prepare("UPDATE grading_mistakes SET last_date=? WHERE id=?").run("2026-11-24",id);
  assert.equal(read().reviewAgain,true);
  assert.throws(()=>f.store.markReviewed({reviewed:true,items:[entry]},child),/重新打开/);
 }finally{f.close();}
});

test("only a newly wrong linked retest reopens a review, including when different sheets are graded on the same day",async()=>{
 const f=setup();
 try{
  const id=f.seed(),http=new PracticeHTTP(f.store);
  const worker=new PracticeWorker(f.store,()=>fakeAI("correct").ai);
  const paper=f.store.create("数学",child);await worker.tick();
  f.store.submit(paper.id,{photos:[{name:"模拟",image:jpeg()}]},child);await worker.tick();
  const row=f.store.row(paper.id),grade=JSON.parse(row.result!) as PracticeGrade;
  const other=f.seed();
  const all=()=>http.mistakes("数学",undefined,0).items;
  const get=(key=id)=>all().find(m=>m.id===key)!;
  const mark=()=>f.store.markReviewed({reviewed:true,items:all().map(m=>({id:m.id,stamp:m.reviewStamp}))},child);
  const before=get().reviewStamp;
  mark();
  for(const verdict of ["uncertain","blank","correct"] as const){
   grade.answers[0].verdict=verdict;f.store.saveGrade(row,grade);
   assert.equal(get().reviewed,true);
  }
  grade.answers[0].verdict="wrong";f.store.saveGrade(row,grade);
  assert.equal(get().reviewed,false);assert.equal(get().reviewAgain,true);
  assert.equal(get(other).reviewed,true);
  assert.throws(()=>f.store.markReviewed({reviewed:true,items:[{id,stamp:before}]},child),/重新打开/);
  mark();f.store.saveGrade(row,grade);
  assert.equal(get().reviewed,true);
  grade.answers[0].verdict="correct";f.store.saveGrade(row,grade);
  assert.equal(get().reviewed,true);
  grade.answers[1].verdict="wrong";f.store.saveGrade(row,grade);
  assert.equal(get().reviewAgain,true);
  mark();
  const next=f.store.enqueuePractice("数学","teacher","room");
  f.store.savePaper(f.store.row(next),JSON.parse(row.paper!));
  f.store.submit(next,{photos:[{name:"模拟第二份",image:jpeg(2)}]},child);
  f.store.saveGrade(f.store.row(next),grade);
  assert.equal(get().reviewAgain,true);assert.equal(get(other).reviewed,true);
  assert.equal(all().length,2);
 }finally{f.close();}
});

test("family supplements keep the current sheet's pages, reject stale or unrelated pages and never double reward",async()=>{
  const f=setup();
  try {
    f.seed();
    const unclear=fakeAI("uncertain"),worker=new PracticeWorker(f.store,()=>unclear.ai);
    const paper=f.store.create("数学",child);
    await worker.tick();
    const page=(n:number)=>({name:"page-"+n+".jpg",image:jpeg(n)});
    const submit=(previous:string[],keep:string[],n:number)=>
      submitFamilyPages(f.store,paper.id,{previous,keep,photos:[page(n)]},child);
    const first=submit([],[],1);
    const original=first.photos.map(p=>p.id);
    assert.equal(original.length,1);
    assert.throws(()=>submit(original,original,2),/正在批改/);
    await worker.tick();
    assert.equal(f.reading.balance(),0);
    assert.throws(()=>submit([],[],2),/已更新/);
    assert.throws(()=>submit(original,[randomUUID()],2),/只能保留/);
    assert.throws(()=>submit(original,original,1),/重复照片/);
    const second=submit(original,original,2);
    assert.deepEqual(second.photos.map(p=>p.name),["page-1.jpg","page-2.jpg"]);
    assert.equal(f.store.photos(paper.id).length,2);
    await worker.tick();
    const both=second.photos.map(p=>p.id);
    assert.throws(()=>submitFamilyPages(f.store,paper.id,{previous:both,keep:both,photos:[page(3),page(4)]},child),/最多/);
    const corrected=submit(both,[both[0]],3);
    assert.deepEqual(corrected.photos.map(p=>p.name),["page-1.jpg","page-3.jpg"]);
    assert.equal(f.store.photos(paper.id).length,3);
    const complete=fakeAI();
    await new PracticeWorker(f.store,()=>complete.ai).tick();
    assert.equal(f.store.view(paper.id).status,"graded");
    assert.equal(f.reading.balance(),2);
    const ids=corrected.photos.map(p=>p.id);
    assert.throws(()=>f.store.submit(paper.id,{photos:[page(4)]},child),/已完成批改/);
    const oldDay=f.store.row(paper.id).reward_day;
    f.time("2026-11-24");
    const extra=submit(ids,ids,4);
    assert.equal(extra.photos.length,3);
    const again=fakeAI("wrong");
    await new PracticeWorker(f.store,()=>again.ai).tick();
    assert.equal(f.store.view(paper.id).status,"graded");
    assert.equal(f.store.view(paper.id).result?.answers[0].verdict,"wrong");
    assert.equal(f.store.row(paper.id).reward_day,oldDay);
    assert.equal(f.store.view(paper.id).rewarded,2);
    assert.equal(f.store.rewards.next(f.store.today()),2);
    f.store.syncRewards();
    assert.equal(f.reading.balance(),2);
  } finally { f.close(); }
});

test("a stray ID cannot stop the rest of a new family worksheet or shift its marks",async()=>{
 const f=setup();
 try{
  f.seed();
  const good=fakeAI();
  const ai:StructuredAI={async run(task,schema,metadata,images,scope){
   const value:any=await good.ai.run(task,schema,metadata,images,scope);
   if(task==="grade_practice" && scope?.round==="two")value.answers[0].questionId="unrelated";
   return value;
  }};
  const worker=new PracticeWorker(f.store,()=>ai),p=f.store.create("数学",child);
  await worker.tick();
  f.store.submit(p.id,{photos:[{name:"模拟卷",image:jpeg()}]},child);
  await worker.tick();
  const view=f.store.view(p.id);
  assert.equal(view.status,"graded");
  assert.deepEqual(view.result!.answers.map(a=>[a.questionId,a.verdict]),[["q1","uncertain"],["q2","correct"],["q3","correct"]]);
  assert.equal(f.reading.balance(),0);
 } finally {f.close();}
});

test("practice views read both cached passes for this submission only, without grading again",async()=>{
 const f=setup();
 try{
  f.seed();
  const provider=fakeAI("uncertain"),worker=new PracticeWorker(f.store,()=>provider.ai);
  const p=f.store.create("数学",child);
  await worker.tick();
  f.store.submit(p.id,{photos:[{name:"原卷",image:jpeg()}]},child);
  await worker.tick();
  const original=f.store.row(p.id),calls=provider.calls.length;
  const answer=()=>f.store.view(p.id).result!.answers[0];
  assert.deepEqual(answer().rounds?.map(r=>r?.studentAnswer),["1","9"]);
  assert.equal(answer().rounds?.[1]?.expectedAnswer,undefined);
  assert.equal(f.store.view(p.id,undefined,true).result!.answers[0].rounds?.[1]?.expectedAnswer,"1");
  assert.equal(f.store.row(p.id).result,original.result);
  assert.equal(provider.calls.length,calls);
  f.store.db.prepare("UPDATE analysis_cache SET key=? WHERE key=?").run(
    "practice-grade-v5:"+p.id+":0:two","practice-grade-v5:"+p.id+":"+original.version+":two");
  assert.equal(answer().rounds?.[1],null);
  f.store.reviewAnswer(p.id,"q1",{verdict:"correct",studentAnswer:"1",expectedAnswer:"1",reason:"已对照原卷"},parent);
  assert.equal(answer().rounds,undefined);
 }finally{f.close();}
});

test("two corroborating medium reads grade a submission once, but disputed ink still blocks settlement",async()=>{
 for(const mode of ["wrong","uncertain"] as const){
  const f=setup();
  try{
   const source=f.seed(),provider=fakeAI(mode,"medium"),worker=new PracticeWorker(f.store,()=>provider.ai);
   const paper=f.store.create("数学",child);
   await worker.tick();
   f.store.submit(paper.id,{photos:[{name:"模拟答卷",image:jpeg()}]},child);
   await worker.tick();
   const result=f.store.view(paper.id).result!;
   assert.deepEqual(result.answers.map(a=>a.verdict),[mode,"correct","correct"]);
   assert.equal(provider.calls.filter(t=>t==="grade_practice").length,2);
   assert.equal(f.store.stats(source,"curricular")[mode],1);
   f.store.syncRewards();
   assert.equal(f.reading.balance(),mode==="wrong"?2:0);
  }finally{f.close();}
 }
});

import {recordFamilyMistake} from "../src/server/practice/family-mistake";
import {needsReinforcement,rotatePracticeSources} from "../src/domain/practice";

test("family skill reports are standalone, auditable and spaced until two passed retests",async()=>{
 const f=setup();
 try{
  const input={subject:"数学",scope:"curricular",label:"除法竖式",question:"列竖式计算 4321÷21。",
    expectedAnswer:"205余16",studentAnswer:"未算出",knowledgePoints:["除法竖式"],explanation:"商的十位需要写 0。",
    solutionSteps:"43 除以 21 得 2 余 1，落下 2 后不够除，商 0。再落下 1，121 除以 21 得 5 余 16。",nextStep:"用乘法验算。"} as const;
  const report={...input,knowledgePoints:[...input.knowledgePoints]};
  const id=recordFamilyMistake(f.store,report,"test-delegate");
  assert.equal(recordFamilyMistake(f.store,report,"test-delegate"),id);
  assert.throws(()=>recordFamilyMistake(f.store,{...report,expectedAnswer:"0"},"test-delegate"));
  assert.equal(f.store.db.prepare("SELECT count(*) n FROM practice_audit WHERE target=?").get(id)?.n,1);
  const page=new PracticeHTTP(f.store).mistakes("数学","curricular",0);
  assert.equal(page.total,1);
  assert.equal(page.items[0].provenance?.kind,"family");
  assert.equal(page.items[0].question.solutionSteps,input.solutionSteps);
  assert.equal(page.items[0].pageId,"");
  assert.equal(page.items[0].occurrences,1);
  for(let i=0;i<6;i++)f.seed();
  const [focus,other]=f.store.selectSources("数学");
  assert.equal(focus.id,id);
  const rival={...other,weight:100};
  assert.equal(rotatePracticeSources([rival,focus],[])[0].id,id);
  assert.equal(rotatePracticeSources([rival,focus],[new Set([id])])[0].id,rival.id);
  const passed={...focus,stats:{...focus.stats,consecutivePasses:2}};
  assert.equal(needsReinforcement(passed),false);
  assert.equal(rotatePracticeSources([rival,passed],[])[0].id,rival.id);
  const paper=f.store.create("数学",child);
  const provider=fakeAI();
  const ai:StructuredAI={async run(task,schema,metadata:any,images){
   if(task==="generate_practice"){
    assert.equal(metadata.mistakes[0].reinforce,true);
    if(!metadata.repair)return provider.ai.run(task,schema,{...metadata,mistakes:metadata.mistakes.slice(1)},images);
    assert.deepEqual(metadata.repair[0].question.sourceMistakeIds,[id]);
    return schema.parse({questions:[{...metadata.repair[0].question,question:"列竖式计算 4201÷21。",
      answer:"200余1",explanation:"42÷21=2，两次落下的数都不够除，各商0，余1。"}]});
   }
   return provider.ai.run(task,schema,metadata,images);
  }};
  await new PracticeWorker(f.store,()=>ai).tick();
  const view=f.store.view(paper.id);
  assert.equal(view.status,"ready");
  assert.equal(view.sources.find(s=>s.id===id)?.photoUrl,null);
  assert.deepEqual(view.paper!.questions[0].sourceMistakeIds,[id]);
  assert.equal(provider.calls.filter(c=>c==="verify_practice").length,2);
  assert.equal(f.reading.balance(),0);
 }finally{f.close();}
});

test("same written target across slots counts, matching keys and incidental results do not",()=>{
 const check=(subject:string,...answers:string[])=>[...repeatedAnswers({subject,questions:answers.map((answer,i)=>({id:String(i+1),answer}))})];
 assert.deepEqual(check("语文","（1）清晨；（2）春暖花开","答案：“春 暖 花 开”。","清晨"),[["2",1],["3",1]]);
 assert.deepEqual(check("英语","Spring","spring.","The sun is bright.","the sun is bright!"),[["2",1],["4",3]]);
 assert.deepEqual(check("语文","B","Ｂ","正确","正确","山；水","山；林"),[]);
 assert.deepEqual(check("英语","A","A","Yes","yes","is","is"),[]);
 assert.deepEqual(check("数学","16","16","直角","直角"),[]);
});

for(const mode of ["changed","stillRepeated","newCollision"] as const){
 test("practice checks the whole paper even after independent approval and one repair: "+mode,async()=>{
  const f=setup();
  try{
   f.seed("语文");
   const p=f.store.create("语文",child);
   let checks=0,repairs=0;
   const ai:StructuredAI={async run(task,schema,metadata:any){
    if(task==="verify_practice"){
     checks++;
     assert.match(metadata.instructions,/整卷交叉检查/);
     return schema.parse({approved:true,checks:metadata.candidate.questions.map((q:any)=>({questionId:q.id,correct:true,reason:"逐题检查成立"}))});
    }
    assert.equal(task,"generate_practice");
    assert.match(metadata.instructions,/整卷交叉检查/);
    if(!metadata.repair){
     const entries=[["看拼音写词语 chūn nuǎn huā kāi。","春暖花开"],["根据拼音写词语 rì chū。","日出"],["改正错字，写出完整词语：春暖花凯。","春暖花开。"]];
     return schema.parse({title:"模拟词语练习",subject:"语文",questions:entries.map(([question,answer],i)=>({
       question,answer,knowledgePoint:"词语书写",sourceMistakeIds:[metadata.mistakes[0].id],
       id:"q"+i,explanation:"根据字义判断用字。",estimatedMinutes:4}))});
    }
    repairs++;
    assert.deepEqual(metadata.repair.map((r:any)=>r.question.id),["q2"]);
    assert.match(metadata.repair[0].reason,/第1题/);
    assert.deepEqual(metadata.retainedAnswers,["春暖花开","日出"]);
    const answer=mode==="changed"?"百花齐放":mode==="newCollision"?"日出":"春暖花开";
    return schema.parse({questions:[{...metadata.repair[0].question,question:"按拼音写词语："+(mode==="changed"?"bǎi huā qí fàng":mode==="newCollision"?"rì chū":"chūn nuǎn huā kāi"),answer}]});
   }};
   await new PracticeWorker(f.store,()=>ai).tick();
   const row=f.store.row(p.id);
   assert.equal(repairs,1);assert.equal(checks,2);
   if(mode==="changed"){
    assert.equal(row.status,"ready");
    assert.deepEqual(JSON.parse(row.paper!).questions.map((q:any)=>q.answer),["春暖花开","日出","百花齐放"]);
   }else{
    assert.equal(row.status,"failed");assert.equal(row.paper,null);
    assert.match(row.note,/第 3 题.*重复/);
   }
   assert.equal(f.reading.balance(),0);
  }finally{f.close();}
 });
}

test("retrying an interrupted second practice pass gets a fresh fallback without re-reading pass one",async()=>{
 const f=setup();
 try{
  f.seed();
  const good=fakeAI(),rounds:string[]=[];
  const ai:StructuredAI={async run(task,schema,metadata,images,scope){
   if(task==="grade_practice"){
    rounds.push(scope!.round!);
    if(scope!.round==="two")throw new AIRecoveryError("NETWORK_ERROR","INCOMPLETE_RESPONSE");
   }
   return good.ai.run(task,schema,metadata,images,scope);
  }};
  const worker=new PracticeWorker(f.store,()=>ai),p=f.store.create("数学",child);
  await worker.tick();
  f.store.submit(p.id,{photos:[{name:"模拟答卷",image:jpeg()}]},child);
  await worker.tick();
  assert.equal(f.store.row(p.id).status,"failed");
  assert.equal(f.reading.balance(),0);
  await worker.tick();
  assert.deepEqual(rounds,["one","two"]);
  f.store.retry(p.id,parent);
  await worker.tick();
  assert.equal(f.store.row(p.id).status,"graded");
  assert.deepEqual(rounds,["one","two","two:v1:attempt2"]);
  assert.equal(f.store.row(p.id).version,1);
  f.store.syncRewards();
  assert.equal(f.reading.balance(),2);
 }finally{f.close();}
});
