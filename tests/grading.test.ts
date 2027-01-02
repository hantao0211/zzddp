import { selectGradingLessons } from "../src/server/homework/grading-guidance";
import { verifiedRewriteSpelling } from "../src/domain/grading-verification";
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HomeworkStore } from "../src/server/homework/store";
import { LearnedMemories } from "../src/server/homework/memory";
import { HomeworkGrader } from "../src/server/homework/grader";
import { DailyReportSchema } from "../src/domain/homework";
import { GradingQuestionSchema, reconcileQuestion, equivalentAnswer, readAutoGrading } from "../src/domain/grading";
import { AIRecoveryError, AIServiceError, type StructuredAI } from "../src/server/ai/provider";
import { initializeColumnLessons } from "../src/server/homework/grading-lessons";
import { COPY_COLUMN_CHECK, possibleColumnMixups } from "../src/domain/copy-column-check";
const date = "2026-11-17";
function queueSyntheticUpload(store: HomeworkStore, date: string, subject: string, title: string, hash: string) {
  const u = store.begin({ date, kind: "homework", files: [{ name: "synthetic.png", size: 1, sha256: hash.repeat(64) }] });
  const file = u.files[0].id, page = file + "-p1"; store.stored(file, "image/png"); store.setPages(file, [{ id: page, file_id: file, number: 1 }]); store.finalize(u.id);
  const job = store.claim()!; store.recognized(job, { pages: [{ fileId: page, readable: true, subject, book: title, printedPage: "12", content: "模拟算式", uncertainties: [] }] }, [subject], false, 0, "Synthetic fixture"); store.db.exec("UPDATE jobs SET status='done'");
  return { u, page };
}
function fixture(convention?: string, subject: "数学" | "语文" | "英语" = "数学", title = "模拟数学") {
  const directory = mkdtempSync(join(tmpdir(), "xiaobu-grade-")), store = new HomeworkStore(directory, Date.now, null, false, true);
  const { u, page } = queueSyntheticUpload(store, date, subject, title, "a");
  if (convention) {
    const saved = new LearnedMemories(store).remember([{kind:"homework_grading",trigger:subject === "语文" ? "家默" : "符号",subject,summary:convention,evidenceQuote:convention,confirmationQuote:null,replacesMemoryId:null}],convention,date,[],true);
    assert.equal(saved.saved.length, 1);
  }
  store.transaction(() => store.grading.queueDay(date, null));
  return { store, directory, page, u, close() { store.close(); rmSync(directory, { recursive: true, force: true }); } };
}
function question(page: string, verdict: "correct" | "wrong" = "wrong") { return GradingQuestionSchema.parse({ kind: "objective", label: "第1题", question: "2+3=?", studentAnswer: verdict === "wrong" ? "6" : "5", expectedAnswer: "5", verdict, confidence: "high", explanation: "2和3相加等于5。", knowledgePoints: ["整数加法"], cause: "计算错误", causeExplanation: "可能在相加时多算了1。", nextStep: "分两步数一数，再检查总数。", evidence: [{ fileId: page, page: 1, excerpt: "模拟手写答案" }] }); }
test("grading configuration and reconciliation require two agreeing objective answers; subjective and disagreements do not become errors", () => {
  assert.equal(readAutoGrading({}), false); assert.throws(() => readAutoGrading({ ASSISTANT_AUTO_GRADING: "yes" }));
  assert.equal(equivalentAnswer("\\frac{2}{4}", "1/2"), true); assert.equal(equivalentAnswer("1/0", "1/2"), false);
  const first = question("page"), check = { ...first, questionId: "q" };
  assert.equal(reconcileQuestion("q", first, check).verdict, "wrong");
  assert.equal(reconcileQuestion("q", first, { ...check, verdict: "correct" }).verdict, "uncertain");
  assert.equal(reconcileQuestion("q", first, { ...check, studentAnswer: "5" }).verdict, "uncertain");
  const right = question("page", "correct");
  assert.equal(reconcileQuestion("q", right, { ...right, questionId: "q", expectedAnswer: "2+3=5" }).verdict, "correct", "independent correct verdicts must not be rejected for reference wording alone");
  assert.equal(reconcileQuestion("q", { ...right, studentAnswer: "图中涂色表示1/2", expectedAnswer: "1/2" }, { ...right, questionId: "q", studentAnswer: "涂了2/4", expectedAnswer: "2/4" }).verdict, "correct", "two high-confidence correct interpretations with equivalent references may describe a drawing differently");
  assert.equal(reconcileQuestion("q", { ...right, studentAnswer: "3，2，5", expectedAnswer: "3/8+2/8=5/8" }, { ...right, questionId: "q", studentAnswer: "3，2，5", expectedAnswer: "5/8" }).verdict, "correct", "a list of fill-in values must not be mistaken for a single number");
  const visual = { ...right, label: "涂色题", question: "在图中涂色表示1/3+1/3", studentAnswer: "六等份涂了四份", expectedAnswer: "涂色表示2/3（六份涂四份）" };
  assert.equal(reconcileQuestion("q", visual, { ...right, questionId: "q", studentAnswer: "涂了2/3", expectedAnswer: "涂色2/3（涂四份）" }).verdict, "correct");
  assert.equal(reconcileQuestion("q", visual, { ...right, questionId: "q", studentAnswer: "涂了1/3", expectedAnswer: "涂色1/3" }).verdict, "uncertain");
  assert.equal(reconcileQuestion("q", right, { ...right, questionId: "q", studentAnswer: "6", expectedAnswer: "5" }).verdict, "uncertain", "internally contradictory numeric judgments must never be accepted");
  assert.equal(reconcileQuestion("q", first, { ...check, kind: "subjective" }).verdict, "feedback");
});
for (const disagree of [false, true]) test(`grading pipeline ${disagree ? "disagreement" : "verified wrong"}: blind verification, persistent book, dedup and immutable originals`, async () => {
  const convention = "平时练习上的圈表示老师留的批注，判题时另看孩子的笔迹。";
  const f = fixture(convention); let firstCalls = 0, verifyCalls = 0;
  const raw = f.store.upload(f.u.id)!.result;
  const ai: StructuredAI = { async run(task, schema, metadata) {
    const payload = metadata as { familyRules?: unknown; source?: {familyRules?: unknown} };
    assert.deepEqual(task === "grade_homework" ? payload.familyRules : payload.source?.familyRules, [{subject:"数学",convention}]);
    if (task === "grade_homework") { assert.deepEqual((metadata as { pages: unknown }).pages, [{ fileId: f.page, page: 1 }]); firstCalls++; return schema.parse({ scopeComplete: true, note: "", questions: [question(f.page)] }); }
    assert.equal(task, "verify_homework_grading"); verifyCalls++;
    const input = metadata as { questions: { questionId: string; verdict?: unknown; expectedAnswer?: unknown; studentAnswer?: unknown }[] };
    assert.ok(input.questions.every(q => q.verdict === undefined && q.expectedAnswer === undefined && q.studentAnswer === undefined && !("evidence" in q) && !("label" in q) && !("question" in q)));
    return schema.parse({ scopeComplete: true, omittedLabels: [], checks: [{ ...question(f.page), questionId: input.questions[0].questionId, verdict: disagree ? (metadata as { source?: { focus?: boolean } }).source?.focus ? "uncertain" : "correct" : "wrong" }] });
  } };
  const grader = new HomeworkGrader(f.store, () => ai, { images: () => [{ fileId: f.page, mimeType: "image/png", base64: "synthetic" }] });
  try {
    assert.equal(await grader.tick(), true);
    const summary = f.store.grading.summary(date); assert.equal(summary.pending, 0); assert.equal(summary.wrong, disagree ? 0 : 1); assert.equal(summary.uncertain, 0); assert.equal(summary.passedWithNote, disagree ? 1 : 0);
    const book = f.store.grading.mistakes(null); assert.equal(book.total, disagree ? 0 : 1);
    f.store.transaction(() => f.store.grading.queueDay(date, null)); assert.equal(await grader.tick(), false);
    assert.equal(firstCalls, 1); assert.equal(verifyCalls, disagree ? 3 : 1); assert.equal(f.store.upload(f.u.id)!.result, raw);
    if (disagree) {
      const batch = f.store.grading.results(date).batches[0];
      assert.deepEqual(batch.readings?.[batch.result!.questions[0].id].map(r => r.stage), ["inspection", "verification", "focusOne", "focusTwo"]);
    }
    if (!disagree) {
      assert.equal(book.items[0].question.cause, "计算错误"); assert.equal(book.items[0].occurrences, 1);
      assert.equal(f.store.grading.mistakes("英语").total, 0);
      const open = new HomeworkStore(f.directory, Date.now, null, false, true); assert.equal(open.grading.mistakes("数学").total, 1); open.close();
    }
  } finally { f.close(); }
});
test("failed grading keeps receipts intact and bounded retries preserve budget", async () => {
  const f = fixture();
  try {
    const run = f.store.grading.claim()!; f.store.grading.fail(run, false, false);
    assert.equal(f.store.grading.summary(date).failed, 1); assert.equal(f.store.view(f.u.id).status, "processed");
    assert.equal(f.store.grading.retry(date), 1); assert.ok(f.store.grading.claim()); assert.equal(f.store.grading.claim(), undefined);
  } finally { f.close(); }
});

test("a parent page retry queues exactly one eligible failed run on its own date", () => {
  const f = fixture();
  try {
    const run = f.store.grading.claim()!;
    f.store.grading.fail(run,false,false);
    f.store.db.prepare("INSERT INTO grading_runs(id,date,primary_page_id,source,status,created_at,updated_at) SELECT 'sibling',date,'second-page',source,'failed',created_at,updated_at FROM grading_runs WHERE id=?").run(run.id);
    assert.equal(f.store.grading.retry("2026-11-16",run.id),0);
    assert.equal(f.store.grading.retry(date,"unknown"),0);
    assert.equal(f.store.grading.retry(date,run.id),1);
    assert.equal(f.store.grading.retry(date,run.id),0);
    assert.equal(f.store.grading.summary(date).failed,1);
    f.store.db.exec("UPDATE grading_runs SET attempts=6 WHERE id='sibling'");
    assert.equal(f.store.grading.retry(date,"sibling"),0);
    f.store.db.exec("UPDATE grading_runs SET attempts=2,active=0 WHERE id='sibling'");
    assert.equal(f.store.grading.retry(date,"sibling"),0);
  } finally { f.close(); }
});

test("superseded grading cannot create a current mistake and forged photo references are rejected", async () => {
  const f = fixture();
  try {
    const run = f.store.grading.claim()!;
    f.store.db.prepare("UPDATE grading_runs SET active=0 WHERE id=?").run(run.id);
    f.store.grading.save(run, { version: "grading-v1", scopeComplete: true, note: "", questions: [reconcileQuestion("q", question(f.page), { ...question(f.page), questionId: "q" })] });
    assert.equal(f.store.grading.mistakes(null).total, 0);
    f.store.transaction(() => f.store.grading.queueDay(date, null));
    f.store.db.prepare("UPDATE grading_runs SET status='queued' WHERE id=?").run(run.id);
    const grader = new HomeworkGrader(f.store, () => ({ async run(task, schema) { assert.equal(task, "grade_homework"); return schema.parse({ scopeComplete: true, note: "", questions: [question("foreign-page")] }); } }), { images: () => [] });
    await grader.tick(); assert.equal(f.store.grading.mistakes(null).total, 0); assert.equal(f.store.grading.summary(date).pending, 1);
  } finally { f.close(); }
});

