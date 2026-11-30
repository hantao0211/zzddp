"use client";
import { useEffect, useState } from "react";
import { ClipboardCheck } from "lucide-react";
import { readingStageLabels, type GradedQuestion, type GradingBatchView, type GradingReading, type GradingSummary } from "@/domain/grading";
import { homeworkRequest } from "@/services/homework-gateway";
import { pagePhotoUrl } from "@/services/homework-photo";
import { FamilyGradeReview, GradeReviewPreview } from "./grade-review-preview";
import { PhotoPreviewButton } from "./photo-preview";
import styles from "./task-grading-review.module.css";

const verdictText = { correct:"正确", wrong:"错误", blank:"未作答", uncertain:"无法判定", feedback:"点评", passedWithNote:"通过但存疑" };

function reviewIssue(readings: GradingReading[]) {
  const differs = (field: "studentAnswer" | "expectedAnswer" | "verdict") =>
    new Set(readings.map(r => r[field].trim())).size > 1;
  if (differs("studentAnswer")) return { label:"作答读法不同", help:"请对照原图辨认孩子写的答案，再判断原答对错。" };
  if (differs("expectedAnswer")) return { label:"参考答案不同", help:"请先核对题目要求和参考答案，再判断孩子的原答。" };
  if (differs("verdict")) return { label:"对错判断不同", help:"请对照各轮依据和原图，核对孩子的原答。" };
  return { label:"判定依据不足", help:"请核对原题与孩子的作答。手头依据不足时，可以先保留这题。" };
}

function ReviewItem({batch, question:q, canManage, expanded}: {batch:GradingBatchView; question:GradedQuestion; canManage:boolean; expanded:boolean}) {
  const readings = batch.readings?.[q.id] ?? [];
  const focused = readings.filter(r => r.stage === "focusOne" || r.stage === "focusTwo");
  const basis = q.verdict === "passedWithNote" && focused.length === 2 ? focused : readings;
  const issue = reviewIssue(basis);
  const preview = batch.previews?.[q.id];
  const version = batch.reviewVersions?.[q.id];
  const noted = q.verdict === "passedWithNote";
  const needsReview = noted || q.verdict === "uncertain";
  const dissent = noted ? basis.find(r => r.verdict === "wrong" && r.explanation)?.explanation : undefined;
  return <details className={styles.item} open={expanded}>
    <summary><strong>{q.label}</strong>{needsReview && <span>{noted && dissent && basis.some(r=>r.verdict==="correct") ? "对错判断不同" : issue.label}</span>}</summary>
    <p>{q.question}</p>
    {noted && <><p>孩子的作答 · {q.studentAnswer || "未辨清"}</p><p>存疑原因 · {dissent || q.explanation || issue.label}</p></>}
    {q.verdict === "uncertain" && <p>{issue.help}</p>}
    {needsReview && readings.length > 0 && <details open={!noted}><summary>各轮批改依据</summary>
    <ul className={styles.rounds}>{readings.map(r => <li key={r.stage}>
      <strong>{readingStageLabels[r.stage]} · {verdictText[r.verdict]}</strong>
      <div>读到的作答 · {r.studentAnswer || "未辨清"}</div>
      {r.expectedAnswer && <div>参考答案 · {r.expectedAnswer}</div>}
      {r.explanation && <details><summary>本轮依据</summary><p>{r.explanation}</p></details>}
    </li>)}</ul></details>}
    {!noted && !readings.length && <p>这题保存的作答 · {q.studentAnswer || "未辨清"}</p>}
    {!noted && q.explanation && <p className="hw-secondary">{q.explanation}</p>}
    <PhotoPreviewButton src={pagePhotoUrl(batch.primaryPageId,"full")} alt={q.label+"所在的原图"}>查看本题原图</PhotoPreviewButton>
    {preview && <GradeReviewPreview key={preview.id} preview={preview} canConfirm={canManage}/>}
    {needsReview && canManage && version && <FamilyGradeReview key={version} runId={batch.id} questionId={q.id} version={version}
      initial={{original:q.studentAnswer,expected:q.expectedAnswer,correction:q.familyReview?.correction || ""}}/>}
    {q.verdict === "uncertain" && !canManage && <p className="hw-secondary">请家长登录后核对这题。</p>}
  </details>;
}

export function TaskGradingReview({date,taskId,counts,canManage}: {date:string;taskId:string;counts:GradingSummary["tasks"][string];canManage:boolean}) {
  const [revision, setRevision] = useState(0);
  const [batches,setBatches] = useState<GradingBatchView[] | null>(null);
  const [error,setError] = useState("");
  useEffect(() => {
    const reload = () => setRevision(n => n+1);
    window.addEventListener("xiaobu:homework-updated", reload);
    return () => window.removeEventListener("xiaobu:homework-updated", reload);
  }, []);
  const {uncertain, passedWithNote = 0, wrong, blank, feedback, pending} = counts;
  const needsItems = uncertain + passedWithNote + wrong + blank + feedback > 0;
  useEffect(() => {
    if (!needsItems) return;
    const controller = new AbortController();
    setError("");
    setBatches(null);
    homeworkRequest<{batches:GradingBatchView[]}>(`/grading?date=${date}&taskId=${encodeURIComponent(taskId)}`,{signal:controller.signal})
      .then(data => { if (!controller.signal.aborted) setBatches(data.batches.filter(b=>b.taskIds?.includes(taskId))); })
      .catch(e => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "题目暂未加载。"); });
    return () => controller.abort();
  }, [date,taskId,needsItems,uncertain,passedWithNote,wrong,blank,feedback,pending,revision]);
  if (!needsItems && !pending) return null;
  const items = batches?.flatMap(batch => (batch.status === "done" ? batch.result?.questions ?? [] : [])
    .map(question=>({batch,question})));
  const groups = [
    ["uncertain", "待家长确认", uncertain], ["passedWithNote", "通过但存疑", passedWithNote],
    ["wrong", "错题", wrong], ["blank", "未作答", blank], ["feedback", "点评", feedback],
  ] as const;
  return <section className={styles.panel} aria-label="逐题核对">
    {pending > 0 && <p role="status">{counts.running ? "系统正在确认" : "等待系统确认"} · {pending}页</p>}
    {groups.map(([verdict,label,count]) => count > 0 && <section key={verdict}>
      <h4><ClipboardCheck size={18} aria-hidden="true"/>{label} · {count}题</h4>
      {items?.filter(i=>i.question.verdict===verdict).map(({batch,question}) =>
        <ReviewItem key={batch.id+":"+question.id} batch={batch} question={question} canManage={canManage}
          expanded={verdict === "passedWithNote" && count === 1}/>)}
    </section>)}
    {needsItems && !batches && !error && <p role="status">正在读取题目…</p>}
    {(error || items && groups.some(([v,,n]) => n > items.filter(i=>i.question.verdict===v).length)) &&
      <p role="alert">{error || "部分题目明细暂未同步。"} <button className="text-button" onClick={()=>setRevision(n=>n+1)}>重新读取</button></p>}
  </section>;
}
