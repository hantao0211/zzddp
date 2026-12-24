"use client";
import { isHelpQuestion } from "@/domain/homework-help";
import {QuestionText, QuestionInline, QuestionNote} from "./question-layout";
import { useEffect,useRef, useState } from "react";
import { CircleAlert, ClipboardCheck } from "lucide-react";
import { readingStageLabels, gradingReadingTitle, type GradedQuestion, type GradingBatchView, type GradingReading, type GradingSummary } from "@/domain/grading";
import { HOMEWORK_PHASES } from "@/domain/homework-usage";
import { gradingFailureText, GRADING_STAGE_LABELS } from "@/domain/grading-failure";
import type { CompletionFeedback } from "@/domain/completion-feedback";
import { reviewedCompletionQuestion, type TaskEvidencePhoto } from "@/domain/homework-task-detail";
import { homeworkPost, homeworkRequest } from "@/services/homework-gateway";
import { pagePhotoUrl } from "@/services/homework-photo";
import { GradingRoundAdoption } from "./grading-round-adoption";
import { FamilyGradeReview, GradeReviewPreview } from "./grade-review-preview";
import { PhotoPreviewButton } from "./photo-preview";
import { isSignatureRecord } from "@/domain/grading-signature";
import styles from "./task-grading-review.module.css";

const verdictText = { correct:"正确", wrong:"错误", blank:"未作答", uncertain:"无法判定", feedback:"点评", passedWithNote:"通过但存疑" };

export function GradingRecheckFailures({question}:{question:GradedQuestion}) {
  if (question.verdict !== "uncertain" || !question.recheckFailures?.length) return null;
  return <div className="grade-explanation" role="status"><strong>本题复查未完成</strong>
    {question.recheckFailures.map(f=><p key={f.round}>{readingStageLabels[f.round]} · {gradingFailureText(f.code).reason}</p>)}
  </div>;
}

function reviewIssue(readings: GradingReading[]) {
  const differs = (field: "studentAnswer" | "expectedAnswer" | "verdict") =>
    new Set(readings.map(r => r[field].trim())).size > 1;
  if (differs("studentAnswer")) return { label:"作答读法不同", help:"请对照原图辨认孩子写的答案，再判断原答对错。" };
  if (differs("expectedAnswer")) return { label:"参考答案不同", help:"请先核对题目要求和参考答案，再判断孩子的原答。" };
  if (differs("verdict")) return { label:"对错判断不同", help:"请对照各轮依据和原图，核对孩子的原答。" };
  return { label:"判定依据不足", help:"请核对原题与孩子的作答。手头依据不足时，可以先保留这题。" };
}

export function GradingRuleEvidence({rules}:{rules:GradingBatchView["ruleUses"]}) {
  if (!rules?.length) return null;
  return <details><summary>本页批改参考的家庭约定</summary>{rules.map(rule=><p key={rule.id}>{rule.quote}<br/><small>{rule.sourceDate} · {rule.trigger} · <a href={`/admin/?memory=${encodeURIComponent(rule.id)}`}>查看约定</a></small></p>)}</details>;
}