test("publishing a processed report queues automatic grading without changing its receipt status", () => {
  const f = fixture(); let closed = false;
  try {
    f.store.db.exec("DELETE FROM grading_runs");
    const revision = f.store.revision(date);
    f.store.publish({ id: -1, date, revision, kind: "organize", upload_id: null, attempts: 1 }, null, "waiting_memo", "等待备忘录");
    assert.equal(f.store.grading.summary(date).pending, 1);
    assert.equal(f.store.snapshot(date).status, "waiting_memo");
    f.store.grading.claim(); f.store.close(); closed = true;
    const reopened = new HomeworkStore(f.directory, Date.now, null, false, true);
    assert.ok(reopened.grading.claim(), "an interrupted grading run recovers after restart"); reopened.close();
  } finally { if (!closed) f.store.close(); rmSync(f.directory, { recursive: true, force: true }); }
});

test("a corrected reading of the same source withdraws the former mistake rather than leaving an OCR ghost", () => {
  const f = fixture();
  try {
    const run = f.store.grading.claim()!;
    const wrong = question(f.page);
    f.store.grading.save(run, { version: "grading-v1", scopeComplete: true, note: "", questions: [reconcileQuestion("q", wrong, { ...wrong, questionId: "q" })] });
    assert.equal(f.store.grading.mistakes(null).total, 1);
    const correct = question(f.page, "correct");
    f.store.grading.save(run, { version: "grading-v1", scopeComplete: true, note: "", questions: [reconcileQuestion("q", correct, { ...correct, questionId: "q" })] });
    assert.equal(f.store.grading.mistakes(null).total, 0);
    assert.equal((f.store.db.prepare("SELECT COUNT(*) AS n FROM grading_mistakes WHERE status='withdrawn'").get() as { n: number }).n, 1);
  } finally { f.close(); }
});

test("two targeted independent rechecks can resolve an OCR disagreement without creating a false mistake", async () => {
  const f = fixture(); let focused = 0, active = 0, peak = 0;
  const grader = new HomeworkGrader(f.store, () => ({ async run(task, schema, metadata) {
    if (task === "grade_homework") return schema.parse({ scopeComplete: true, note: "", questions: [{ ...question(f.page), verdict: "uncertain", confidence: "low" }] });
    const input = metadata as { source: { focus?: boolean }; questions: { questionId: string }[] };
    if (input.source.focus) { focused++; active++; peak = Math.max(peak, active); await new Promise(resolve => setTimeout(resolve, 15)); active--; }
    return schema.parse({ scopeComplete: true, omittedLabels: [], checks: [{ ...(input.source.focus ? question(f.page, "correct") : { ...question(f.page), verdict: "uncertain", confidence: "low" }), questionId: input.questions[0].questionId }] });
  } }), { images: () => [] });
  try { await grader.tick(); assert.equal(focused, 2); assert.equal(peak, 2, "Independent targeted rechecks can run together"); assert.equal(f.store.grading.summary(date).correct, 1); assert.equal(f.store.grading.summary(date).uncertain, 0); assert.equal(f.store.grading.mistakes(null).total, 0); }
  finally { f.close(); }
});


test("grading failure reasons and stages persist, are safe to show, and survive retry and success", async () => {
  const f = fixture(); try {
    const grader = new HomeworkGrader(f.store, () => ({ async run() { throw new AIServiceError("INVALID_ENVELOPE", true, "private raw provider text must never appear"); } }), { images: () => [] });
    await grader.tick();
    const queued = f.store.grading.results(date).batches[0]; assert.equal(queued.status, "queued"); assert.equal(queued.failure!.code, "INVALID_ENVELOPE"); assert.equal(queued.failure!.stage, "inspection"); assert.match(queued.failure!.reason, /解析/); assert.ok(!JSON.stringify(queued).includes("private raw"));
    const row = f.store.db.prepare("SELECT * FROM grading_runs LIMIT 1").get() as any; f.store.grading.fail({ ...row, attempts: 3 }, true, false, { code: "INVALID_ENVELOPE", stage: "verification" });
    const failed = f.store.grading.results(date).batches[0]; assert.equal(failed.status, "failed"); assert.equal(failed.attempts, 3); assert.equal(failed.retryAllowed, true); assert.equal(failed.failure!.stage, "verification");
    assert.equal(f.store.grading.retry(date), 1); assert.equal(f.store.grading.results(date).batches[0].failure!.code, "INVALID_ENVELOPE", "Keep the last reason while retrying");
    f.store.grading.save(row, { version: "grading-v2", scopeComplete: true, note: "", questions: [] }); assert.equal(f.store.grading.results(date).batches[0].failure, null);
    f.store.grading.fail({ ...row, attempts: 6 }, false, false, { code: "NETWORK_ERROR", stage: "inspection" }); assert.equal(f.store.grading.results(date).batches[0].retryAllowed, false);
  } finally { f.close(); }
});

test("a page discussion uses the saved diagnostic and only the selected original, including without a question", async () => {
  const { HomeworkConversation } = await import("../src/server/homework/conversation");
  const f = fixture();
  try {
    const run = f.store.grading.claim()!;
    f.store.grading.fail(run, false, false, {code:"INVALID_ENVELOPE", stage:"verification"});
    const batch = f.store.grading.results(date).batches[0];
    const file = f.u.files[0].id;
    f.store.setPages(file, [f.page, file + "-p2"].map((id,i) => ({id,file_id:file,number:i+1})));
    const service = new HomeworkConversation(f.store, {images: pages => pages.map(p => ({fileId:p.id,mimeType:"image/png",base64:"synthetic"}))});
    const topic = {pageId:f.page, batchId:batch.id, label:"其他作业", stem:"其他状态"};
    const input = {question:"请看这页",history:[],studyDate:date,reviewPhotos:true,gradingTopic:topic};
    const ai: StructuredAI = {async run(task,schema,data,images) {
      assert.equal(task,"tutor_answer");
      const context = data as {gradingPage:typeof batch};
      assert.equal(context.gradingPage.title,batch.title);
      assert.equal(context.gradingPage.failure?.stage,"verification");
      assert.deepEqual(images?.map(image => image.fileId), [f.page]);
      return schema.parse({answer:"原件已保存。",spokenAnswer:"原件已保存。",sourceMaterialIds:[f.page],hint:null,followUpQuestion:null});
    }};
    const reply = await service.answer(ai,input,"test");
    assert.deepEqual(reply.sourceMaterialIds,[f.u.id]);
    assert.equal(reply.photoReview.providedPages,1);
    assert.deepEqual(f.store.grading.results(date).batches[0],batch);
    await assert.rejects(service.answer(ai,{...input,gradingTopic:{...topic,pageId:file+"-p2"}},"test"),/重新选择/);
    await assert.rejects(service.answer(ai,{...input,studyDate:"2026-11-18"},"test"),/重新选择/);
  } finally { f.close(); }
});

test("a medium-confidence Chinese glyph is not turned into a wrong-book entry by four repeated OCR readings", async () => {
  const f = fixture(); let calls = 0;
  const sourceRow = f.store.db.prepare('SELECT id,source FROM grading_runs LIMIT 1').get() as {id:string;source:string};
  const source = {...JSON.parse(sourceRow.source),subject:"语文",title:"模拟默写"};f.store.db.prepare('UPDATE grading_runs SET source=? WHERE id=?').run(JSON.stringify(source),sourceRow.id);
  const glyph = {...question(f.page),label:"第9题：当地",question:"第9题词语默写",studentAnswer:"挡地",expectedAnswer:"当地",confidence:"medium",cause:"书写或单位",knowledgePoints:["词语默写"],evidence:[{fileId:f.page,page:1,excerpt:"挡地"}]};
  const grader = new HomeworkGrader(f.store,()=>({async run(task,schema,metadata){
    calls++;
    if(task==="grade_homework")return schema.parse({scopeComplete:true,note:"",questions:[glyph]});
    const input=metadata as {source:Record<string,unknown>;questions:{questionId:string}[]};
    assert.ok(!('expectedLabels' in input.source));assert.doesNotMatch(JSON.stringify(input.questions),/挡地|当地|studentAnswer|expectedAnswer|excerpt/);
    return schema.parse({scopeComplete:true,omittedLabels:[],checks:[{...glyph,confidence:"high",questionId:input.questions[0].questionId}]});
  }}),{images:()=>[]});
  try{await grader.tick();assert.equal(calls,4);assert.equal(f.store.grading.summary(date).wrong,0);assert.equal(f.store.grading.summary(date).passedWithNote,1);assert.equal(f.store.grading.mistakes(null).total,0);}finally{f.close();}
});

test("explicit dictation labeled other is queued for grading instead of silently excluded",()=>{
 const f=fixture();try{
  f.store.db.exec("DELETE FROM grading_runs");
  const task={id:"memo:task:0",subject:"英语",title:"课外默写单词16个",requirement:"默写16个单词并订正",format:"other",coverage:"complete",missing:[],evidence:[{fileId:f.page,page:1,excerpt:"模拟16项已填写"}],memoEvidence:[],writtenCompletion:null};
  const report=DailyReportSchema.parse({date,memoId:"memo",updatedAt:"",tasks:[task],unclassified:[],uncertainties:[],unassigned:[]});
  f.store.transaction(()=>f.store.grading.queueDay(date,report));
  const run=f.store.grading.claim()!;assert.ok(run);const source=JSON.parse(run.source);assert.equal(source.assigned,true);assert.deepEqual(source.taskIds,[task.id]);assert.deepEqual(source.requirements,[task.requirement]);
  f.store.db.prepare("UPDATE grading_runs SET status='done'").run();
  report.tasks[0]={...report.tasks[0],title:"口头背诵",requirement:"背诵课文，无需书面"};
  f.store.transaction(()=>f.store.grading.queueDay(date,report));assert.equal(f.store.grading.claim(),undefined,"Nonwritten work must still stay out of image grading");
 }finally{f.close();}
});

test("题卡复核原答与另行订正，关窗后家长可以确认并同步错题本", async () => {
  const {HomeworkConversation} = await import("../src/server/homework/conversation");
  const f = fixture();
  try {
    const run = f.store.grading.claim()!;
    const original = {...question(f.page),id:"target",verdict:"uncertain" as const,verification:"uncertain" as const};
    const correction = {...question(f.page,"correct"),id:"correction",label:"第1题订正",verification:"agreed" as const};
    const adjacent = {...correction,id:"other",label:"第11题订正"};
    f.store.grading.save(run,{version:"grading-v2",scopeComplete:true,note:"",questions:[original,correction,adjacent]});
    const service = new HomeworkConversation(f.store,{images:() => [{fileId:f.page,mimeType:"image/png",base64:"synthetic"}]});
    const child = {id:"child",username:"child",name:"孩子",role:"child" as const};
    const request = {studyDate:date,reviewPhotos:true,history:[],question:"红叉旁是原答，下一行是订正",gradingTopic:{pageId:f.page,questionId:original.id,label:original.label,stem:original.question}};
    const review = {verdict:"wrong" as const,original:"6",expected:"5",correction:"5",evidence:"第1题原答旁有红叉，下一行已改写为5。"};
    const ai: StructuredAI = {async run(task,schema,metadata) {
      assert.equal(task,"review_homework_question");
      const context = (metadata as {gradingContext:{selectedQuestion:{linkedCorrection:{id:string}}}}).gradingContext;
      assert.equal(context.selectedQuestion.linkedCorrection.id,correction.id);
      return schema.parse({answer:"看到了",spokenAnswer:"看到了",hint:null,followUpQuestion:null,sourceMaterialIds:[],gradeReview:review,clarification:null});
    }};
    const noPhoto = await service.answer(ai,{...request,reviewPhotos:false},"session",child);
    assert.equal(noPhoto.gradePreview,undefined);
    const answer = await service.answer(ai,request,"session",child);
    const preview = answer.gradePreview!;
    assert.ok(preview.id);
    const current = () => f.store.grading.results(date).batches[0];
    assert.equal(current().previews?.target.id,preview.id);
    assert.equal(f.store.grading.mistakes(null).total,0);
    const status = await service.answer({async run(){throw new Error("status must use saved records");}},{...request,question:"那这题的状态现在是什么呢"},"other-session",child);
    assert.match(status.answer,/待核对.*订正记录.*已判正确/);
    assert.equal(status.gradePreview?.id,preview.id);
    const receipt = f.store.grading.confirmReview(preview.id,"parent");
    assert.equal(receipt.applied,true);
    assert.deepEqual(f.store.grading.confirmReview(preview.id,"parent"),receipt);
    assert.equal(current().result!.questions[0].familyReview?.correction,"5");
    assert.deepEqual(current().result!.questions.slice(1),[correction,adjacent]);
    assert.equal(f.store.grading.mistakes(null).items[0].occurrences,1);
    assert.equal(current().previews?.target,undefined);
    const version = current().reviewVersions!.target;
    const next = f.store.grading.proposeReview(run.id,original.id,version,{...review,verdict:"correct",correction:"",original:"5"});
    assert.throws(() => f.store.grading.confirmReview(preview.id,"parent"));
    f.store.grading.confirmReview(next.id,"parent");
    assert.equal(f.store.grading.mistakes(null).total,0);
    assert.throws(() => f.store.grading.proposeReview(run.id,original.id,version,review));
    assert.equal(f.store.db.prepare("SELECT COUNT(*) n FROM grading_reviews").get()?.n,2);
  } finally { f.close(); }
});

