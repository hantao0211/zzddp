import test from "node:test";
import assert from "node:assert/strict";
import { DailyReportSchema, type HomeworkSnapshot, type UploadView } from "../src/domain/homework";
import { homeworkTaskDetail } from "../src/domain/homework-task-detail";
import { homeworkSummary } from "../src/domain/homework-summary";
const date = "2026-11-20";
const ev = (fileId: string, excerpt = "可定位内容", page = 1) => ({ fileId, excerpt, page });
function fixture(): HomeworkSnapshot {
  const upload = (id: string, kind: "memo" | "homework", day = date): UploadView => ({ id, date: day, kind, status: "processed", createdAt: "", note: "", subjects: [], aiMs: 0, issues: [], files: [{ id: id + "-file", name: id + ".pdf", stored: true, size: 100, pages: [{ id: id + "-page", number: 2 }] }] });
  return { date, status: "processed", note: "", dates: [date], quota: { calls: 0, limit: 100 }, pending: false, uploads: [upload("memo", "memo"), upload("first", "homework"), upload("second", "homework"), upload("other-task", "homework"), upload("wrong-date", "homework", "2026-11-19"), upload("old-memo", "memo")], report: DailyReportSchema.parse({ date, memoId: "memo", updatedAt: "", uncertainties: [], unassigned: [], tasks: [{ id: "task", subject: "语文", title: "2号本订正签字", requirement: "订正并签字", format: "other", coverage: "partial", memoEvidence: [ev("memo-page")], evidence: [ev("first-page", "第一个订正"), ev("first-page", "另一个订正"), ev("first-page", "第一个订正"), ev("second-page", "签字处")], missing: ["关键边缘看不清", "关键边缘看不清"] }] }) };
}
test("task details resolve exact evidence pages across uploads, deduplicate pages but retain excerpts and page issues", () => {
  const s = fixture(), task = s.report!.tasks[0];
  s.uploads[1].issues.push({ pageId: "first-page", message: "左下角不清楚" }, { pageId: "other-task-page", message: "其他任务的问题" });
  const detail = homeworkTaskDetail(s, task);
  assert.equal(detail.requirement, "订正并签字"); assert.deepEqual(detail.concerns, ["关键边缘看不清"]);
  assert.deepEqual(detail.homework.photos.map(p => p.pageId), ["first-page", "second-page"]);
  assert.deepEqual(detail.homework.photos[0].excerpts, ["第一个订正", "另一个订正"]);
  assert.deepEqual(detail.homework.photos[0].issues, ["左下角不清楚"]);
  assert.equal(detail.homework.photos[0].number, 2, "display real original page order rather than model printed-page guesses");
  assert.deepEqual(detail.memo.photos.map(p => p.pageId), ["memo-page"]);
  assert.equal(task.evidence.length, 4, "view construction does not rewrite the report");
});
test("invalid, wrong-kind, old-date, unstored and old-memo references cannot become clickable task photos", () => {
  const s = fixture(), task = s.report!.tasks[0]; s.uploads[2].files[0].stored = false;
  task.evidence.push(ev("missing-page"), ev("wrong-date-page"), ev("memo-page"), ev("../../admin"));
  task.memoEvidence.push(ev("old-memo-page"), ev("first-page"));
  const detail = homeworkTaskDetail(s, task);
  assert.deepEqual(detail.homework.photos.map(p => p.pageId), ["first-page"]);
  assert.equal(detail.homework.unavailable, 5);
  assert.deepEqual(detail.memo.photos.map(p => p.pageId), ["memo-page"]); assert.equal(detail.memo.unavailable, 2);
  task.evidence = []; assert.equal(homeworkTaskDetail(s, task).homework.photos.length, 0, "never borrow another task's same-subject photo");
});
test("nonwritten photo receipts count only unique viewable pages, and manual completion remains distinct from observed traces", () => {
  const s = fixture(), task = s.report!.tasks[0];
  Object.assign(task, { title: "复习单元六", requirement: "复习单元六，无需提交书面。", format: "reading", selfCompletion: { confirmedAt: "2026-11-23T00:50:00Z", confirmedBy: "爸爸", role: "admin" } });
  task.evidence.push(ev("wrong-date-page"), ev("memo-page"), ev("missing-page"));
  let row = homeworkSummary(s)!.rows[0];
  assert.equal(row.photo.text, "已收到2张"); assert.equal(row.photoCount, 2); assert.equal(row.activity.text, "已完成（手动）");
  assert.match(row.activityDetail, /爸爸已确认完成/);
  task.selfCompletion = undefined; task.reviewActivity = { status: "marked", reason: "可见圈画" };
  row = homeworkSummary(s)!.rows[0]; assert.equal(row.activity.text, "已做"); assert.equal(row.selfConfirmed, false);
  task.evidence = []; row = homeworkSummary(s)!.rows[0]; assert.equal(row.photo.text, "照片可选"); assert.equal(row.photoCount, 0);
});
test("specific unanswered parts preserve their own evidence without treating uncertainty as missing pages", () => {
  const s = fixture(), task = s.report!.tasks[0];
  task.writtenCompletion = { status: "unclear", reason: "第2题未判清", parts: [{ label: "第1题", status: "answered", evidence: ev("first-page") }, { label: "第2题", status: "unclear", evidence: ev("second-page") }] };
  assert.deepEqual(homeworkTaskDetail(s, task).parts.map(p => [p.label, p.status, p.evidence.fileId]), [["第2题", "unclear", "second-page"]]);
});
test("selected submission keeps raw image notes available behind details, without presenting notebook identity as a new upload demand",()=>{
 const s=fixture(),t=s.report!.tasks[0];t.selectedSubmission={version:"selected-destination-v1",pageIds:["first-page","second-page"],note:"按指定作业接收。"};s.uploads[1].issues=[{pageId:"first-page",message:"本子编号未拍到。"}];
 const d=homeworkTaskDetail(s,t);assert.deepEqual(d.homework.photos[0].issues,[]);assert.deepEqual(d.homework.photos[0].notes,["本子编号未拍到。"]);assert.deepEqual(s.uploads[1].issues,[{pageId:"first-page",message:"本子编号未拍到。"}]);assert.deepEqual(d.concerns,["关键边缘看不清"]);
});

