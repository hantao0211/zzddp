import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { z } from "zod";
import { WorkPool, mapParallel } from "../src/server/work/concurrency";
import { HomeworkExecution } from "../src/server/homework/execution";
import { HomeworkStore, type Job } from "../src/server/homework/store";
import { HomeworkWorker } from "../src/server/homework/worker";
import { AIRecoveryError, AIServiceError, type StructuredAI, type AIImage } from "../src/server/ai/provider";
import type { AITask } from "../src/domain/ai-contracts";
import type { Subject } from "../src/domain/contracts";
const date = "2026-11-22", pause = (ms = 20) => new Promise<void>(resolve => setTimeout(resolve, ms));
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(r => resolve = r); return { promise, resolve }; };
async function until(check: () => boolean) { for (let i = 0; i < 200; i++) { if (check()) return; await pause(5); } throw Error("Synthetic work did not reach expected state"); }
function temporary(grading = false) { const dir = mkdtempSync(join(tmpdir(), "xiaobu-parallel-")), store = new HomeworkStore(dir, Date.now, null, false, grading); return { store, close() { store.close(); rmSync(dir, { recursive: true, force: true }); } }; }

test("bounded calls reserve quota and load images only on entry, prioritize uploads, and never exceed three", async () => {
  const f = temporary(), gate = deferred(), order: string[] = []; let active = 0, peak = 0, imagesLoaded = 0;
  const provider: StructuredAI = { async run(_task, schema, input) { active++; peak = Math.max(peak, active); order.push(String(input)); try { if (String(input).startsWith("hold")) await gate.promise; return schema.parse("ok"); } finally { active--; } } };
  const execution = new HomeworkExecution(f.store, () => provider), grade = execution.forJob();
  try {
    const calls = [0, 1, 2].map(i => grade.run("tutor_answer", z.string(), "hold" + i, () => { imagesLoaded++; return []; }));
    await until(() => active === 3); assert.equal(f.store.quota().calls, 3);
    const laterGrade = grade.run("tutor_answer", z.string(), "later-grade", () => { imagesLoaded++; return []; });
    const recognize = execution.forJob({ kind: "recognize" } as Job).run("tutor_answer", z.string(), "upload");
    assert.equal(imagesLoaded, 3); assert.equal(f.store.quota().calls, 3, "Queued calls must not spend quota yet");
    gate.resolve(); await Promise.all([...calls, laterGrade, recognize]); assert.equal(peak, 3); assert.ok(order.indexOf("upload") < order.indexOf("later-grade")); assert.equal(f.store.quota().calls, 5);
  } finally { gate.resolve(); f.close(); }
});
test("concurrent cache readers share a single paid call and exact response", async () => {
  const f = temporary(); let calls = 0;
  const ai: StructuredAI = { async run(_task, schema) { calls++; await pause(); return schema.parse({ result: "shared" }); } };
  const execution = new HomeworkExecution(f.store, () => ai);
  try {
    const work = () => execution.forJob().run("tutor_answer", z.object({ result: z.string() }), {});
    const results = await Promise.all(Array.from({ length: 6 }, () => execution.cached("synthetic:shared", work)));
    assert.equal(calls, 1); assert.equal(f.store.quota().calls, 1); assert.ok(results.every(r => r.result === "shared"));
    await execution.cached("synthetic:shared", work); assert.equal(calls, 1);
  } finally { f.close(); }
});
test("parallel calls respect the current daily quota without overspending", async () => {
  const f = temporary(); let calls = 0;
  const ai: StructuredAI = { async run(_task, schema) { calls++; await pause(); return schema.parse("ok"); } };
  const execution = new HomeworkExecution(f.store, () => ai);
  try {
    f.store.setQuota({ dailyCalls: 2 }, "synthetic-parent");
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => execution.forJob().run("tutor_answer", z.string(), {})));
    assert.equal(results.filter(r => r.status === "fulfilled").length, 2); assert.equal(calls, 2); assert.equal(f.store.quota().calls, 2);
  } finally { f.close(); }
});
test("a superseded organization waiting for a call slot does not invoke AI or spend quota", async () => {
  const f = temporary(), gate = deferred(); let active = 0;
  const ai: StructuredAI = { async run(_task, schema) { active++; await gate.promise; return schema.parse("ok"); } };
  const execution = new HomeworkExecution(f.store, () => ai);
  try {
    f.store.bump(date); const job = f.store.claim()!;
    const holds = [0, 1, 2].map(() => execution.forJob().run("tutor_answer", z.string(), {})); await until(() => active === 3);
    const stale = execution.forJob(job).run("tutor_answer", z.string(), {}); const rejected = assert.rejects(stale, /新资料/);
    f.store.bump(date); gate.resolve(); await Promise.all([...holds, rejected]); assert.equal(active, 3); assert.equal(f.store.quota().calls, 3);
  } finally { gate.resolve(); f.close(); }
});
test("a parallel scope failure drains siblings before reporting failure and stops unscheduled work", async () => {
  const gate = deferred(); let settled = false, running = 0;
  const result = mapParallel([0, 1, 2, 3], 3, async i => { running++; try { if (i === 0) throw Error("synthetic failure"); await gate.promise; return i; } finally { running--; } });
  const rejection = assert.rejects(result, /synthetic failure/).then(() => { settled = true; });
  await pause(5); assert.equal(settled, false); assert.equal(running, 2); gate.resolve(); await rejection; assert.equal(running, 0);
  assert.deepEqual(await mapParallel([0, 1, 2], 3, async i => { await pause(3 - i); return i; }), [0, 1, 2]);
});