test("signature transcription is a record across automatic grading, family confirmation and historical mistakes", () => {
  const f = fixture();
  try {
    const run = f.store.grading.claim()!;
    const signature = {...question(f.page), id:"sig", verification:"agreed" as const, label:"家长签名", question:"请家长/签字人在本页签名。"};
    const dictation = {...signature, id:"word", label:"听写第6题", question:"听写词语“家长签名”。"};
    const result = {version:"grading-v2" as const,scopeComplete:true,note:"",questions:[signature,dictation]};
    f.store.grading.save(run,result);
    assert.equal(f.store.grading.mistakes(null).total,1);
    const review = {verdict:"wrong" as const,original:"模拟签名及日期",expected:"签名",correction:"补签",evidence:"页尾有签名及日期"};
    const version=f.store.grading.results(date).batches[0].reviewVersions!.sig;
    const preview=f.store.grading.proposeReview(run.id,"sig",version,review);
    assert.equal(preview.verdict,"record");
    assert.equal(f.store.grading.confirmReview(preview.id,"parent").verdict,"record");
    assert.ok(f.store.grading.confirmReview(preview.id,"parent").applied);
    const updated=f.store.grading.results(date).batches[0].result!.questions[0];
    assert.equal(updated.verdict,"feedback"); assert.equal(updated.studentAnswer,review.original);
    assert.equal(updated.familyReview?.correction,""); assert.equal(f.store.grading.summary(date).wrong,1);
    // Simulate the prior release storing an OCR correction as a verified learner error.
    f.store.db.prepare("UPDATE grading_runs SET result=? WHERE id=?").run(JSON.stringify(result),run.id);
    f.store.db.prepare("INSERT INTO grading_mistakes(id,first_date,last_date,subject,title,page_id,payload) VALUES(?,?,?,?,?,?,?)").run("old-sig",date,date,"语文","模拟作业",f.page,JSON.stringify(signature));
    f.store.close();
    const reopened = new HomeworkStore(f.directory,Date.now,null,false,true);
    try {
      assert.equal(reopened.grading.mistakes(null).total,1);
      assert.equal(reopened.grading.results(date).batches[0].result!.questions[0].verdict,"feedback");
      assert.equal(reopened.grading.summary(date).wrong,1);
    } finally { reopened.close(); }
  } finally { rmSync(f.directory,{recursive:true,force:true}); }
});

test("语文家默在逐题批改、盲核和疑题复查都取得家长确认的验字约定", async () => {
  const rule = "这类家默，只检查字词写法，不用比对原词。";
  const f = fixture(rule, "语文", "家默");
  const seen: string[] = [];
  try {
    const grader = new HomeworkGrader(f.store, () => ({ async run(task, schema, metadata) {
      const input = metadata as { source?: {title:string; familyRules:unknown; focus?:boolean}; questions?: {questionId:string}[] };
      const source = input.source ?? metadata as {title:string;familyRules:unknown};
      assert.equal(source.title, "家默");
      assert.deepEqual(source.familyRules, [{subject:"语文",convention:rule}]);
      const item = {...question(f.page,"correct"), label:"第1项", question:"默写词语", studentAnswer:"晴朗", expectedAnswer:"晴朗", explanation:"字词写法正确。"};
      if (task === "grade_homework") {
        seen.push("initial");
        return schema.parse({scopeComplete:true,note:"",questions:[item]});
      }
      seen.push(input.source?.focus ? "focus" : "blind");
      const check = {...item, questionId:input.questions![0].questionId, confidence:input.source?.focus ? "high" : "low"};
      return schema.parse({scopeComplete:true,omittedLabels:[],checks:[check]});
    }}), {images:()=>[]});
    assert.ok(await grader.tick());
    assert.deepEqual(seen, ["initial","blind","focus","focus"]);
    assert.equal(f.store.grading.summary(date).correct, 1);
    const memories = new LearnedMemories(f.store);
    assert.deepEqual(memories.forJudgment("homework_grading", ["英语"], "家默"), []);
    assert.deepEqual(memories.forJudgment("homework_completion", ["语文"], "家默"), []);
    memories.revoke(memories.catalog().rules[0].id);
    assert.deepEqual(memories.forJudgment("homework_grading", ["语文"], "下一份家默"), []);
  } finally { f.close(); }
});

test("家庭约定更新后可按原图重批一页，保留旧判且不复用旧答案", async () => {
  const f = fixture(undefined, "语文", "家默");
  try {
    const calls: string[] = [];
    const rule = "这类家默只检查实际写下的字词，不对照原词。";
    const grader = new HomeworkGrader(f.store, () => ({async run(task,schema,metadata) {
      const input = metadata as {familyRules?: unknown;source?: {familyRules?:unknown};questions?: {questionId:string}[]};
      const current = Boolean((input.source ?? input).familyRules);
      calls.push(task);
      const item = {...question(f.page,current ? "correct":"wrong"),label:"一个词",question:"默写词语",studentAnswer:"晴朗",expectedAnswer:current?"晴朗":"清朗"};
      if(task==="grade_homework")return schema.parse({scopeComplete:true,note:"",questions:[item]});
      return schema.parse({scopeComplete:true,omittedLabels:[],checks:[{...item,questionId:input.questions![0].questionId}]});
    }}), {images:()=>[]});
    await grader.tick();
    const old = f.store.grading.results(date).batches[0];
    assert.equal(old.rulesChanged,false);
    assert.equal(old.result?.questions[0].verdict,"wrong");
    new LearnedMemories(f.store).remember([{kind:"homework_grading",trigger:"家默",subject:"语文",summary:rule,evidenceQuote:rule,confirmationQuote:null,replacesMemoryId:null}],rule,date,[],true);
    assert.equal(f.store.grading.results(date).batches[0].rulesChanged,true);
    const next=f.store.grading.regradeWithCurrentRules(old.id);
    assert.throws(()=>f.store.grading.regradeWithCurrentRules(old.id));
    f.store.transaction(()=>f.store.grading.queueDay(date,null));
    assert.equal(f.store.grading.results(date).batches[0].id,next.id);
    await grader.tick();
    const current=f.store.grading.results(date).batches[0];
    assert.deepEqual(calls,["grade_homework","verify_homework_grading","grade_homework","verify_homework_grading"]);
    assert.equal(current.rulesChanged,false);
    assert.equal(current.result?.questions[0].verdict,"correct");
    assert.equal(f.store.grading.mistakes(null).total,0);
    assert.deepEqual(JSON.parse(String(f.store.db.prepare("select result from grading_runs where id=? and active=0").get(old.id)?.result)),old.result);
  }finally{f.close();}
});

test("paid independent review resolves a real conflict, enforces limits and reuses the same evidence", async () => {
  const {ReviewPolicy}=await import("../src/server/ai/review-policy");
  const f=fixture("这类家默，只检查字词写法，不用比对原词。","语文","家默");
  let generated=0;
  let online=true;
  const policy=new ReviewPolicy(f.store,{provider:"deepseek",apiKey:"sample",model:"daily"},{OPENAI_API_KEY:"sample"},async (url,init)=>{
    if(!online) throw new Error("test offline");
    if(String(url).endsWith("/input_tokens")) return Response.json({input_tokens:900});
    generated++;
    if(String(url).includes("deepseek.com")) return new Response("fallback offline",{status:503});
    const body=JSON.parse(String(init?.body));
    const text=body.input[0].content[0].text as string;
    const data=JSON.parse(text.split("任务数据：")[1].split("\n图片顺序")[0]);
    let value;
    if(data.questions){
      assert.equal(data.questions.length,1);
      assert.ok(!JSON.stringify(data.questions).includes("studentAnswer"));
      assert.ok(data.source.familyRules.length);
      value={scopeComplete:true,omittedLabels:[],checks:[{...question(f.page,"correct"),questionId:data.questions[0].questionId}]};
    }else value={color:"蓝"};
    return Response.json({status:"completed",usage:{input_tokens:900,output_tokens:100},output:[{content:[{type:"output_text",text:JSON.stringify(value)}]}]});
  });
  try {
    const settings={...policy.policy,monthlyUsd:3,dailyQuestions:1};
    await policy.save(settings);
    const grader=new HomeworkGrader(f.store,()=>({async run(task,schema,meta){
      if(task==="grade_homework")return schema.parse({scopeComplete:true,note:"",questions:[question(f.page)]});
      const input=meta as {questions:{questionId:string}[]};
      return schema.parse({scopeComplete:true,omittedLabels:[],checks:[{...question(f.page,"correct"),questionId:input.questions[0].questionId}]});
    }}),{images:()=>[{fileId:f.page,mimeType:"image/png",base64:"abcd"}]},undefined,policy);
    await grader.tick();
    assert.equal(f.store.grading.summary(date).correct,1);
    assert.equal(policy.overview().today,1);
    assert.equal(policy.overview().recent[0].outcome,"已修正初判");
    assert.equal(generated,2);
    const run=String(f.store.db.prepare("select id from grading_runs limit 1").get()!.id);
    const key=policy.overview().recent[0].questionKey!;
    assert.ok(key); assert.ok(!policy.overview().recent[1].questionKey,"Sample model checks have no homework");
    const target=policy.question(key);
    assert.equal(target.date,date); assert.equal(target.pageId,f.page);
    assert.equal(target.question.id,f.store.grading.results(date).batches[0].result!.questions[0].id);
    f.store.db.prepare("UPDATE grading_runs SET active=0 WHERE id=?").run(run);
    assert.equal(policy.question(key).archived,true);
    assert.throws(()=>policy.question(key+"bad"));
    const saved=f.store.db.prepare("SELECT result FROM grading_runs WHERE id=?").get(run)!;
    f.store.db.prepare("UPDATE grading_runs SET result=NULL,status='failed' WHERE id=?").run(run);
    const unfinished=policy.question(key);
    assert.equal(unfinished.unfinished,true);assert.equal(unfinished.question.id,target.question.id);
    assert.equal(unfinished.question.verdict,"uncertain");assert.equal(unfinished.readings.length,1);
    f.store.db.prepare("UPDATE grading_runs SET result=?,status='done',active=1 WHERE id=?").run(saved.result,run);
    const image=f.store.file(f.u.files[0].id)!;
    const source=JSON.parse(String(f.store.db.prepare("select source from grading_runs limit 1").get()!.source));
    const identity=[[[image.sha256,1]],source.subject,source.title,source.assigned,source.requirements,source.familyRules,...source.gradingLessons.map((lesson:{version:string})=>lesson.version),"第1题",0];
    assert.equal((await policy.review(identity,"同题","识读冲突",{},[],"new-id",run))?.check.questionId,"new-id");
    assert.equal(await policy.review(["other"],"其他","正误冲突",{},[],"other",run),null);
    assert.equal(generated,2);
    await policy.save({...settings,dailyQuestions:3,monthlyUsd:0.01});
    assert.equal(await policy.review(["budget"],"余额不足","正误冲突",{},[],"budget",run),null);
    assert.equal(generated,3,"budget rejection attempts DeepSeek; this fixture makes that provider unavailable");
    assert.equal(policy.overview().recent[0].provider,"deepseek");
    assert.equal(policy.overview().recent[0].status,"failed");
    await policy.save({...settings,dailyQuestions:3});
    online=false;
    assert.equal(await policy.review(["offline"],"断线","正误冲突",{},[],"offline",run),null);
    assert.equal(policy.daily().provider,"deepseek");
  } finally {f.close()}
});