function ReviewItem({batch, question:q, canManage, expanded}: {batch:GradingBatchView; question:GradedQuestion; canManage:boolean; expanded:boolean}) {
  const editorRef=useRef<import("./grade-review-preview").FamilyGradeReviewHandle>(null);
  const [usingReading,setUsingReading]=useState(false);
  useEffect(()=>setUsingReading(false),[batch.reviewVersions?.[q.id],q.id]);
  const readings = batch.readings?.[q.id] ?? [];
  const focused = readings.filter(r => r.stage === "focusOne" || r.stage === "focusTwo");
  const basis = q.verdict === "passedWithNote" && focused.length === 2 ? focused : readings;
  const issue = q.recheckFailures?.length ? {label:"补充复查中断",help:"请对照原图及下方已返回的批改依据，逐题确认。"} : reviewIssue(basis);
  const preview = batch.previews?.[q.id];
  const version = batch.reviewVersions?.[q.id];
  const noted = q.verdict === "passedWithNote";
  const needsReview = noted || q.verdict === "uncertain";
  const dissent = noted ? basis.find(r => r.verdict === "wrong" && r.explanation)?.explanation : undefined;
  return <details className={styles.item} open={expanded}>
    <summary><strong>{q.label}</strong>{isHelpQuestion(q) && <span>需要讲解</span>}{needsReview && <span>{noted && dissent && basis.some(r=>r.verdict==="correct") ? "对错判断不同" : issue.label}</span>}</summary>
    <QuestionText text={q.question} answer={q}/>
    {isHelpQuestion(q) && q.expectedAnswer && <QuestionNote text={q.expectedAnswer} label="参考解法"/>}
    <GradingRuleEvidence rules={batch.ruleUses}/>
    {noted && <><p>孩子的作答 · {q.studentAnswer || "未辨清"}</p><p>存疑原因 · {dissent || q.explanation || issue.label}</p></>}
    {q.verdict === "uncertain" && <p>{issue.help}</p>}
    <GradingRecheckFailures question={q}/>
    <PhotoPreviewButton src={pagePhotoUrl(batch.primaryPageId,"full")} alt={q.label+"所在的原图"}>查看本题原图</PhotoPreviewButton>
    {preview && !usingReading && !preview.adoptedStage && <GradeReviewPreview key={preview.id} preview={preview} canConfirm={canManage}/>}
    {needsReview && canManage && version && <FamilyGradeReview key={version} runId={batch.id} questionId={q.id} version={version}
      editorRef={editorRef} onImportReading={()=>setUsingReading(true)} questionLabel={q.label} initiallyOpen={!preview} decisionReadings={readings} initial={{original:q.studentAnswer,expected:q.expectedAnswer,correction:q.familyReview?.correction || ""}}/>}
    {needsReview && !canManage && <p className="hw-secondary">家长登录后可以为这题判定对错。</p>}
    {(needsReview || q.familyReview?.adoptedStage) && readings.length > 0 && <details open={!noted}><summary>各轮批改依据</summary>
    <ul className={styles.rounds}>{readings.map(r => <li key={r.stage}>
      <strong>{gradingReadingTitle(r)} · {verdictText[r.verdict]}</strong>
      <div>读到的作答 · {r.studentAnswer || "未辨清"}</div>
      {r.expectedAnswer && <div>参考答案 · {r.expectedAnswer}</div>}
      {r.explanation && <details><summary>本轮依据</summary><p><QuestionInline text={r.explanation}/></p></details>}
      {canManage && version && !isSignatureRecord(q) && <GradingRoundAdoption runId={batch.id} questionId={q.id} version={version} reading={r} adoptedStage={q.familyReview?.adoptedStage} questionLabel={q.label} onUseForReview={needsReview?reading=>editorRef.current?.fillFromReading(reading):undefined}/>}
    </li>)}</ul></details>}
    {!noted && !readings.length && <p>这题保存的作答 · {q.studentAnswer || "未辨清"}</p>}
    {!noted && q.explanation && <QuestionNote text={q.explanation} label={needsReview?"核对说明":"解析"}/>}
  </details>;
}

function InterruptedResults({history}: {history: NonNullable<GradingBatchView["interrupted"]>}) {
  const {questions, calls} = history;
  const statusText = {returned:"已返回", failed:"失败", interrupted:"中断", running:"已发起"};
  return <>
    {questions.length ? <details><summary>查看已保存的初批 · {questions.length} 题（待复核）</summary>
      <ul className={styles.rounds}>{questions.map(q => <li key={q.label}>
        <strong>{q.label} · 初判{verdictText[q.verdict]}</strong>
        <div>读到的作答 · {q.studentAnswer || "未辨清"}</div>
        {q.explanation && <div>{q.explanation}</div>}
      </li>)}</ul></details> : <p>这页没有可展示的逐题初批记录。</p>}
    {calls.length > 0 && <details><summary>查看各次尝试</summary><ol className={styles.rounds}>{calls.map((c,i) =>
      <li key={i}><strong>第 {c.attempt} 次 · {HOMEWORK_PHASES[c.phase]} · {statusText[c.status]}</strong>{c.reason && <div>{c.reason}</div>}</li>
    )}</ol></details>}
  </>;
}