function fixture(written = false, interruptPair = false, interruptWritten = false, manuscript?: "answered"|"blank"|"unclear"|"timeout") {
  const dir = mkdtempSync(join(tmpdir(), "xiaobu-parallel-worker-")); let now = Date.parse(date + "T04:00:00Z");
  const store = new HomeworkStore(dir, () => now, null, written), calls: { task: AITask; input: any }[] = [], activeByTask = new Map<AITask, number>(), peaks = new Map<AITask, number>();
  let active = 0, peak = 0, conversions = 0, conversionPeak = 0, pageCount = 1, failSecondBatch = false, failed = false;
  const ai: StructuredAI = { async run<T>(task: AITask, schema: z.ZodType<T>, input: unknown, images: AIImage[] = []) {
    const v = input as any; calls.push({ task, input: v }); active++; peak = Math.max(peak, active); activeByTask.set(task, (activeByTask.get(task) || 0) + 1); peaks.set(task, Math.max(peaks.get(task) || 0, activeByTask.get(task)!));
    try {
      await pause(35);
      if (task === "extract_homework") {
        if (interruptPair && !failed && v.pages[0].page===3) {
          failed=true;
          throw new AIRecoveryError("REQUEST_TIMEOUT","INCOMPLETE_RESPONSE");
        }
        if (failSecondBatch && !failed && v.pages[0].page === 7) { failed = true; throw new AIServiceError("SYNTHETIC_FAILURE", true, "synthetic retry"); }
        return schema.parse({ pages: images.map((image,i) => ({ fileId: image.fileId, readable: true, subject: manuscript?"英语":"数学", ...(manuscript && v.pages[i].page===3?{essay:{verbatim:true,complete:true,title:"My town",notes:[]}}:{}), book: "模拟", printedPage: "1", content: "模拟作答", studyTrace: null, uncertainties: [] })) });
      }
      if (task === "organize_homework") return schema.parse({ readable: true, subjects: v.candidates.map((t: any) => t.subject), matches: v.candidates.map((t: any) => ({ taskId: t.id, coverage: "complete", evidence: v.extractedPages.map((p: any) => ({ fileId: p.fileId, page: p.page, excerpt: "模拟作答" })), missing: [] })), unassigned: [], uncertainties: [] });
      if (manuscript && task==="recheck_written_parts") {
        if(manuscript==="timeout")throw new AIRecoveryError("REQUEST_TIMEOUT","RESPONSE_TIMEOUT");
        return schema.parse({parts:[{...v.targets[0],status:manuscript}]});
      }
      if (manuscript && task==="assess_written_completion") {
        const p=v.pages[0];
        return schema.parse({scopeComplete:true,reason:"逐页检查",parts:[{label:["选择","Part 3 Writing","英语短文"][p.page-1],status:p.page===2?"blank":"answered",evidence:{fileId:p.fileId,page:p.page,excerpt:"模拟"}}]});
      }
      if (task === "assess_written_completion" && interruptWritten && !failed && v.pages[0].page===3) {
        failed=true;
        throw new AIRecoveryError("OPENAI_INPUT_TIMEOUT","RESPONSE_TIMEOUT");
      }
      if (task === "assess_written_completion") return schema.parse({ scopeComplete: true, reason: "模拟已填写", parts: v.pages.map((p: any) => ({ label: "第1题", status: "answered", evidence: { fileId: p.fileId, page: p.page, excerpt: "模拟笔迹" } })) });
      throw Error("Unexpected synthetic task " + task);
    } finally { active--; activeByTask.set(task, activeByTask.get(task)! - 1); }
  } };
  const pipeline = {
    async convert(file: { id: string }) { conversions++; conversionPeak = Math.max(conversionPeak, conversions); try { await pause(5); const pages = Array.from({ length: pageCount }, (_, i) => ({ id: file.id + "-p" + (i + 1), file_id: file.id, number: i + 1 })); store.setPages(file.id, pages); return pages; } finally { conversions--; } },
    images(pages: { id: string }[]) { return pages.map(p => ({ fileId: p.id, mimeType: "image/jpeg" as const, base64: "synthetic" })); },
  };
  const worker = new HomeworkWorker(store, () => ai, pipeline);
  const add = (kind: "memo" | "homework", seed: string) => { now++; const u = store.begin({ date, kind, files: [{ name: seed + ".png", size: 1, sha256: createHash("sha256").update(seed).digest("hex") }] }); store.stored(u.files[0].id, "image/png"); store.finalize(u.id); return u; };
  function seed(kind: "memo" | "homework", subject: Subject | null, name: string) {
    const u = add(kind, name), job = store.claim()!; assert.equal(job.upload_id, u.id); const file = store.files(u.id)[0], id = file.id + "-p1"; store.setPages(file.id, [{ id, file_id: file.id, number: 1 }]);
    const result = kind === "memo" ? { date, readable: true, assignments: (["数学", "英语", "语文"] as Subject[]).map(subject => ({ subject, title: subject + "练习", requirement: subject + "第1页", format: "written", evidence: [{ fileId: id, page: 1, excerpt: subject }] })), uncertainties: [] } : { pages: [{ fileId: id, subject, readable: true, book: "模拟", printedPage: "1", content: "模拟作答", studyTrace: null, uncertainties: [] }] };
    store.recognized(job, result, subject ? [subject] : [], false, 0, "");
  }
  return { store, worker, calls, add, seed, peak: () => peak, peakTask: (task: AITask) => peaks.get(task), conversionPeak: () => conversionPeak, active: () => active, setPages(n: number) { pageCount = n; }, failSecond() { failSecondBatch = true; }, advance() { now += 16000; }, close() { worker.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); } };
}
test("three uploaded assignments recognize simultaneously, converters remain serial, and no partial day is organized", async () => {
  const f = fixture(); try {
    for (let i = 0; i < 3; i++) f.add("homework", "parallel-" + i);
    const jobs = [f.worker.tick(), f.worker.tick(), f.worker.tick()]; await until(() => f.active() === 3);
    assert.equal(await f.worker.tick(), false, "The worker job bound is enforced"); assert.equal(f.store.claim(), undefined, "Organization waits for all date recognition jobs");
    await Promise.all(jobs); assert.equal(f.peak(), 3); assert.equal(f.conversionPeak(), 1);
    assert.equal(f.store.uploads(date).filter(u => u.status === "processed").length, 3);
    await f.worker.tick(); assert.equal(f.store.snapshot(date).status, "waiting_memo");
  } finally { f.close(); }
});
test("single large upload recognizes independent batches concurrently, preserves page order, and reuses successful retries", async () => {
  const f = fixture(); try {
    f.setPages(13); f.failSecond(); const u = f.add("homework", "thirteen-pages"); await f.worker.tick();
    assert.equal(f.peakTask("extract_homework"), 3); assert.equal(f.store.view(u.id).status, "retrying"); assert.equal(f.active(), 0);
    f.advance(); await f.worker.tick(); assert.equal(f.calls.filter(c => c.task === "extract_homework").length, 8, "Only the failed pair is read twice");
    const reads=f.calls.filter(c=>c.task==="extract_homework").map(c=>c.input.pages);
    assert.ok(reads.every(p=>p.length<=2));
    assert.deepEqual(reads.flat().map(p=>p.page).sort((a,b)=>a-b),[1,2,3,4,5,6,7,7,8,8,9,10,11,12,13]);
    const pages = JSON.parse(f.store.upload(u.id)!.result!).pages; assert.equal(pages.length, 13); assert.deepEqual(pages.map((p: any) => Number(p.fileId.split("-p").at(-1))), Array.from({ length: 13 }, (_, i) => i + 1));
  } finally { f.close(); }
});
test("three subject associations and three written checks run in parallel without publishing unfinished scopes", async () => {
  const f = fixture(true); try {
    f.seed("memo", null, "memo"); for (const subject of ["数学", "英语", "语文"] as Subject[]) f.seed("homework", subject, subject);
    const pending = f.worker.tick(); await until(() => f.active() === 3); assert.equal(f.store.snapshot(date).report, null); assert.equal(f.store.claim(), undefined, "Same date cannot organize twice");
    await pending; assert.equal(f.peakTask("organize_homework"), 3); assert.equal(f.peakTask("assess_written_completion"), 3); assert.equal(f.peak(), 3); assert.equal(f.store.quota().calls, 6);
    assert.ok(f.store.snapshot(date).report!.tasks.every(t => t.writtenCompletion?.status === "done"));
  } finally { f.close(); }
});
test("the started scheduler automatically fills its three slots and completes queued work", async () => {
  const f = fixture(); try {
    for (let i = 0; i < 3; i++) f.add("homework", "scheduled-" + i);
    f.worker.start(); await until(() => f.peak() === 3); await until(() => !f.store.snapshot(date).pending);
    f.worker.stop(); await until(() => f.active() === 0); assert.equal(f.store.snapshot(date).status, "waiting_memo");
  } finally { f.close(); }
});