test("separate uploads share context only for matching written work and keep local file page numbers", async () => {
  const f = fixture();
  try {
    const add = (hash: string, printedPage: string, content: string) => {
      const upload = f.store.begin({date, kind:"homework", files:[{name:"sheet.png",size:1,sha256:hash.repeat(64)}]});
      const file = upload.files[0].id, id = file + "-p1";
      f.store.stored(file, "image/png"); f.store.setPages(file,[{id,file_id:file,number:1}]); f.store.finalize(upload.id);
      f.store.recognized(f.store.claim()!, {pages:[{fileId:id, readable:true,subject:"数学",book:"练习",printedPage,content,uncertainties:[]}]}, ["数学"],false,0,"");
      f.store.db.exec("UPDATE jobs SET status='done'");
      return id;
    };
    const unrelated = add("b","11","一道计算题"), preceding = add("c","11","数一数图中的三角形");
    const task = (id: string, pages: string[]) => ({id, subject:"数学",title:id,requirement:"完成练习",format:"written",coverage:"complete",missing:[],
      evidence:pages.map(fileId=>({fileId,page:1,excerpt:"图上作答"})),memoEvidence:[]});
    const report=DailyReportSchema.parse({date,memoId:"memo",updatedAt:"",tasks:[task("甲",[f.page,preceding]),task("乙",[unrelated])],unclassified:[],uncertainties:[],unassigned:[]});
    f.store.transaction(()=>f.store.grading.queueDay(date,report));
    const runs=f.store.db.prepare("SELECT source FROM grading_runs WHERE active=1").all().map(row=>JSON.parse(String(row.source)));
    assert.equal(runs.length,3);
    for(const run of runs){
      if(run.primaryPageId===unrelated){assert.deepEqual(run.pages.map((p:{id:string})=>p.id),[unrelated]);continue;}
      assert.deepEqual(run.assignmentSheets,["11","12"]);
      assert.deepEqual(run.pages.map((p:{id:string;number:number})=>[p.id,p.number]),[[preceding,1],[f.page,1]]);
      assert.equal(Boolean(run.countDiagram),run.primaryPageId===preceding);
    }
    const seen:string[]=[];
    const grader=new HomeworkGrader(f.store,()=>({async run(task,schema,meta,images){
      const input=meta as {primaryPageId:string;primaryEvidence?:unknown;pages:{fileId:string;page:number}[]};
      assert.equal(task,"grade_homework");
      assert.equal(input.pages[0].fileId,input.primaryPageId);
      assert.deepEqual(input.primaryEvidence,input.pages.length>1 ? input.pages[0] : undefined);
      assert.deepEqual(images?.map(i=>i.fileId),input.pages.map(p=>p.fileId));
      assert(input.pages.every(p=>p.page===1));
      seen.push(input.primaryPageId);
      return schema.parse({scopeComplete:true,note:"",questions:[]});
    }}),{images:pages=>pages.map(p=>({fileId:p.id,mimeType:"image/png",base64:"synthetic"}))});
    for(const _run of runs)await grader.tick();
    assert.deepEqual(seen.sort(),[f.page,preceding,unrelated].sort());
    report.tasks[0].evidence = report.tasks[0].evidence.filter(e => e.fileId === f.page);
    f.store.transaction(()=>f.store.grading.queueDay(date,report));
    const remaining=f.store.db.prepare("SELECT source FROM grading_runs WHERE active=1 AND primary_page_id=?").get(f.page)!;
    assert.deepEqual(JSON.parse(String(remaining.source)).pages.map((p:{id:string})=>p.id),[f.page],
      "A page removed from the assignment must not be counted as present");
  } finally { f.close(); }
});

test("independent numeric readings can echo a unit printed after a single blank",()=>{
  const first={...question("image","correct"),question:"彩纸用了（ ）张。",studentAnswer:"7张",expectedAnswer:"7张"};
  const blind={...first,questionId:"q",studentAnswer:"7",expectedAnswer:"7"};
  assert.equal(reconcileQuestion("q",first,blind).verdict,"correct");
  assert.equal(reconcileQuestion("q",first,{...blind,confidence:"medium"}).verdict,"correct");
  assert.equal(reconcileQuestion("q",first,{...blind,confidence:"low"}).verdict,"uncertain");
  for(const stem of ["彩纸用了多少？请写单位。","彩纸用了（ ）张，还剩（ ）张。"]){
    assert.equal(reconcileQuestion("q",{...first,question:stem},blind).verdict,"uncertain");
  }
  assert.equal(reconcileQuestion("q",first,{...blind,studentAnswer:"8",expectedAnswer:"8"}).verdict,"uncertain");
});

test("assignment review separates active work and scopes a parent's confirmation to one question", async () => {
  const { taskGradingStatus } = await import("../src/domain/grading");
  const f = fixture();
  const id = "assignment-a";
  try {
    f.store.db.prepare("UPDATE grading_runs SET source=json_set(source,'$.taskIds',json_array(?))").run(id);
    const status = () => taskGradingStatus(f.store.grading.summary(date).tasks[id])?.label;
    assert.equal(status(),"等待系统确认");
    const run = f.store.grading.claim()!;
    assert.equal(status(),"系统正在确认");
    const questions = ["one","two"].map(id=>({...question(f.page),id, label:id, verdict:"uncertain" as const, verification:"uncertain" as const}));
    f.store.grading.save(run,{version:"grading-v2",scopeComplete:true,note:"",questions});
    assert.equal(status(),"2题待家长确认");
    assert.deepEqual(f.store.grading.results(date,"assignment-b").batches,[]);
    const batch = f.store.grading.results(date,id).batches[0];
    assert.deepEqual(batch.taskIds,[id]);
    const preview = f.store.grading.proposeReview(run.id,"two",batch.reviewVersions!.two,{original:"5",expected:"5",correction:"",verdict:"correct",evidence:"核对原图可见作答为5。"});
    f.store.grading.confirmReview(preview.id,"parent");
    assert.equal(status(),"1题待家长确认");
    const result = f.store.grading.results(date,id).batches[0].result!;
    assert.deepEqual(result.questions.map(q=>q.verdict),["uncertain","correct"]);
  } finally { f.close(); }
});

test("dictation routes genuinely disputed spellings, and accepts independently agreed originals and corrections", async () => {
  for (const disputed of [false, true]) {
    const f = fixture(undefined,"英语","模拟单词听写");
    let paid = 0;
    const first = {...question(f.page),label:"听写第3词",question:"听写所给动词",studentAnswer:"lok（订正：look）",expectedAnswer:"look",
      evidence:[{fileId:f.page,page:1,excerpt:"右列3. 手写作答"},{fileId:f.page,page:1,excerpt:"目标词：look"}]};
    const ai: StructuredAI = {async run(task,schema,meta) {
      if (task==="grade_homework") return schema.parse({scopeComplete:true,note:"",questions:[first]});
      const input = meta as {questions:{questionId:string;locator:{pages:{column?:string;row?:number}[]}}[]};
      assert.equal(input.questions[0].locator.pages[0].column,"右");
      assert.equal(input.questions[0].locator.pages[0].row,3);
      assert.ok(!JSON.stringify(input.questions).includes("look"));
      return schema.parse({scopeComplete:true,omittedLabels:[],checks:[{...first,questionId:input.questions[0].questionId,
        studentAnswer:(disputed?"louk":"lok")+"（原）；look（订正）"}]});
    }};
    const policy = {policy:{dailyQuestions:3,monthlyUsd:3},recoveredGradingRound:()=>false,async review(){paid++;return null}} as unknown as import("../src/server/ai/review-policy").ReviewPolicy;
    try {
      const grader = new HomeworkGrader(f.store,()=>ai,{images:()=>[]},undefined,policy);
      await grader.tick();
      const q = f.store.grading.results(date).batches[0].result!.questions[0];
      assert.equal(paid, disputed ? 1 : 0);
      assert.equal(q.verdict,disputed ? "uncertain" : "wrong");
      if (!disputed) assert.match(q.explanation,/原答「lok」拼写错误，已订正为「look」/);
    } finally { f.close(); }
  }
});
test("printed vocabulary stays attached to dictation answers and can independently carry another assignment",()=>{
  const f=fixture(undefined,"英语","单词听写");
  try {
    const words="apple pear plum lime";
    const first=JSON.parse(String(f.store.db.prepare("SELECT result FROM uploads WHERE id=?").get(f.u.id)!.result));
    first.pages[0].content="白板手写英语单词："+words;
    f.store.db.prepare("UPDATE uploads SET result=? WHERE id=?").run(JSON.stringify(first),f.u.id);
    const upload=f.store.begin({date,kind:"homework",files:[{name:"word-list.png",size:1,sha256:"c".repeat(64)}]});
    const file=upload.files[0].id, ref=file+"-p1";
    f.store.stored(file,"image/png"); f.store.setPages(file,[{id:ref,file_id:file,number:1}]); f.store.finalize(upload.id);
    f.store.recognized(f.store.claim()!,{pages:[{fileId:ref,readable:true,subject:"英语",book:null,printedPage:null,
      content:"上半页手写翻译。四、默写：印刷词表 "+words+"，表内未见学生手写作答。",uncertainties:[]}]},["英语"],false,0,"");
    const task=(id:string,title:string,ids:string[])=>({id,subject:"英语",title,requirement:title,format:"written",coverage:"complete",missing:[],
      evidence:ids.map(fileId=>({fileId,page:1,excerpt:"模拟记录"})),memoEvidence:[]});
    const report=DailyReportSchema.parse({date,memoId:"memo",updatedAt:"",tasks:[task("words","单词默写",[ref,f.page])],unclassified:[],uncertainties:[],unassigned:[]});
    const queue=()=>{
      f.store.transaction(()=>f.store.grading.queueDay(date,report));
      return f.store.db.prepare("SELECT source FROM grading_runs WHERE active=1").all().map(r=>JSON.parse(String(r.source)));
    };
    const [answer,...others]=queue();assert.equal(others.length,0);assert.equal(answer.primaryPageId,f.page);
    assert.deepEqual(answer.dictationReferenceIds,[ref]);assert.ok(answer.pages.some((p:{id:string})=>p.id===ref));
    const translation=DailyReportSchema.shape.tasks.element.parse(task("translation","短语翻译",[ref]));
    report.tasks.push(translation);
    assert.deepEqual(queue().find(q=>q.primaryPageId===ref).taskIds,["translation"]);
    report.tasks=[report.tasks[0]];report.tasks[0].evidence=report.tasks[0].evidence.filter(e=>e.fileId===ref);
    assert.equal(queue().find(q=>q.primaryPageId===ref).title,"单词默写");
  } finally {f.close()}
});