export function FailedPage({date, batch, label, canManage, showPhoto=true}: {date:string; batch:GradingBatchView; label:string; canManage:boolean; showPhoto?:boolean}) {
  const [state,setState] = useState<"idle"|"sending"|"queued">("idle");
  const [error,setError] = useState("");
  async function retry() {
    if (state !== "idle") return;
    setState("sending"); setError("");
    try {
      await homeworkPost("/grading/retry-page",{date,runId:batch.id});
      setState("queued");
      window.dispatchEvent(new Event("xiaobu:homework-updated"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "重试未提交。"); setState("idle");
    }
  }
  const reason = batch.failure;
  const limit = batch.retryAllowed === false;
  useEffect(()=>{setState("idle");setError("");},[batch.id,batch.attempts,batch.failure?.failedAt]);
  return <div className={styles.problemPage}>
    {label && <strong>{label}</strong>}
    <p>{reason && reason.stage !== "unknown" ? GRADING_STAGE_LABELS[reason.stage] + "时中断" : "本页批改中断"}{batch.attempts ? ` · 已尝试 ${batch.attempts} 次` : ""}</p>
    <p>{reason?.reason || "这页没有保存具体失败原因。"}</p>
    {canManage && batch.interrupted && <InterruptedResults history={batch.interrupted}/>}
    {limit ? <p>这页已达到重试上限，请联系维护人员。</p> :
      reason && ["HTTP_401","HTTP_403","BUDGET_LIMIT","INVALID_IMAGES","SUPERSEDED"].includes(reason.code) ? <p>{reason.nextStep}</p> :
      <p>{canManage ? "原图已保存，只重试这一页。" : "原图已保存，家长可以重试这一页。"}</p>}
    <div className={styles.actions}>
      {canManage && !limit && <button className="button primary compact" type="button" onClick={retry} disabled={state!=="idle"}>{state==="idle" ? "重试这页批改" : state==="sending" ? "正在提交…" : "已排队"}</button>}
      {showPhoto && <PhotoPreviewButton src={pagePhotoUrl(batch.primaryPageId,"full")} alt={label}>查看这张原图</PhotoPreviewButton>}
    </div>
    {error && <p role="alert">{error}</p>}
  </div>;
}

type CompletionPrompt = {
  part:Parameters<typeof reviewedCompletionQuestion>[0]; feedback:CompletionFeedback; saved:()=>Promise<void>;
};
export function TaskGradingReview({date,taskId,counts,canManage,photos,openFailedPages,completion}: {completion?:CompletionPrompt;date:string;taskId:string;photos:TaskEvidencePhoto[];openFailedPages:()=>void;counts:GradingSummary["tasks"][string];canManage:boolean}) {
  const [revision, setRevision] = useState(0);
  const [confirming,setConfirming] = useState(false);
  const [confirmError,setConfirmError] = useState("");
  const [batches,setBatches] = useState<GradingBatchView[] | null>(null);
  const [error,setError] = useState("");
  useEffect(() => {
    const reload = () => setRevision(n => n+1);
    window.addEventListener("xiaobu:homework-updated", reload);
    return () => window.removeEventListener("xiaobu:homework-updated", reload);
  }, []);
  const {uncertain, passedWithNote = 0, wrong, blank, feedback, pending, failed, incomplete} = counts;
  const checkCompletion = !!completion && canManage;
  const needsItems = checkCompletion || uncertain + passedWithNote + wrong + blank + feedback + failed + incomplete > 0;
  useEffect(() => {
    if (!needsItems) return;
    const controller = new AbortController();
    setError(""); setBatches(null);
    homeworkRequest<{batches:GradingBatchView[]}>(`/grading?date=${date}&taskId=${encodeURIComponent(taskId)}`,{signal:controller.signal})
      .then(data => { if (!controller.signal.aborted) setBatches(data.batches.filter(b=>b.taskIds?.includes(taskId))); })
      .catch(e => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "题目暂未加载。"); });
    return () => controller.abort();
  }, [date,taskId,needsItems,uncertain,passedWithNote,wrong,blank,feedback,pending,failed,incomplete,revision]);
  if (!needsItems && !pending) return null;
  const items = batches?.flatMap(batch => (batch.status === "done" ? batch.result?.questions ?? [] : [])
    .map(question=>({batch,question})));
  const failedPages = batches?.filter(b=>b.status === "failed");
  const partialPages = batches?.filter(b=>b.status === "done" && b.result?.scopeComplete === false);
  function photoLabel(batch:GradingBatchView) {
    const i = photos.findIndex(p=>p.pageId === batch.primaryPageId);
    return i < 0 ? batch.title + " · 作业原图" : `照片 ${i+1} · ${photos[i].name} · 原件第${photos[i].number}页`;
  }
  const blankLabel = !counts.needsHelp ? "未作答" : counts.needsHelp===blank ? "需要讲解" : "需要讲解或未作答";
  const groups = [
    ["uncertain", "待家长确认", uncertain], ["passedWithNote", "通过但存疑", passedWithNote],
    ["wrong", "错题", wrong], ["blank", blankLabel, blank], ["feedback", "点评", feedback],
  ] as const;
  const reviewedLabel = checkCompletion && batches && !error ? reviewedCompletionQuestion(completion.part,batches)?.label : null;
  async function confirmFinished(){
    if(!completion || !reviewedLabel || confirming) return;
    setConfirming(true); setConfirmError("");
    try {
      await homeworkPost("/completion-feedback",{date,taskId,token:completion.feedback.token,previousId:completion.feedback.latest?.id ?? null,
        reason:"other",note:(reviewedLabel+"已由家长判对，家长已核对整项作业。").slice(0,240),confirm:true});
      await completion.saved();
      window.dispatchEvent(new Event("xiaobu:growth-updated"));
    } catch(e){setConfirmError(e instanceof Error ? e.message : "未能确认完成，请重试。");}
    finally{setConfirming(false);}
  }
  return <section className={styles.panel} aria-label="逐题核对">
    {reviewedLabel && completion && <div className={styles.problemPage} aria-label="确认整项作业">
      <strong>{reviewedLabel} · 家长已判正确</strong>
      <p>完成检查只剩一处待核对：{completion.part.label}。整项作业都做完了吗？</p>
      <button type="button" className="button primary compact" disabled={confirming} onClick={()=>void confirmFinished()}>{confirming?"正在确认…":"确认整项已做完"}</button>
      {confirmError && <p role="alert">{confirmError}</p>}
    </div>}
    {failed > 0 && <section aria-label="未完成的批改">
      <h4><CircleAlert size={18} aria-hidden="true"/>批改未完成 · {failed}页</h4>
      {failedPages?.map(b => <FailedPage key={b.id} date={date} batch={b} label={photoLabel(b)} canManage={canManage}/>)}
      {canManage && failedPages?.some(b=>b.retryAllowed !== false) && <button className="text-button" onClick={openFailedPages}>查看当天未批完的页</button>}
      {!!items?.length && <p>其余页面已有 {items.length} 题批改结果。</p>}
    </section>}
    {incomplete > 0 && <section aria-label="未完整识别的页面"><h4><CircleAlert size={18} aria-hidden="true"/>部分题未完整识别 · {incomplete}页</h4>
      {partialPages?.map(b=><div key={b.id} className={styles.problemPage}><strong>{photoLabel(b)}</strong>
        <p>{b.result?.note || "本页只识别了部分题目，记录里没有标出具体漏了哪题。"}</p>
        <PhotoPreviewButton src={pagePhotoUrl(b.primaryPageId,"full")} alt={photoLabel(b)}>查看这张原图</PhotoPreviewButton>
      </div>)}</section>}
    {pending > 0 && <p role="status">{counts.running ? "系统正在确认" : "等待系统确认"} · {pending}页</p>}
    {groups.map(([verdict,label,count]) => count > 0 && <section key={verdict}>
      <h4><ClipboardCheck size={18} aria-hidden="true"/>{label} · {count}题</h4>
      {items?.filter(i=>i.question.verdict===verdict).map(({batch,question}) =>
        <ReviewItem key={batch.id+":"+question.id} batch={batch} question={question} canManage={canManage}
          expanded={isHelpQuestion(question) || (verdict === "passedWithNote" || verdict === "uncertain") && uncertain + passedWithNote === 1}/>)}
    </section>)}
    {needsItems && !batches && !error && <p role="status">正在读取题目…</p>}
    {(error || items && ((failedPages?.length ?? 0) < failed || (partialPages?.length ?? 0) < incomplete || groups.some(([v,,n]) => n > items.filter(i=>i.question.verdict===v).length))) &&
      <p role="alert">{error || "部分题目明细暂未同步。"} <button className="text-button" onClick={()=>setRevision(n=>n+1)}>重新读取</button></p>}
  </section>;
}