test("parallel grading reserves a worker slot for newly uploaded work", async () => {
  const f = temporary(true), gate = deferred(), started: string[] = [];
  let active = 0, peak = 0;
  const ai: StructuredAI = { async run(task, schema, input, images = []) {
    active++; peak = Math.max(peak, active); started.push(task);
    try {
      if (task === "grade_homework") { await gate.promise; return schema.parse({ scopeComplete: true, note: "", questions: [] }); }
      assert.equal(task, "extract_homework");
      return schema.parse({ pages: images.map(image => ({ fileId: image.fileId, readable: true, subject: "数学", book: "模拟", printedPage: "1", content: "模拟", studyTrace: null, uncertainties: [] })) });
    } finally { active--; }
  } };
  const pipeline = { async convert(file: { id: string }) { const pages = [{ id: file.id + "-p1", file_id: file.id, number: 1 }]; f.store.setPages(file.id, pages); return pages; }, images(pages: { id: string }[]) { return pages.map(p => ({ fileId: p.id, mimeType: "image/jpeg" as const, base64: "synthetic" })); } };
  const worker = new HomeworkWorker(f.store, () => ai, pipeline);
  const tasks: Promise<boolean>[] = [];
  try {
    for (let i = 0; i < 3; i++) {
      const source = { date, title: "模拟批改", subject: "数学", assigned: false, requirements: [], taskIds: [], primaryPageId: "page-" + i, pages: [{id:"page-"+i,file_id:"file-"+i,number:1}], expectedLabels: [] };
      f.store.db.prepare("INSERT INTO grading_runs(id,date,primary_page_id,source,created_at,updated_at) VALUES(?,?,?,?,?,?)").run("grade-" + i, date, source.primaryPageId, JSON.stringify(source), "", "");
    }
    tasks.push(worker.tick(), worker.tick()); await until(() => active === 2); assert.equal(await worker.tick(), false, "Grading cannot occupy every worker slot");
    const upload = f.store.begin({ date, kind: "homework", files: [{ name: "new-upload.png", size: 1, sha256: "a".repeat(64) }] }); f.store.stored(upload.files[0].id, "image/png"); f.store.finalize(upload.id);
    tasks.push(worker.tick()); await until(() => started.includes("extract_homework")); await until(() => f.store.view(upload.id).status === "processed");
    assert.equal(active, 2, "The new upload completes while both grading pages are still waiting"); assert.equal(peak, 3);
    gate.resolve(); await Promise.all(tasks); assert.equal(f.store.grading.summary(date).finished, 2);
  } finally { gate.resolve(); await Promise.allSettled(tasks); worker.stop(); f.close(); }
});
test("two versions of the same grading page cannot run together", () => {
  const f = temporary(true); try {
    for (const [id, page, active] of [["old", "same-page", 0], ["new", "same-page", 1], ["other", "other-page", 1]] as const) f.store.db.prepare("INSERT INTO grading_runs(id,date,primary_page_id,source,status,active,created_at,updated_at) VALUES(?,?,?,'{}',?,?,?,?)").run(id, date, page, id === "old" ? "running" : "queued", active, "", "");
    assert.equal(f.store.grading.claim()!.id, "other"); assert.equal(f.store.grading.claim(), undefined);
    f.store.db.prepare("UPDATE grading_runs SET status='done' WHERE id='old'").run(); assert.equal(f.store.grading.claim()!.id, "new");
  } finally { f.close(); }
});