test("word copying accepts a single-word summary of two identical copies without calling the paid reviewer", async () => {
  const f = fixture(undefined,"语文","词语抄写");
  const first = {...question(f.page,"correct"), label:"春风（抄两遍）",question:"抄写词语两遍",studentAnswer:"春风，春风",expectedAnswer:"春风，春风",explanation:"两个词字形正确",causeExplanation:""};
  const check = {...first,studentAnswer:"春风", expectedAnswer:"春风",questionId:"unused"};
  try {
    const {agreedWordCopies} = await import("../src/domain/copy-agreement");
    assert.equal(agreedWordCopies("语文",f.page,first,{...check,studentAnswer:"春凤"}),null);
    assert.equal(agreedWordCopies("语文",f.page,{...first,studentAnswer:"春风，春凤"},check),null);
    assert.equal(agreedWordCopies("语文",f.page,first,{...check,explanation:"只写了一遍"}),null);
    assert.equal(agreedWordCopies("英语",f.page,first,check),null);
    const grader=new HomeworkGrader(f.store,()=>({async run(task,schema,input){
      if(task==="grade_homework") return schema.parse({scopeComplete:true,note:"",questions:[first]});
      assert.equal(task,"verify_homework_grading");
      return schema.parse({scopeComplete:true,omittedLabels:[],checks:[{...check,questionId:(input as {questions:{questionId:string}[]}).questions[0].questionId}]});
    }}),{images:()=>[]},undefined,{policy:{dailyQuestions:3,monthlyUsd:3},recoveredGradingRound:()=>false,review:()=>assert.fail("formatting triggered a paid review")} as any);
    await grader.tick();
    assert.equal(f.store.grading.summary(date).correct,1);
    assert.equal(f.store.grading.results(date).batches[0].result?.questions[0].studentAnswer,"春风，春风");
  } finally { f.close(); }
});

test("confirmed column mixup teaches location checks on a later copying assignment", async () => {
  const f = fixture(undefined, "语文", "词语抄写");
  const memory = new LearnedMemories(f.store);
  let page = f.page;
  let words = ["清晨", "彩虹"];
  let focused = 0, paid = 0;
  let focusReadsNeighbor = true;
  const photoQuestion = (i: number) => ({
    ...question(page, "correct"), label: words[i] + "（抄两遍）", question: "抄写词语两遍",
    studentAnswer: words[i] + "，" + words[i], expectedAnswer: words[i],
    explanation: "两遍字形清楚", evidence: [{ fileId: page, page: 1, excerpt: "第2行" + ["左","右"][i] + "栏" }],
  });
  const ai: StructuredAI = { async run(task, schema, metadata) {
    if (task === "grade_homework") return schema.parse({scopeComplete:true, note:"", questions:[photoQuestion(0),photoQuestion(1)]});
    const input = metadata as {source:{focus:boolean;familyRules?:{convention:string}[]}; questions:{questionId:string;locator:{pages:{row:number;column:string}[]}}[]};
    if (input.source.focus) {
      focused++;
      assert.deepEqual(input.questions.map(q=>q.locator.pages[0].column), ["左"]);
      assert.ok(input.source.familyRules?.some(rule=>rule.convention===COPY_COLUMN_CHECK));
    }
    const checks = input.questions.map(q=>{
      const i = input.source.focus && !focusReadsNeighbor ? 0 : 1;
      return {...photoQuestion(i), questionId:q.questionId, studentAnswer:words[i]};
    });
    return schema.parse({scopeComplete:true, omittedLabels:[], checks});
  }};
  const policy = {policy:{dailyQuestions:3,monthlyUsd:3},recoveredGradingRound:()=>false, async review(){ paid++; return null; }};
  const grader = new HomeworkGrader(f.store,()=>ai,{images:()=>[]},undefined,policy as never);
  const later = async (day:string, hash:string) => {
    page = queueSyntheticUpload(f.store,day,"语文","新词抄写",hash).page;
    f.store.transaction(()=>f.store.grading.queueDay(day,null));
    await grader.tick();
    return f.store.grading.results(day).batches[0].result!.questions;
  };
  try {
    await grader.tick();
    const batch = f.store.grading.results(date).batches[0], target = batch.result!.questions[0];
    assert.equal(target.verdict,"uncertain");
    const preview = f.store.grading.proposeReview(batch.id,target.id,batch.reviewVersions![target.id],{
      original:target.studentAnswer, expected:words[0], correction:"", verdict:"correct", evidence:"核对这行左栏的两遍笔迹。",
    });
    assert.equal(memory.catalog().photoChecks?.length ?? 0,0);
    f.store.grading.confirmReview(preview.id,"parent");
    assert.equal(memory.catalog().photoChecks?.[0].description,COPY_COLUMN_CHECK);
    assert.equal(paid,1);
    // Recreate the pre-upgrade schema in this disposable fixture. Startup
    // must recover the lesson solely from a confirmed audit and cached reads.
    f.store.db.exec("DROP TABLE grading_column_lessons");
    f.store.transaction(()=>initializeColumnLessons(f.store.db));
    assert.equal(memory.catalog().photoChecks?.[0].description,COPY_COLUMN_CHECK);

    // Older audited corrections can predate the parent preview workflow.
    f.store.db.exec("DROP TABLE grading_column_lessons");
    f.store.db.prepare("DELETE FROM grading_previews WHERE id=?").run(preview.id);
    f.store.db.prepare("UPDATE grading_reviews SET reason=? WHERE id=?")
      .run(JSON.stringify({actor:"system",reason:"独立核对串到了邻栏。"}),preview.id);
    f.store.transaction(()=>initializeColumnLessons(f.store.db));
    assert.equal(memory.catalog().photoChecks?.[0].description,COPY_COLUMN_CHECK);

    words = ["飞翔","蓝天"];
    focusReadsNeighbor = false;
    assert.deepEqual((await later("2026-11-18","b")).map(q=>q.verdict),["correct","correct"]);
    assert.equal(focused,2);
    focusReadsNeighbor = true;
    const unresolved = await later("2026-11-19","c");
    assert.equal(unresolved[0].verdict,"uncertain");
    assert.equal(unresolved[0].columnLocationUnconfirmed,true);
    assert.equal(focused,4);
    assert.equal(paid,1);
    assert.deepEqual(memory.forJudgment("homework_grading",["数学"],"抄写"),[]);
    assert.deepEqual(memory.forJudgment("homework_grading",["语文"],"阅读"),[]);
    memory.revoke(memory.catalog().photoChecks![0].id);
    f.store.transaction(()=>initializeColumnLessons(f.store.db));
    assert.equal(memory.catalog().photoChecks?.length ?? 0,0);
    await later("2026-11-20","d");
    assert.equal(focused,4);
    assert.equal(paid,2);
  } finally { f.close(); }
});


test("column checks allow genuine repetition and require one distinct neighbor at the same row", () => {
  const page = "sample-page";
  const read = (id: string, studentAnswer: string, location: string) => ({
    ...question(page, "correct"), id, studentAnswer, evidence: [{fileId:page,page:1,excerpt:location}],
  });
  const left = read("left","春风","第2行左栏"), right = read("right","春雨","第2行右栏");
  const detect = (questions: typeof left[]) => possibleColumnMixups(page, questions,
    questions.map(q => ({...q, questionId:q.id, studentAnswer:"春雨"})));
  assert.deepEqual([...detect([left,right])],["left"]);
  assert.equal(detect([{...left,studentAnswer:"春雨"},right]).size,0);
  assert.equal(detect([left,read("right","春雨","第3行右栏")]).size,0);
  assert.equal(detect([left,right,read("extra","","第2行左栏")]).size,0);
});

test("one formally reviewed crossed word settles signed corrections in the snapshot", () => {
  const f=fixture(undefined,"语文","订签");
  try {
    const ev={fileId:f.page,page:1,excerpt:"同一作业页"};
    const part={label:"12春雨处红叉划改",status:"unclear",evidence:ev};
    const signature={label:"家长签字",status:"answered",evidence:ev};
    const task={id:"t",title:"订签",subject:"语文",format:"written",requirement:"订正并签字",coverage:"complete",missing:[],memoEvidence:[],evidence:[ev]};
    function setReport(parts:unknown[]){
      const report=DailyReportSchema.parse({date,memoId:"memo",updatedAt:"",uncertainties:[],unassigned:[],tasks:[{...task,
        writtenCompletion:{version:"written-v2",status:"unclear",reason:"批注待核对",parts}}]});
      f.store.db.prepare("UPDATE days SET report=?,status='processed' WHERE date=?").run(JSON.stringify(report),date);
    }
    const run=f.store.grading.claim()!, source=JSON.parse(run.source);
    f.store.db.prepare("UPDATE grading_runs SET source=? WHERE id=?").run(JSON.stringify({...source,taskIds:["t"]}),run.id);
    const q={...question(f.page),id:"sample-word",label:"第12项 春雨（订正）",question:"订正词语",expectedAnswer:"春雨",studentAnswer:"春雨",verification:"uncertain" as const,verdict:"uncertain" as const};
    f.store.grading.save(run,{version:"grading-v2",scopeComplete:true,note:"",questions:[q]});
    const view=()=>f.store.snapshot(date).report!.tasks[0].writtenCompletion!;
    setReport([signature,part]);
    const version=f.store.grading.results(date).batches[0].reviewVersions![q.id];
    const preview=f.store.grading.proposeReview(run.id,q.id,version,{original:"春雨",expected:"春雨",correction:"",verdict:"correct",evidence:"家长核对字形正确"});
    assert.equal(view().status,"unclear");
    const revision=f.store.completions.revision(date);
    f.store.grading.confirmReview(preview.id,"parent");
    assert.ok(f.store.completions.revision(date)>revision);
    assert.equal(view().status,"done");
    assert.equal(view().parts[1].status,"answered");
    for(const parts of [[part],[{...signature,status:"blank"},part],[signature,part,{...part,label:"另一处"}],[signature,{...part,label:"13春雨处红叉划改"}],[signature,{...part,label:"12春雨未重写"}]]){
      setReport(parts);
      assert.notEqual(view().status,"done");
    }
  } finally { f.close(); }
});

test("正式家长判定可以教会下一份家默，单题结论、其他作业和停用的规则不扩散", async () => {
  const f=fixture(undefined,"语文","家默");
  const memory=new LearnedMemories(f.store);
  let page=f.page;
  const quote="我们家家默主要查错别字，没有词表也可以检查字形。";
  const grader=new HomeworkGrader(f.store,()=>({async run(task,schema,metadata){
    const data=metadata as {questions?:{questionId:string}[]};
    const item={...question(page,"correct"),label:"第1词",question:"默写词语",studentAnswer:"晴朗",expectedAnswer:"晴朗"};
    return task==="grade_homework" ? schema.parse({scopeComplete:true,note:"",questions:[item]}) :
      schema.parse({scopeComplete:true,omittedLabels:[],checks:[{...item,questionId:data.questions![0].questionId}]});
  }}),{images:()=>[]});
  try {
    assert(await grader.tick());
    const first=f.store.grading.results(date).batches[0], q=first.result!.questions[0];
    const review={verdict:"correct" as const,original:"晴朗",expected:"晴朗",correction:"",evidence:quote};
    const preview=(evidence:string,written:boolean)=>{
      const version=f.store.grading.results(date).batches[0].reviewVersions![q.id];
      return f.store.grading.proposeReview(first.id,q.id,version,{...review,evidence},written);
    };
    f.store.grading.confirmReview(preview("家长核对，这次写对了。",true).id,"parent");
    f.store.grading.confirmReview(preview(quote,false).id,"parent");
    assert.equal(memory.catalog().rules.length,0);
    const pending=preview(quote,true);
    assert.equal(pending.familyRuleTrigger,"家默");
    assert.equal(memory.catalog().rules.length,0);
    const receipt=f.store.grading.confirmReview(pending.id,"parent");
    assert.match(receipt.memoryNotice!,/已记住/);
    assert.deepEqual(f.store.grading.confirmReview(pending.id,"parent"),receipt);
    const next="2026-11-18";
    page=queueSyntheticUpload(f.store,next,"语文","家默","b").page;
    f.store.transaction(()=>f.store.grading.queueDay(next,null));
    assert(await grader.tick());
    const rule=memory.catalog().rules[0];
    assert.deepEqual(rule.gradingUses,[{date:next,title:"家默",runId:f.store.grading.results(next).batches[0].id}]);
    assert.equal(f.store.grading.results(next,undefined,true).batches[0].ruleUses?.[0].quote,quote);
    assert.equal(f.store.grading.results(next).batches[0].ruleUses,undefined);
    for(const scope of ["阅读理解","家默，必须按指定词表逐项核对"]) assert.deepEqual(memory.forJudgment("homework_grading",["语文"],scope),[]);
    memory.reviseGradingRule(rule.id,"以后家默先检查字形，再看是否有明显错别字。");
    assert.equal(memory.catalog().history.some(row=>row.id===rule.id),true);
    assert.equal(memory.catalog().rules[0].gradingUses?.length,0);
    memory.revoke(memory.catalog().rules[0].id);
    assert.deepEqual(memory.forJudgment("homework_grading",["语文"],"家默"),[]);
  } finally {f.close();}
});