test("stored readability findings use gallery order and list the locations without duplicate warnings",()=>{
  const s=fixture(),task=s.report!.tasks[0];
  const id="12345678-1234-4000-8000-123456789abc-p2";
  s.uploads[2].files[0].pages[0].id=id;
  task.evidence[2].fileId=id;
  const finding=id+"第2页：第3题右侧、第5题铅笔字及第9题最后一行不清，影响这些作答的完整辨读；不是缺页。";
  task.missing=[finding,finding,"照片有关键内容看不清，暂时无法检查；不需要补拍封面。"];
  const original=structuredClone(task);
  const detail=homeworkTaskDetail(s,task);
  assert.deepEqual(detail.concerns,[]);
  assert.deepEqual(detail.unclearAreas,[{number:2,photo:detail.homework.photos[1],locations:["第3题右侧","第5题铅笔字","第9题最后一行"]}]);
  assert.equal(detail.unclearAreas[0].photo?.pageId,id);
  assert.deepEqual(task,original);
});
test("an unknown page never links to a different photo or hides a separate missing page",()=>{
  const s=fixture(),task=s.report!.tasks[0];
  const id="12345678-1234-4000-8000-123456789abc-p5";
  task.missing=[id+"第5页：第2空看不清。",id+"第6页未上传。","第4题未作答、另有一处模糊。","照片1第1页：第6题模糊。"];
  const {concerns,unclearAreas}=homeworkTaskDetail(s,task);
  assert.deepEqual(unclearAreas,[{number:0,photo:undefined,locations:["第5页 · 第2空"]}]);
  assert.deepEqual(concerns,["作业照片第6页未上传。","第4题未作答、另有一处模糊。","照片1第1页：第6题模糊。"]);
});

test("show only located blanks when all pages have a writing check, even with a generic OCR warning", () => {
  const s = fixture(), task = s.report!.tasks[0];
  task.title = "阅读练习"; task.requirement = "完成阅读练习"; task.format = "written";
  task.coverage = "uncertain";
  task.missing = ["照片有关键内容看不清，暂时无法检查；不需要补拍封面。"];
  task.writtenCompletion = {version:"written-v2",status:"incomplete",scopeComplete:true,reason:"漏答一处",parts:[
    {label:"阅读第一题",status:"answered",evidence:ev("first-page","有浅色铅笔字",2)},
    {label:"阅读第二题",status:"blank",evidence:ev("second-page","空白",2)}
  ]};
  const detail = () => homeworkTaskDetail(s,task);
  assert.equal(detail().onlyBlanks,true);
  assert.deepEqual(detail().parts.map(p=>p.label),["阅读第二题"]);
  task.missing.push("末页未拍到");
  assert.equal(detail().onlyBlanks,false);
  task.missing.pop();
  task.writtenCompletion.parts[0].status="unclear";
  assert.equal(detail().onlyBlanks,false);
  task.writtenCompletion.parts.shift();
  assert.equal(detail().onlyBlanks,false, "an unchecked page still needs the full explanation");
});