test("a two-provider interruption keeps successful pairs, waits for a deliberate retry and preserves page order",async()=>{
  const f=fixture(false,true);
  try{
    f.setPages(5);
    const u=f.add("homework","five");
    await f.worker.tick();
    assert.equal(f.store.view(u.id).status,"failed");
    assert.match(f.store.view(u.id).note,/超时.*3\/5/);
    assert.equal(f.store.upload(u.id)!.result,null);
    f.advance();
    await f.worker.tick(); // The separate day-summary job may still be queued.
    assert.equal(f.calls.length,3);
    assert.equal(f.store.snapshot(date).pending,false);
    f.store.retry(u.id);
    assert.throws(()=>f.store.retry(u.id));
    await f.worker.tick();
    assert.equal(f.store.view(u.id).status,"processed");
    assert.deepEqual(f.calls.map(c=>c.input.pages.map((p:any)=>p.page)),[[1,2],[3,4],[5],[3,4]]);
    assert.deepEqual(JSON.parse(f.store.upload(u.id)!.result!).pages.map((p:any)=>p.fileId),
      [1,2,3,4,5].map(n=>u.files[0].id+"-p"+n));
  }finally{f.close();}
});

test("recognition reuses legacy six-page successes only for the identical page set",async()=>{
  const {extractionBatches,orderedExtraction}=await import("../src/server/homework/extraction-batches");
  const pages=Array.from({length:7},(_,i)=>({id:"test"+i,file_id:"test",number:i+1}));
  const cached={pages:pages.slice(0,6).reverse().map(p=>({fileId:p.id,subject:null,book:null,printedPage:null,content:"",studyTrace:null,uncertainties:[],readable:true}))};
  const batches=extractionBatches(pages,String,key=>key==="0"?cached:undefined);
  assert.deepEqual(batches.map(b=>b.pages.length),[6,1]);
  assert.deepEqual(batches[0].saved?.map(p=>p.fileId),pages.slice(0,6).map(p=>p.id));
  assert.throws(()=>orderedExtraction(pages,cached),{code:"INVALID_PAGES"});
  assert.deepEqual(extractionBatches(pages.slice(1),String,()=>cached).map(b=>b.pages.length),[2,2,2]);
});