test("数学答句的连接词不触发付费复核，算式、对象、单位或数值变动仍需核对", async () => {
  const sentence = "12÷3×2=8（平方米），答：菜园的种植面积是8平方米";
  for (const [answer, agrees] of [
    [sentence,true],[sentence.replace("÷3×2","×2÷3"),false],
    [sentence.replace("菜园","果园"),false],[sentence.replaceAll("平方米","平方厘米"),false],
    [sentence.replace("是8","是6"),false],
  ] as const) {
    const f=fixture();
    let paid=0;
    const first={...question(f.page,"correct"),question:"菜园的种植面积是多少平方米？",
      studentAnswer:"12÷3×2=8（平方米）；答：菜园种植面积是8平方米。",expectedAnswer:"8平方米"};
    const ai:StructuredAI={async run(task,schema,meta){
      if(task==="grade_homework") return schema.parse({scopeComplete:true,note:"",questions:[first]});
      const {questions}=meta as {questions:{questionId:string}[]};
      return schema.parse({scopeComplete:true,omittedLabels:[],checks:[{...first,questionId:questions[0].questionId,studentAnswer:answer}]});
    }};
    const policy={policy:{dailyQuestions:3,monthlyUsd:3},recoveredGradingRound:()=>false,async review(){paid++;return null}} as unknown as import("../src/server/ai/review-policy").ReviewPolicy;
    try {
      await new HomeworkGrader(f.store,()=>ai,{images:()=>[]},undefined,policy).tick();
      assert.equal(paid,agrees?0:1);
      assert.equal(f.store.grading.results(date).batches[0].result?.questions[0].verdict,agrees?"correct":"uncertain");
    } finally { f.close(); }
  }
});

test("an interrupted verification exposes only the parent's cached preliminary grades and actual calls", async () => {
  const f = fixture();
  try {
    const grader = new HomeworkGrader(f.store, () => ({ async run(task, schema) {
      if (task === "grade_homework") return schema.parse({scopeComplete:true,note:"",questions:[question(f.page)]});
      throw new AIServiceError("INVALID_ENVELOPE",true,"private provider reply");
    } }), { images: () => [] });
    for (let i=0;i<2;i++) {
      f.store.db.exec("UPDATE grading_runs SET next_at=0");
      await grader.tick();
    }
    const get = () => f.store.grading.results(date,undefined,true).batches[0];
    const batch = get();
    assert.equal(batch.status,"failed");
    assert.equal(batch.result,null);
    assert.equal(batch.interrupted?.questions[0].verdict,"wrong");
    assert.deepEqual(batch.interrupted?.calls.map(c=>[c.attempt,c.phase,c.status]),[
      [1,"inspection","returned"],[1,"verification","failed"],[2,"verification","failed"]
    ]);
    assert.equal(f.store.grading.results(date).batches[0].interrupted,undefined);
    assert.equal(f.store.grading.summary(date).wrong,0);
    assert.equal(f.store.grading.mistakes(null).total,0);
    assert.ok(!JSON.stringify(batch).includes("private provider reply"));
    f.store.db.prepare("UPDATE analysis_cache SET result='{' WHERE key=?").run("grade-first:grading-v2:"+batch.id);
    assert.deepEqual(get().interrupted?.questions,[]);
  } finally { f.close(); }
});

test("coverage of graded answers excludes a dedicated parent signature but retains missing student work", async () => {
  for (const missing of [[], ["解释“签字”的意思"]]) {
    const f = fixture(undefined,"语文","订正并签字");
    try {
      const row = f.store.db.prepare("SELECT id,source FROM grading_runs").get()!;
      const source = {...JSON.parse(String(row.source)),expectedLabels:["改词","家长签字",...missing]};
      f.store.db.prepare("UPDATE grading_runs SET source=? WHERE id=?").run(JSON.stringify(source),row.id);
      const q = {...question(f.page,"correct"),sourcePartLabels:["改词"]};
      const grader = new HomeworkGrader(f.store, () => ({async run(task,schema,metadata) {
        if (task === "grade_homework") {
          assert.deepEqual((metadata as typeof source).expectedLabels,["改词",...missing]);
          return schema.parse({scopeComplete:true,note:"页下方记录有签名和日期。",questions:[q]});
        }
        const input = metadata as {questions:{questionId:string}[]};
        return schema.parse({scopeComplete:true,omittedLabels:["家长签字"],checks:[{...q,questionId:input.questions[0].questionId}]});
      }}),{images:()=>[]});
      await grader.tick();
      const result = f.store.grading.results(date).batches[0].result!;
      assert.equal(result.scopeComplete,missing.length===0);
      assert.equal(result.note.includes("家长签字"),false);
      if (missing.length) assert.ok(result.note.includes(missing[0]));
      assert.equal(result.questions.length,1);
    } finally { f.close(); }
  }
});

test("an interrupted verification resumes saved question groups and keeps the initial reading",async()=>{
  const f=fixture();
  try{
    const run=f.store.db.prepare("SELECT id FROM grading_runs WHERE active=1").get()!;
    let failLast=true,firstCalls=0;
    const groups:number[][]=[];
    const grader=new HomeworkGrader(f.store,()=>({async run(task,schema,raw){
      const base=question(f.page,"correct");
      if(task==="grade_homework"){
        firstCalls++;return schema.parse({scopeComplete:true,note:"",questions:Array.from({length:6},(_,i)=>({...base,label:"第"+(i+1)+"题"}))});
      }
      const items=(raw as {questions:{questionId:string;locator:{order:number}}[]}).questions;
      groups.push(items.map(q=>q.locator.order));
      if(items.length>4 || (failLast && items[0].locator.order===5)) throw new AIServiceError("INVALID_ENVELOPE",true,"synthetic invalid response");
      return schema.parse({scopeComplete:true,omittedLabels:[],checks:items.map(q=>({...base,questionId:q.questionId}))});
    }}),{images:()=>[]});
    for(const last of [false,false,true]){
      if(last) failLast=false;
      f.store.db.prepare("UPDATE grading_runs SET next_at=0,status='queued' WHERE id=?").run(run.id);
      await grader.tick();
    }
    assert.equal(firstCalls,1);
    assert.deepEqual(groups,[[1,2,3,4,5,6],[1,2,3,4],[5,6],[5,6]]);
    assert.equal(f.store.grading.results(date).batches[0].result?.questions.length,6);
  }finally{f.close();}
});

test("memo completion marker is absent from new results and legacy parent counts and cards", () => {
  const f = fixture();
  try {
    const run = f.store.grading.claim()!;
    run.source = JSON.stringify({ ...JSON.parse(run.source), requirements: ["词语练习；右侧标注“已完成”，并勾选完成。"] });
    f.store.db.prepare("UPDATE grading_runs SET source=? WHERE id=?").run(run.source,run.id);
    const word = { ...question(f.page,"correct"), id:"word", verification:"agreed" as const };
    const marker = { ...word, id:"marker", label:"完成标注", verdict:"uncertain" as const };
    const result = { version:"grading-v2" as const, scopeComplete:false, note:"", questions:[word,marker] };
    f.store.grading.save(run,result);
    const saved = f.store.db.prepare("SELECT result FROM grading_runs WHERE id=?").get(run.id)!;
    assert.deepEqual(JSON.parse(String(saved.result)).questions.map((q:{id:string})=>q.id),["word"]);
    f.store.db.prepare("UPDATE grading_runs SET result=? WHERE id=?").run(JSON.stringify(result),run.id);
    const {summary,batches} = f.store.grading.results(date,undefined,true);
    assert.equal(summary.uncertain,0);
    assert.equal(summary.correct,1);
    assert.deepEqual(batches[0].result!.questions.map(q=>q.id),["word"]);
    assert.equal(batches[0].result!.scopeComplete,false);
  } finally { f.close(); }
});

test("copying a word: a whole-column reading triggers targeted rechecks and cannot confirm the word alone", async () => {
  for (const stillMixed of [false,true]) {
    const f = fixture(undefined,"语文","词语抄写");
    let focused = 0;
    const word = {...question(f.page,"correct"),label:"词语抄写：春天",question:"抄写词语两遍",
      studentAnswer:"春天，春天",expectedAnswer:"春天",evidence:[{fileId:f.page,page:1,excerpt:"第2行左栏"}]};
    const ai: StructuredAI = {async run(task,schema,metadata) {
      if (task === "grade_homework") return schema.parse({scopeComplete:true,note:"",questions:[word]});
      const m=metadata as {source:{focus:boolean}; questions:{questionId:string;locator:{pages:{row:number;column:string}[]}}[]};
      assert.equal(m.questions[0].locator.pages[0].row,2);
      assert.equal(m.questions[0].locator.pages[0].column,"左");
      if (m.source.focus) focused++;
      return schema.parse({scopeComplete:true,omittedLabels:[],checks:[{...word,questionId:m.questions[0].questionId,
        studentAnswer:m.source.focus && !stillMixed ? word.studentAnswer : "太阳、月亮、火星、地球"}]});
    }};
    try {
      await new HomeworkGrader(f.store,()=>ai,{images:()=>[]}).tick();
      const item=f.store.grading.results(date).batches[0].result!.questions[0];
      assert.equal(focused,2);assert.equal(item.verdict,stillMixed?"uncertain":"correct");
    } finally { f.close(); }
  }
});

test("retry of an old correction page includes its newly linked continuation only",()=>{
  const f=fixture(undefined,"英语","句型订正");
  try {
    const follow=queueSyntheticUpload(f.store,date,"英语","订正续图","b").page;
    const other=queueSyntheticUpload(f.store,date,"英语","另一份练习","c").page;
    const evidence=(fileId:string)=>({fileId,page:1,excerpt:"手写句子"});
    const task={id:"correction",subject:"英语",title:"句型订正",requirement:"订正错句",format:"written",coverage:"complete",missing:[],memoEvidence:[],evidence:[evidence(f.page)]};
    const report=DailyReportSchema.parse({date,memoId:"memo",updatedAt:"",tasks:[task,{...task,id:"other",title:"课后阅读",evidence:[evidence(other)]}],unclassified:[],uncertainties:[],unassigned:[]});
    f.store.grading.queueDay(date,report,f.page);
    const old=f.store.db.prepare("SELECT id FROM grading_runs WHERE primary_page_id=? AND active=1").get(f.page)!;
    f.store.db.prepare("UPDATE grading_runs SET status='failed',attempts=1 WHERE id=?").run(old.id);
    report.tasks[0].evidence.push(evidence(follow));
    f.store.db.prepare("UPDATE days SET report=? WHERE date=?").run(JSON.stringify(report),date);
    assert.equal(f.store.grading.retry(date,String(old.id)),1);
    const current=f.store.db.prepare("SELECT id,status,source FROM grading_runs WHERE primary_page_id=? AND active=1").get(f.page)!;
    assert.notEqual(current.id,old.id);assert.equal(current.status,"queued");
    assert.deepEqual(new Set(JSON.parse(String(current.source)).pages.map((p:{id:string})=>p.id)),new Set([f.page,follow]));
    assert.equal(f.store.grading.retry(date,String(old.id)),0);
  } finally { f.close(); }
});

for (const exhausted of [true,false]) for (const failedRounds of [["one","two"],["two"]]) test(`targeted recheck interruption preserves verified questions (${failedRounds.join(",")}, exhausted=${exhausted})`,async()=>{
 const f=fixture();
 if(!exhausted) f.store.db.exec("UPDATE grading_runs SET attempts=2");
 const grader=new HomeworkGrader(f.store,()=>({async run(task,schema,metadata){
  const input=metadata as {source?:{focus:boolean};questions:{questionId:string}[]};
  const items=[0,1,2].map(i=>({...question(f.page,"correct"),label:`第${i+1}题`,...(i===2?{verdict:"uncertain" as const,confidence:"low" as const,explanation:"这处笔画未辨清。"}:{})}));
  if(task==="grade_homework")return schema.parse({scopeComplete:true,note:"",questions:items});
  if(input.source?.focus){
   // Both independent calls have distinct contexts, even on the same target.
   const id=f.store.db.prepare("SELECT count(*) n FROM homework_ai_calls WHERE phase='focus'").get()!.n;
   const round=Number(id)===1?"one":"two";
   if(exhausted && failedRounds.includes(round))throw new AIRecoveryError("NETWORK_ERROR",round==="one"?"INVALID_GRADING_FOCUS":"INCOMPLETE_RESPONSE");
   if(failedRounds.includes(round))throw new AIServiceError("INVALID_ENVELOPE",true,"private provider body");
  }
  return schema.parse({scopeComplete:true,omittedLabels:[],checks:input.questions.map((q,i)=>({...items[input.source?.focus?2:i],questionId:q.questionId}))});
 }}),{images:()=>[]});
 try{
  await grader.tick();
  const batch=f.store.grading.results(date).batches[0];
  assert.equal(batch.status,"done");assert.equal(batch.result!.questions.length,3);
  assert.equal(f.store.grading.summary(date).correct,2);assert.equal(f.store.grading.summary(date).uncertain,1);
  const pending=batch.result!.questions.find(q=>q.verdict==="uncertain")!;
  assert.equal(pending.recheckFailures!.length,failedRounds.length);
  if(exhausted) assert.ok(pending.recheckFailures!.every(f=>f.code==="AI_RECOVERY_FAILED"));
  assert.match(pending.explanation,/复查.*中断/);assert.ok(!JSON.stringify(batch).includes("private provider body"));
  assert.equal(f.store.grading.mistakes(null).total,0);
  f.store.transaction(()=>f.store.grading.queueDay(date,null));assert.equal(await grader.tick(),false);
 }finally{f.close();}
});

test("数学应用题按算式、题干动作和带单位答句核对，跨模型也能识别无订正的原答", async () => {
  const answer = "6+1=7（张），答：至少抽出7张。";
  const concise = "6+1=7（张）；至少抽出7张。";
  const labeled = "原答：6+1=7（张），答：至少要抽出7张。\n订正：无";
  const mismatch = concise.replace("6+1","5+2");
  for (const [blind, cross, expected] of [
    [concise, null, "correct"],
    [labeled, null, "correct"],
    [mismatch, labeled, "correct"],
    [mismatch, labeled.replace("6+1","4+3"), "uncertain"],
    [concise.replace("至少","最多"), null, "uncertain"],
    [concise.replace("抽出","剩下"), null, "uncertain"],
    [concise.replace("7张","7枚"), null, "uncertain"],
    [concise.replace("7张","8张"), null, "uncertain"],
    [labeled.replace("订正：无","订正：8张"), null, "uncertain"],
  ] as const) {
    const f = fixture();
    let paid = 0;
    const first = {...question(f.page,"correct"), question:"盒子里有六种颜色的卡片各十张，至少要抽出多少张，才能保证有两张同色？",
      studentAnswer:answer, expectedAnswer:"7张", explanation:"正确"};
    const ai: StructuredAI = {async run(task,schema,meta) {
      if (task==="grade_homework") return schema.parse({scopeComplete:true,note:"",questions:[first]});
      const {questions}=meta as {questions:{questionId:string}[]};
      return schema.parse({scopeComplete:true,omittedLabels:[],checks:[{...first,questionId:questions[0].questionId,studentAnswer:blind}]});
    }};
    const policy = {policy:{dailyQuestions:3},recoveredGradingRound:()=>false,outcome(){},
      async review(...args:unknown[]) {
        paid++;
        return cross && {key:"demo",check:{...first,questionId:args[5],studentAnswer:cross}};
      }} as unknown as import("../src/server/ai/review-policy").ReviewPolicy;
    try {
      await new HomeworkGrader(f.store,()=>ai,{images:()=>[]},undefined,policy).tick();
      const result = f.store.grading.results(date).batches[0].result?.questions[0];
      assert.equal(paid,cross || expected==="uncertain" ? 1 : 0,blind);
      assert.equal(result?.verdict,expected,blind);
      if (cross && expected==="uncertain") assert.match(result!.explanation,/三轮都判对/);
    } finally { f.close(); }
  }
});

test("作业初批与定点复查都判对，仍须逐式验算，确认的矛盾不能降为通过但存疑", async () => {
  for (const invalid of [true,false]) {
    const f=fixture();
    try {
      const expression = invalid ? "14+15=30（枝）" : "14+16=30（枝）";
      const first = {...question(f.page,"correct"),question:"文具店共有50枝笔，卖出14枝和16枝，还剩多少枝？",
        studentAnswer:expression+"；50-30=20（枝）。答：还剩20枝。",expectedAnswer:"20枝",explanation:"正确"};
      const calls:string[]=[];
      const ai:StructuredAI = {async run(task,schema,meta){
        calls.push(task);
        if(task==="grade_homework") return schema.parse({scopeComplete:true,note:"",questions:[first]});
        const {questions}=meta as {questions:{questionId:string}[]};
        assert.ok(!JSON.stringify(meta).includes("20枝"));
        return schema.parse({scopeComplete:true,omittedLabels:[],checks:[{...first,questionId:questions[0].questionId,
          studentAnswer:first.studentAnswer.replace("答：","")}]});
      }};
      await new HomeworkGrader(f.store,()=>ai,{images:()=>[]}).tick();
      const result = f.store.grading.results(date).batches[0].result?.questions[0];
      assert.equal(result?.verdict,invalid?"uncertain":"correct");
      if(invalid) assert.match(result!.explanation,/计算过程/);
      assert.equal(calls.length,invalid?4:2);
    } finally {f.close();}
  }
});

test("书面作业的面积题核对横式和竖式，真实的部分积冲突仍留待核对", async () => {
  for (const conflict of [false,true]) {
    const f=fixture();
    try {
      const first={...question(f.page,"correct"),question:"草地的面积是多少平方米？",
        studentAnswer:"（15×21）－15×8＝195m²；竖式：15×13，部分积为45、15，积为195；答：草地的面积是195m²。",
        expectedAnswer:"195平方米",explanation:"正确"};
      const ai:StructuredAI={async run(task,schema,meta){
        if(task==="grade_homework")return schema.parse({scopeComplete:true,note:"",questions:[first]});
        const {questions}=meta as {questions:{questionId:string}[]};
        const studentAnswer="竖式15×13："+(conflict?"46":"45")+"、15、195；15×21－15×8＝195（平方米）；答：草地的面积是195平方米。";
        return schema.parse({scopeComplete:true,omittedLabels:[],checks:[{...first,questionId:questions[0].questionId,studentAnswer}]});
      }};
      await new HomeworkGrader(f.store,()=>ai,{images:()=>[]}).tick();
      assert.equal(f.store.grading.results(date).batches[0].result?.questions[0].verdict,conflict?"uncertain":"correct");
    } finally { f.close(); }
  }
});

test("a help request stays attached to its own unanswered part, without suppressing another answer or a later solution",async()=>{
  const {agreedHelp,linkHelpParts,isHelpQuestion}=await import("../src/domain/homework-help");
  const {gradingTakeaway}=await import("../src/domain/grading-display");
  const label="第3题说明理由";
  const q={...question("page"),id:"q",sourcePartLabels:[label],studentAnswer:"浅色算式及文字未辨清；不会。",verdict:"uncertain" as const,verification:"uncertain" as const};
  const second={studentAnswer:"上方浅色算式未辨清；不会。",verdict:"uncertain"};
  const third={studentAnswer:"不会",verdict:"blank"};
  const help=agreedHelp(q,[q,second,third])!;
  assert.ok(help && isHelpQuestion(help));
  assert.equal(help.verdict,"wrong");assert.equal(help.expectedAnswer,"5");
  assert.match(gradingTakeaway(help),/讲解/);
  assert.equal(agreedHelp(q,[q,second]),undefined);
  for(const conflict of ["不会是5吗","不会。补答：5","上面写了5；不会","第1空不会，第2空5","看不清"])
    assert.equal(agreedHelp(q,[q,third,{...second,studentAnswer:conflict}]),undefined);
  assert.equal(agreedHelp({...q,question:"用不会造句"},[q,third]),undefined);
  assert.equal(agreedHelp({...q,familyReview:{correction:"5",evidence:"有补答"}},[q,third]),undefined);
  const part={status:"unclear" as const,label,evidence:{fileId:"page",page:1,excerpt:"浅字"}};
  const check={status:"unclear" as const,parts:[part,{...part,status:"answered" as const},{...part,label:"第4题"},{...part,evidence:{...part.evidence,fileId:"next"}}],reason:"需核对"};
  assert.deepEqual(linkHelpParts(check,[help],true).parts.map(p=>p.status),["needs_help","answered","unclear","unclear"]);
  assert.equal(linkHelpParts(check,[help,help],true),check);
});

test("two independent explicit help readings do not require extra rounds or a parent verdict",async()=>{
  const f=fixture();
  try {
    const report=DailyReportSchema.parse({date,memoId:"memo",updatedAt:"",tasks:[{
      id:"math",subject:"数学",title:"练习",requirement:"完成指定题目",format:"written",coverage:"complete",missing:[],
      evidence:[{fileId:f.page,page:1,excerpt:"练习"}],memoEvidence:[],
    }],unclassified:[],uncertainties:[],unassigned:[]});
    f.store.transaction(()=>f.store.grading.queueDay(date,report));
    const first={...question(f.page),studentAnswer:"不会",verdict:"uncertain",confidence:"low"};
    const calls:string[]=[];
    const ai:StructuredAI={async run(task,schema,meta){
      calls.push(task);
      if(task==="grade_homework")return schema.parse({scopeComplete:true,note:"",questions:[first]});
      const {questions}=meta as {questions:{questionId:string}[]};
      return schema.parse({scopeComplete:true,omittedLabels:[],checks:[{...first,questionId:questions[0].questionId,studentAnswer:"不会。"}]});
    }};
    await new HomeworkGrader(f.store,()=>ai,{images:()=>[]}).tick();
    const {summary,batches}=f.store.grading.results(date);
    assert.equal(calls.length,2);
    assert.equal(summary.tasks.math.needsHelp,1);
    assert.equal(summary.uncertain,0);assert.equal(summary.correct,0);assert.equal(summary.wrong,1);
    assert.equal(summary.blank,0);
    assert.equal(f.store.grading.mistakes("数学").total,1);
    assert.equal(batches[0].result?.questions[0].studentAnswer,"不会");
    const batch=batches[0],result=batch.result!,q=result.questions[0];
    const original={...q,verdict:"blank",explanation:"旧版明确求助",verification:"agreed"};
    f.store.db.prepare("UPDATE grading_runs SET result=? WHERE id=?").run(JSON.stringify({...result,questions:[original]}),batch.id);
    f.store.db.exec("DELETE FROM grading_occurrences; DELETE FROM grading_mistakes");
    assert.equal(f.store.grading.mistakes(null).total,0);
    assert.equal(f.store.grading.repairHelpQuestion(batch.id,q.id),true);
    assert.equal(f.store.grading.repairHelpQuestion(batch.id,q.id),false);
    assert.equal(f.store.grading.mistakes(null).total,1);
    assert.equal(f.store.grading.summary(date).wrong,1);
    assert.equal(f.store.db.prepare("SELECT COUNT(*) n FROM grading_reviews").get()!.n,1);
  } finally {f.close();}
});