test("long written checks resume only missing pages after both providers time out", async () => {
  const f=fixture(true,false,true);
  try {
    f.seed("memo",null,"memo");
    f.setPages(4);
    f.add("homework","long-written");
    await f.worker.tick();
    await f.worker.tick();
    assert.equal(f.store.snapshot(date).status,"failed");
    f.store.retryDay(date);
    await f.worker.tick();
    const checks=f.calls.filter(c=>c.task==="assess_written_completion");
    assert.ok(checks.every(c=>c.input.pages.length===1 && c.input.guidance.includes("逐页检查")));
    assert.deepEqual(checks.map(c=>c.input.pages[0].page).sort(),[1,2,3,3,4]);
    const task=f.store.snapshot(date).report!.tasks.find(t=>t.subject==="数学")!;
    assert.equal(task.writtenCompletion?.status,"done");
    assert.deepEqual(task.writtenCompletion?.parts.map(p=>p.evidence.page),[1,2,3,4]);
    assert.equal(f.calls.filter(c=>c.task==="extract_homework").length,2);
  } finally { f.close(); }
});

for (const verdict of ["answered","blank","unclear","timeout"] as const) {
  test("separate manuscript is only counted once after matching the prompt: "+verdict,async()=>{
    const f=fixture(true,false,false,verdict);
    try {
      f.seed("memo",null,"memo"); f.setPages(3); f.add("homework","writing");
      await f.worker.tick(); await f.worker.tick();
      const reviews=f.calls.filter(c=>c.task==="recheck_written_parts");
      assert.equal(reviews.length,1);
      assert.deepEqual(reviews[0].input.pages.map((p:any)=>p.page),[2,3]);
      const task=f.store.snapshot(date).report!.tasks.find(t=>t.subject==="英语")!;
      assert.equal(task.writtenCompletion?.status,verdict==="answered"?"done":verdict==="blank"?"incomplete":"unclear");
      assert.deepEqual(task.writtenCompletion?.parts.map(p=>p.evidence.page),verdict==="answered"?[1,3]:[1,2,3]);
    } finally {f.close();}
  });
}