test("a resolved help request counts as covered only when the page and independent inventory agree", async () => {
  const {resolveHelpCoverage} = await import("../src/domain/homework-help");
  const q = {...question("photo"),id:"one",studentAnswer:"不会",verdict:"wrong" as const,
    verification:"agreed" as const,sourcePartLabels:["写理由"]};
  const base = {version:"grading-v2" as const,scopeComplete:false,note:"第1题的字迹不清，需补拍。",questions:[q]};
  const verification = {scopeComplete:true,omittedLabels:[],checks:[{questionId:q.id}]};
  const result = structuredClone(base);
  resolveHelpCoverage(result,q.sourcePartLabels,"photo",verification);
  assert.equal(result.scopeComplete,true);
  assert.match(result.note,/讲解/);
  for (const bad of [
    {labels:["写理由","另一个空"]}, {page:"other"}, {checks:[]},
    {omittedLabels:["其他题"]}, {scopeComplete:false},
    {note:"第2题的字迹不清，需补拍。"}, {note:"第1题的字迹不清，另一题漏拍。"},
    {note:"第1题的字迹不清。右侧题号被遮挡。"}, {answer:""},
  ]){
    const copy=structuredClone(base);
    copy.note=bad.note??copy.note;
    copy.questions[0].studentAnswer=bad.answer??q.studentAnswer;
    resolveHelpCoverage(copy,bad.labels??q.sourcePartLabels,bad.page??"photo",{...verification,...bad});
    assert.equal(copy.scopeComplete,false);
  }
});

test("enumeration tables compare by row, column, unit and explicit unavailable marks",async()=>{
  const {sameEnumerationTable}=await import("../src/domain/enumeration-grading");
  const a={...question("photo","correct"),id:"table",verification:"agreed" as const,question:"将方案填入下表",
    sourcePartLabels:["a","b","c","d"],studentAnswer:"第一行：2辆，5辆；第二行：3辆，／。",
    expectedAnswer:"第一行：2辆，5辆；第二行：3辆，无整数方案。"};
  const b={...a,studentAnswer:"第1行：2辆，5辆；第2行：3辆，斜线。",expectedAnswer:a.expectedAnswer.replace("无整数方案","无整数解")};
  assert(sameEnumerationTable(a,a,b));
  for(const change of ["第1行：5辆，2辆","第2行：2辆，5辆","第1行：2辆，5吨","第1行：2辆，"])
    assert(!sameEnumerationTable(a,a,{...b,studentAnswer:b.studentAnswer.replace("第1行：2辆，5辆",change)}));
  assert(!sameEnumerationTable(a,a,{...b,expectedAnswer:b.expectedAnswer.replace("无整数解","0辆")}));
  assert(!sameEnumerationTable(a,a,{...b,confidence:"low"}));
});

test("only a shared false equation can settle a plan despite a disputed answer digit",async()=>{
  const {sharedPlanError}=await import("../src/domain/enumeration-grading");
  const q={...question("p"),id:"q",question:"大、小筐各有多少个？",verification:"uncertain" as const,
    expectedAnswer:"大筐1个，小筐4个。",studentAnswer:"①2×3＋3×2＝11（个）；②1×3＋4×2＝11（个）；答：两种，最后小筐4个。"};
  const other={...q,studentAnswer:q.studentAnswer.replace("4个","6个")};
  const result=sharedPlanError(q,[q,other,q]);
  assert.equal(result?.verdict,"wrong");assert.match(result!.explanation,/应得 12/);
  assert(!result!.studentAnswer.includes("小筐6个"));
  for(const conflict of [{confidence:"low" as const},{verdict:"correct" as const},{expectedAnswer:"无解"},
    {studentAnswer:q.studentAnswer.replace("2×3","2×4")},{studentAnswer:"已划去"+q.studentAnswer}])
    assert.equal(sharedPlanError(q,[q,other,{...q,...conflict}]),undefined);
  const valid={...q,studentAnswer:q.studentAnswer.replace("2×3＋3×2","3×3＋1×2")};
  assert.equal(sharedPlanError(valid,[valid,valid,valid]),undefined);
  assert.equal(sharedPlanError({...q,question:"判断大、小筐各有多少个的方案是否正确"},[q,q,q]),undefined);
});

test("a verified wrong help answer completes only its own slot and cannot complete a missing page",async()=>{
  const {agreedHelp,linkHelpParts}=await import("../src/domain/homework-help");
  const q={...question("p"),id:"help",verification:"agreed" as const,studentAnswer:"不会做",sourcePartLabels:["列式","回答"]};
  const help=agreedHelp(q,[q,{...q,studentAnswer:"不会做。"}])!;
  assert.equal(help.verdict,"wrong");
  const answer={label:"回答",status:"unclear" as const,evidence:{fileId:"p",page:1,excerpt:"未辨清"}};
  const completion={scopeComplete:true,status:"unclear" as const,reason:"待识别",parts:[answer,{...answer,label:"列式",status:"answered" as const}]};
  assert.equal(linkHelpParts(completion,[help],true).status,"done");
  assert.equal(linkHelpParts(completion,[help],false).status,"unclear");
  assert.equal(linkHelpParts({...completion,scopeComplete:false},[help],true).status,"unclear");
  const mixed={...completion,status:"incomplete" as const,parts:[answer,{...answer,label:"列式",status:"blank" as const}]};
  assert.equal(linkHelpParts(mixed,[help],true).status,"incomplete");
  assert.equal(linkHelpParts(mixed,[{...help,sourcePartLabels:["回答"]}],true).status,"incomplete");
  assert.equal(agreedHelp(q,[q,{...q,verdict:"correct"}]),undefined);
});

function rewriteSample(page: string, word: string) {
  return { ...question(page, "correct"), label: "第1词 " + word, question: "这个成语的订正书写。",
    studentAnswer: "原答：未见（仅拍到订正页）\n订正：" + word, expectedAnswer: word, explanation: "字形正确。",
    evidence: [{ fileId: page, page: 1, excerpt: "第1行第1词「" + word + "」，旁有红勾" }] };
}
function scopeDoubt(word: string) {
  return { verdict: "uncertain" as const, confidence: "medium" as const, expectedAnswer: "",
    studentAnswer: "原答：未见\n订正：" + word, explanation: "未见原题及原答，无法确认订正是否对应。" };
}

test("订正字形与指定原词匹配分开核对，孤立勾、疑似字、目标词和不同作答不能放行", () => {
  const source = { title:"订正词语", requirements:["订正练习本"], assigned:true, subject:"语文", primaryPageId:"page", pages:[{}] };
  const q = {...rewriteSample("page","山清水秀"), id:"a"};
  const blind = {...q, ...scopeDoubt("山清水秀"), questionId:"a"};
  assert.equal(verifiedRewriteSpelling(source,q,blind)?.verdict,"correct");
  for (const change of [{subject:"英语"},{assigned:false},{pages:[{},{}]},{familyRules:[{}]},
    {requirements:["请对照原词表逐项订正"]},{title:"订正看拼音写词语"}]) {
    assert.equal(verifiedRewriteSpelling({...source,...change},q,blind),null);
  }
  for (const change of [{questionId:"b"},{confidence:"low" as const},{verdict:"wrong" as const},
    {expectedAnswer:"山青水秀"},{studentAnswer:"原答：未见\n订正：山青水秀"},{explanation:"有一笔看不清"}]) {
    assert.equal(verifiedRewriteSpelling(source,q,{...blind,...change}),null);
  }
  for (const excerpt of ["旁有红勾","山清水秀","山清水秀，旁有红勾，字形不清"]) {
    assert.equal(verifiedRewriteSpelling(source,{...q,evidence:[{...q.evidence[0],excerpt}]},blind),null);
  }
});

test("新作业按科目与任务选用审定的 Markdown，初批、盲核、局部复查和跨模型使用同一版且不泄题", async () => {
  const title="订正成语本", subject="语文";
  const pick=(subject:string,title:string)=>selectGradingLessons({subject,title,requirements:[]}).map(l=>l.id);
  assert.deepEqual(pick("英语",title),[]);
  assert.deepEqual(pick("语文","无需订正"),[]);
  assert.deepEqual(pick("语文","家庭默写"),["chinese-dictation"]);
  assert.deepEqual(pick("数学","分组方案"),["math-enumeration"]);
  const f=fixture(undefined,subject,title);
  try {
    const task={id:"words",subject,title,requirement:"订正成语",format:"written",coverage:"complete",missing:[],memoEvidence:[],evidence:[{fileId:f.page,page:1,excerpt:"词语"}]};
    f.store.grading.queueDay(date,DailyReportSchema.parse({date,memoId:"memo",updatedAt:"",tasks:[task],unclassified:[],uncertainties:[],unassigned:[]}),f.page);
    const row=f.store.db.prepare("SELECT source FROM grading_runs WHERE active=1").get()!;
    const lessons=JSON.parse(String(row.source)).gradingLessons;
    assert.equal(lessons.length,1);assert.equal(lessons[0].id,"chinese-word-rewrite");
    assert.match(lessons[0].version,/^[a-f0-9]{16}$/);assert.match(lessons[0].guidance,/原答缺席/);
    const words=["百花齐放","春暖花开","天高云淡"];
    const questions=words.map((word,i)=>({...rewriteSample(f.page,word),label:"第"+(i+1)+"词 "+word,
      ...(i===1 ? {confidence:"low" as const,verdict:"uncertain" as const,explanation:"笔画存疑。"}:{})}));
    const calls:string[]=[];
    function inspect(meta:unknown,stage:string) {
      const input=meta as {source?:{gradingLessons:unknown;focus?:boolean};gradingLessons?:unknown;questions:{questionId:string;locator:{order:number}}[]};
      assert.deepEqual((input.source??input).gradingLessons,lessons);
      if(input.source) for(const word of words) assert(!JSON.stringify(meta).includes(word));
      calls.push(input.source?.focus && stage!=="cross" ? "focus" : stage);
      return input;
    }
    const policy={policy:{dailyQuestions:10},recoveredGradingRound:()=>false,async review(_id:unknown,_title:string,_reason:string,meta:unknown){
      const input=inspect(meta,"cross");assert.equal(input.questions[0].locator.order,3);return null;
    }} as unknown as import("../src/server/ai/review-policy").ReviewPolicy;
    await new HomeworkGrader(f.store,()=>({async run(task,schema,metadata){
      const input=inspect(metadata,task);
      if(task==="grade_homework")return schema.parse({scopeComplete:true,note:"",questions});
      return schema.parse({scopeComplete:true,omittedLabels:[],checks:input.questions.map(({questionId,locator})=>{
        const i=locator.order-1;
        if(input.source?.focus)assert.equal(i,1);
        return {...questions[i],...scopeDoubt(i===2?"天高云谈":words[i]),questionId};
      })});
    }}),{images:()=>[]},undefined,policy).tick();
    assert.deepEqual(calls,["grade_homework","verify_homework_grading","cross","focus","focus"]);
    const result=f.store.grading.results(date).batches[0].result!;
    assert.deepEqual(result.questions.map(q=>q.verdict),["correct","uncertain","uncertain"]);
    assert.match(result.questions[0].explanation,/仅核对本页字形/);
    assert.match(result.questions[1].explanation,/笔画存疑/);
    assert.match(result.questions[2].explanation,/读到的作答不同/);
    assert.equal(f.store.grading.mistakes(null).total,0);
  } finally { f.close(); }
});
