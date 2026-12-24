"use client";
import { isHelpQuestion } from "@/domain/homework-help";
import { SubjectBadge } from "@/components/subject-badge";
import {QuestionText, QuestionAnswers, QuestionNote, QuestionInline} from "./question-layout";
import type { Selections } from "./mistake-advanced-filters";
import { GradingPageNote } from "./grading-page-note";
import { readableGradeText } from "@/domain/grading-page-note";
import { BackLabel } from "./back-label";
import { LearningScopeSchema, PracticeSubjectSchema, scopeLabels, type LearningScope, type PracticeSubject } from "@/domain/practice";
import {MistakeInsights,QuestionTags} from "./mistake-insights";
import {dimensions,type Dimension,type Analysis} from "@/domain/assessment";
import { GradingRoundAdoption } from "./grading-round-adoption";
import { FamilyGradeReview, GradeReviewPreview } from "./grade-review-preview";
import type { GradePreview } from "@/domain/grade-review";
import { HomeworkPhoto } from "./homework-photo";
import { PhotoPreviewButton } from "./photo-preview";
import { pagePhotoUrl } from "@/services/homework-photo";
import { gradingDisplayQuestion, gradingTakeaway, mistakeQuestionSummary } from "@/domain/grading-display";
import { gradingProgressText } from "@/domain/grading-progress";
import { MistakeReview } from "./mistake-review";
import { useCallback, useEffect, useRef, useState } from "react";
import { homeworkPost, homeworkRequest } from "@/services/homework-gateway";
import { readingStageLabels, gradingReadingTitle } from "@/domain/grading";
import { FailedPage, GradingRuleEvidence, GradingRecheckFailures } from "./task-grading-review";
import type { GradedQuestion, GradingReading, GradingBatchView, GradingSummary, MistakeView } from "@/domain/grading";
import { BookOpen, Image, ChevronLeft, ChevronRight, ChevronUp, MessageCircle, PencilLine, X } from "lucide-react";
import type { MistakeSort } from "@/domain/mistake-sort";
import { isSignatureRecord } from "@/domain/grading-signature";
import { MistakeSortControls } from "./mistake-sort-controls";
import { MistakeFilterMenu } from "./mistake-filter-menu";
import { GradingFilters, filterLabels, type GradingFilter } from "./grading-filters";
import { StatusIndicator } from "./status-indicator";
const verdicts = { passedWithNote: "通过但存疑", correct: "正确", wrong: "错误 · 已入错题本", blank: "未作答", uncertain: "AI尚未确认", feedback: "主观题点评" };
function Photo({ id, url, alwaysOpen = false }: { id: string; url?: string; alwaysOpen?: boolean }) {
  const [open, setOpen] = useState(false);
  const alt = url ? "这道题所在的原卷" : "这道题所在的作业原图";
  return <div className="grade-photo">
    {!alwaysOpen && <button type="button" className="text-button" onClick={() => setOpen(!open)}>
      {open ? <ChevronUp size={17} aria-hidden="true" /> : <Image size={17} aria-hidden="true" />}
      {open ? "收起原图" : "查看原题照片"}
    </button>}
    {(open || alwaysOpen) && <>
      {url ? <img src={url} alt={alt} loading="lazy" /> : <HomeworkPhoto pageId={id} alt={alt} />}
      <div className="grade-photo-actions">
        <PhotoPreviewButton src={url || pagePhotoUrl(id, "full")} alt={alt}>查看高清大图</PhotoPreviewButton>
        <a className="text-button" href={url || pagePhotoUrl(id, "screen", true)} download>下载图片</a>
      </div>
    </>}
  </div>;
}
function Explanation({detailMode,label,children}: {detailMode:boolean;label:string;children:React.ReactNode}) {
  return detailMode ? <div className="grade-explanation">{children}</div> : <details className="grade-explanation"><summary>{label}</summary>{children}</details>;
}
export function QuestionCard({ showChat = true, question, date, subject, title, pageId, imageUrl, displayLabel, preview, runId, version, canConfirm = false, detailMode = false, readings = [] }: { showChat?: boolean; detailMode?: boolean; runId?: string; version?: string; preview?: GradePreview; canConfirm?: boolean; readings?: GradingReading[]; question: GradedQuestion; date: string; subject: string; title?: string; pageId: string; imageUrl?: string; displayLabel?: string }) {
  const q = gradingDisplayQuestion(question, readings);
  const editorRef=useRef<import("./grade-review-preview").FamilyGradeReviewHandle>(null);
  const [usingReading,setUsingReading]=useState(false);
  useEffect(()=>setUsingReading(false),[version,question.id]);
  const signature = isSignatureRecord(q);
  const takeaway = signature ? "" : gradingTakeaway(q, readings);
  const [tab,setTab] = useState<"result"|"photo"|"review">("result");
  const [round,setRound] = useState<GradingReading["stage"]>();
  const uniform = readings.length > 1 && ["correct","wrong","blank"].includes(readings[0].verdict)
    && readings.every(r => r.verdict === readings[0].verdict && r.expectedAnswer === readings[0].expectedAnswer);
  const currentRound = readings.find(r => r.stage === round) ?? readings[0];
  const chat = showChat && <button className="text-button" onClick={() => window.dispatchEvent(new CustomEvent("xiaobu:ask-homework", { detail: { date, gradingTopic: { pageId, questionId: question.id, label: `${subject} · ${displayLabel || q.label}`.slice(0,400), stem: q.question.slice(0,600) } } }))}><MessageCircle size={17} aria-hidden="true" />和小步聊这题</button>;
  const readingDetail = (r: GradingReading) => <div key={r.stage} className="grade-reading">{!uniform && <strong>{gradingReadingTitle(r)}</strong>}
        <p>AI 读到：{r.studentAnswer || "未辨清"} · {filterLabels[r.verdict]} · 把握{{ high: "高", medium: "中", low: "低" }[r.confidence]}</p>
        {r.explanation && r.explanation !== filterLabels[r.verdict] && <p><QuestionInline text={r.explanation}/></p>}
        {!signature && canConfirm && runId && version && <GradingRoundAdoption runId={runId} questionId={q.id} version={version} reading={r} adoptedStage={q.familyReview?.adoptedStage} questionLabel={q.label} onUseForReview={reading=>{setTab("review");editorRef.current?.fillFromReading(reading);}}/>}
      </div>;
  return <article className={`grade-question grade-verdict-${q.verdict}`}>
    <div className="grade-question-heading"><h3>{displayLabel || q.label}</h3><StatusIndicator kind={q.verdict === "passedWithNote" ? "correct" : q.verdict} className="grade-verdict-badge">{signature ? "签名记录" : isHelpQuestion(q) ? "错题 · 需要讲解" : verdicts[q.verdict]}</StatusIndicator></div>
    {takeaway && <p className="grade-takeaway">{q.verdict === "passedWithNote" && "疑点 · "}<QuestionInline text={takeaway}/></p>}
    {q.familyReview && <p className="grade-source">家长已{q.familyReview.adoptedStage ? `采用${readingStageLabels[q.familyReview.adoptedStage]}的结果` : "核对"}{q.familyReview.correction && ` · 已订正为「${q.familyReview.correction}」`}</p>}
    {detailMode && <div className="grade-detail-tabs" role="group" aria-label="本题内容">
      <button type="button" aria-pressed={tab === "result"} onClick={() => setTab("result")}>批改依据</button>
      <button type="button" aria-pressed={tab === "photo"} onClick={() => setTab("photo")}>原题照片</button>
      {(preview || (canConfirm && version)) && <button type="button" aria-pressed={tab === "review"} onClick={() => setTab("review")}>{preview ? "更正建议" : "家长核对"}</button>}
    </div>}
    {preview && !usingReading && !preview.adoptedStage && (!detailMode || tab === "review") && <GradeReviewPreview key={preview.id} preview={preview} canConfirm={canConfirm} />}
    {(!detailMode || tab === "result") && <Explanation detailMode={detailMode} label={(q.verdict === "uncertain" || q.verdict === "passedWithNote") && readings.length ? "查看复核记录" : "查看详情"}>
      {!detailMode && <p className="grade-source"><SubjectBadge subject={subject} /> {date}{title && ` · ${title}`}</p>}
      <QuestionText className="grade-stem" text={q.question} answer={q}/>
      <GradingRecheckFailures question={q}/>
      <QuestionAnswers wrong={q.verdict==="wrong"} student={{
        label:signature?"签名及日期":q.verdict==="uncertain"?"AI 读到的作答":"识别到的作答",
        value:q.studentAnswer||"未填写或未识别清楚"}}
        reference={q.expectedAnswer&&q.verdict!=="uncertain"&&q.verdict!=="passedWithNote"?
          {label:q.verdict==="feedback"?"参考思路":"参考答案",value:q.expectedAnswer}:undefined}/>
      {isHelpQuestion(q) && readings.length > 0 ? <details className="grade-rounds">
        <summary>查看原始识读记录</summary>
        {readings.map(readingDetail)}
      </details> : uniform ? <details className="grade-rounds">
        <summary>{readings.length} 轮均判为{filterLabels[currentRound.verdict]} · 查看记录</summary>
        <select aria-label="选择批改轮次" value={currentRound.stage} onChange={e=>setRound(e.target.value as GradingReading["stage"])}>
          {readings.map(r=><option key={r.stage} value={r.stage}>{gradingReadingTitle(r)}</option>)}
        </select>
        {readingDetail(currentRound)}
      </details> : readings.map(readingDetail)}
      {q.explanation && q.explanation !== takeaway && !(q.verdict === "uncertain" && q.explanation === "两次识别或独立解答未取得一致结果，尚未判对错。") && <QuestionNote text={q.explanation} label={q.verdict==="uncertain"?"核对说明":"解析"}/>}
      {q.verdict === "wrong" && <div className="grade-cause"><strong>可能的错因 · {q.cause}</strong><p>{q.causeExplanation || "仅凭这一次作答还不能确定原因。"}</p>{q.nextStep && <><strong>下一步怎么做</strong><p>{q.nextStep}</p></>}</div>}
      {!!q.knowledgePoints.length && <p className="grade-source">知识点：{q.knowledgePoints.join("、")}</p>}
    </Explanation>}
    {detailMode ? <>{tab === "photo" && <Photo id={pageId} url={imageUrl} alwaysOpen />}{tab === "result" && chat}</> :
      <div className="grade-question-actions"><Photo id={pageId} url={imageUrl} />{chat}</div>}
    {canConfirm && version && runId && <div hidden={detailMode && tab !== "review"}><FamilyGradeReview onImportReading={()=>setUsingReading(true)} editorRef={editorRef} questionLabel={q.label} decisionReadings={readings.length?readings:undefined} signature={signature} initiallyOpen={detailMode && !preview} key={version + (preview?.id || "")} runId={runId} questionId={question.id} version={version} initial={{original:q.studentAnswer,expected:q.expectedAnswer,correction:q.familyReview?.correction || ""}} /></div>}
  </article>;
}
function pageStatus(batch: GradingBatchView) {
  if (batch.status === "failed") return "批改未完成";
  if (batch.status === "running") return "正在批改";
  if (batch.status === "done") return batch.result?.scopeComplete ? "已批改" : "部分已批";
  return "等待批改";
}

function GradeDetail({close, position, count, move, itemKey, children, label = "批改详情"}: {
  label?: string;
  close: () => void; position: number; count: number; move: (index: number) => void; itemKey: string; children: React.ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return <dialog ref={dialog} className="dialog grade-detail-dialog" aria-label={label} onCancel={e => { e.preventDefault(); close(); }}>
    <header className="grade-detail-nav">
      <button type="button" onClick={close}><BackLabel>返回列表</BackLabel></button>
      <div><button type="button" aria-label="上一条" disabled={position <= 0} onClick={() => move(position - 1)}><ChevronLeft size={18} /></button>
        {position >= 0 && <span>{position + 1} / {count}</span>}
        <button type="button" aria-label="下一条" disabled={position < 0 || position + 1 >= count} onClick={() => move(position + 1)}><ChevronRight size={18} /></button></div>
    </header>
    {/* Reset the whole detail only on navigation. Siblings must not share the item key. */}
    <div key={itemKey} className="grade-detail-body">{children}</div>
  </dialog>;
}
export function GradingPanel({ date, canManage = true, focusFailures = false }: { date: string; canManage?: boolean; focusFailures?: boolean }) {
  const listHeading = useRef<HTMLHeadingElement>(null);
  const [page, setPage] = useState(0);
  type RowId = { batchId: string; questionId?: string };
  const [selected, setSelected] = useState<RowId | null>(null);
  const navigation = useRef<RowId[]>([]);
  const opener = useRef<HTMLButtonElement | null>(null);
  const [data, setData] = useState<{ summary: GradingSummary; batches: GradingBatchView[]; archivedPages?:{pageId:string;title:string;subject:string}[] } | null>(null), [error, setError] = useState("");
  const [filter, setFilter] = useState<GradingFilter>(focusFailures ? "ungraded" : "attention"), [retrying, setRetrying] = useState(false);
  useEffect(() => {
    let live = true; setData(null); setError("");
    const load = async () => { try { const next = await homeworkRequest<{ summary: GradingSummary; batches: GradingBatchView[] }>(`/grading?date=${date}`); if (live) { setData(next); setError(""); } } catch (e) { if (live) setError(e instanceof Error ? e.message : "批改记录暂未读取成功"); } };
    void load(); const reload=()=>void load(); window.addEventListener("xiaobu:homework-updated",reload); const timer = setInterval(() => { if (!document.hidden) void load(); }, 4000); return () => { live = false; clearInterval(timer); window.removeEventListener("xiaobu:homework-updated",reload); };
  }, [date]);
  useEffect(() => {
    setSelected(null);
    setPage(0);
    setFilter(focusFailures ? "ungraded" : "attention");
  }, [date, focusFailures]);
  function chooseFilter(next: GradingFilter) {
    setFilter(current => current === next ? "all" : next);
    setPage(0);
  }
  const openedFromMemory=useRef("");
  useEffect(()=>{
    const query=new URLSearchParams(location.search);
    const id=query.get("gradingRun");
    if(!data || !id || query.get("studyDate")!==date || openedFromMemory.current===id) return;
    openedFromMemory.current=id;
    const batch=data.batches.find(b=>b.id===id);
    if(!batch){setError("这次批改已更新，请查看当天最新题卡。");return;}
    const items=batch.result?.questions.map(q=>({batchId:id,questionId:q.id})) || [];
    navigation.current=items.length ? items : [{batchId:id}];
    setSelected(navigation.current.find(item=>item.questionId===query.get("question")) ?? navigation.current[0]);
  },[data,date]);
  const batches = data?.batches ?? [];
  const ungradedPages = batches.filter(batch => batch.status !== "done" || !batch.result?.scopeComplete);
  const isCategory = filter !== "all" && filter !== "attention" && filter !== "ungraded";
  type Row = { batch: GradingBatchView; question?: GradedQuestion };
  const rows: Row[] = [];
  let shownCount = 0;
  for (const batch of batches) {
    if (!isCategory && (batch.status !== "done" || !batch.result?.scopeComplete)) rows.push({batch});
    if (filter === "ungraded" || batch.status !== "done") continue;
    if (filter === "all" && batch.result?.scopeComplete && !batch.result.questions.length) rows.push({batch});
    for (const q of batch.result?.questions || []) {
      if (filter === "all" || filter === q.verdict || (filter === "attention" && (batch.previews?.[q.id] || (!isSignatureRecord(q) && q.verdict !== "correct" && q.verdict !== "passedWithNote")))) {
        rows.push({batch,question:q});
        shownCount++;
      }
    }
  }
  const pageSize = 10;
  const pageCount = Math.ceil(rows.length / pageSize);
  const currentPage = Math.min(page, Math.max(0,pageCount - 1));
  const start = currentPage * pageSize;
  const groups: { subject: string; title: string; rows: Row[] }[] = [];
  for (const row of rows.slice(start, start + pageSize)) {
    const {subject, title} = row.batch;
    const previous = groups.at(-1);
    if (previous && previous.subject === subject && previous.title === title) previous.rows.push(row);
    else groups.push({subject, title, rows:[row]});
  }
  const selectedBatch = batches.find(batch => batch.id === selected?.batchId);
  const selectedQuestion = selectedBatch?.result?.questions.find(q => q.id === selected?.questionId);
  const selectedIndex = navigation.current.findIndex(row => row.batchId === selected?.batchId && row.questionId === selected?.questionId);
  function openRow(row: Row, button: HTMLButtonElement) {
    opener.current = button;
    navigation.current = rows.map(({batch,question}) => ({batchId:batch.id,questionId:question?.id}));
    setSelected({batchId:row.batch.id,questionId:row.question?.id});
  }
  function turnPage(next: number) {
    setPage(next);
    listHeading.current?.focus({preventScroll:true});
    listHeading.current?.scrollIntoView({block:"nearest"});
  }
  const progressText = data ? gradingProgressText(data.batches, data.summary.pending) : null;
  return <section className="card grade-panel" aria-label="批改结果"><h2>批改结果</h2>
    {error && <p role="alert" className="form-error">{error}</p>}
    {!data ? <p>正在读取批改记录…</p> : !data.summary.enabled ? <p>自动批改尚未启用。</p> : <>
      <GradingFilters value={filter} onChange={chooseFilter} summary={data.summary} ungraded={ungradedPages.length} />
      {canManage && data.archivedPages?.map(p=><article key={p.pageId}>
        <strong><SubjectBadge subject={p.subject} /> {p.title}</strong><p>这页有历史批改，当前清单里还没有题卡。</p>
        <PhotoPreviewButton src={pagePhotoUrl(p.pageId,"full")} alt={p.title+"原图"}>查看原图</PhotoPreviewButton>
        <button type="button" className="button secondary" disabled={retrying} onClick={async()=>{
          setRetrying(true);try{await homeworkPost("/grading/restore-page",{date,pageId:p.pageId});setData(await homeworkRequest(`/grading?date=${date}`));setError("");}
          catch(e){setError(e instanceof Error?e.message:"暂时无法恢复这页批改");}finally{setRetrying(false);}
        }}>按当前要求恢复本页批改</button>
      </article>)}
      {!data.batches.length && <div><p>还没有批改记录。新上传的书面作业会自动处理；已上传的作业可以直接开始，无需重新上传。</p>{canManage && <button className="button primary" disabled={retrying} onClick={async () => { setRetrying(true); try { await homeworkPost("/grading/start", { date }); setError(""); } catch (e) { setError(e instanceof Error ? e.message : "暂时无法开始批改"); } finally { setRetrying(false); } }}>批改这一天的作业</button>}</div>}
      {!!batches.length && <h3 ref={listHeading} tabIndex={-1} className="grade-list-caption">{filter === "ungraded" ? `未批改 · ${ungradedPages.length}页` : isCategory ? `只看${filterLabels[filter]} · ${shownCount}题` : `${filter === "all" ? "全部题目" : "需要留意"} · ${shownCount}题`}</h3>}
      {!!batches.length && !rows.length && <p className="grade-filter-empty">{filter === "ungraded" ? "暂无未批改的页面。" : filter === "feedback" ? "暂无点评。" : isCategory ? `暂无${filterLabels[filter]}的题目。` : "当前没有需要留意的题。"}</p>}
      {groups.map(group => <section key={group.rows[0].batch.id} className="grade-assignment" aria-label={group.subject+" · "+group.title}>
        <h4 className="grade-list-group"><SubjectBadge subject={group.subject} />{group.title}</h4>
        {group.rows.map(({batch,question}) => {
          const q = question && gradingDisplayQuestion(question, batch.readings?.[question.id]);
          const status = q && isSignatureRecord(q) ? "签名记录" : q ? isHelpQuestion(q) ? "需要讲解" : filterLabels[q.verdict] : pageStatus(batch);
          const hint = q && isSignatureRecord(q) ? q.studentAnswer : q ? (q.familyReview?.correction ? `已订正为「${q.familyReview.correction}」` : gradingTakeaway(q,batch.readings?.[q.id]) || q.question) : batch.failure?.reason || (batch.status==="done" ? "" : readableGradeText(batch.note || ""));
          return <button key={JSON.stringify([batch.id,q?.id])} type="button" className="grade-result-row" onClick={e => openRow({batch,question}, e.currentTarget)}>
            <span className="grade-row-copy"><strong>{q?.label || "本页批改"}</strong>{hint && <small>{hint}</small>}</span>
            <span className={`grade-row-status status-${q ? q.verdict === "passedWithNote" ? "correct" : q.verdict : batch.status === "failed" ? "wrong" : "pending"}`}>{q && batch.previews?.[q.id] ? "待家长确认" : status}</span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>;
        })}
      </section>)}
      {pageCount > 1 && <nav className="grade-list-pages" aria-label="批改结果翻页">
        <button type="button" disabled={currentPage === 0} onClick={() => turnPage(currentPage - 1)}>上一页</button>
        <span>{currentPage + 1} / {pageCount}</span>
        <button type="button" disabled={currentPage + 1 >= pageCount} onClick={() => turnPage(currentPage + 1)}>下一页</button>
      </nav>}
      {selected && <GradeDetail close={() => {
        setSelected(null);
        requestAnimationFrame(() => (opener.current?.isConnected ? opener.current : listHeading.current)?.focus({preventScroll:true}));
      }} position={selectedIndex} count={navigation.current.length} move={index => setSelected(navigation.current[index])} itemKey={JSON.stringify(selected)}>
        {selectedBatch && (selectedQuestion || !selected.questionId) ? <>
          <p className="grade-detail-source"><SubjectBadge subject={selectedBatch.subject} /> {date.replaceAll("-","/")} · {selectedBatch.title}</p>
          <GradingRuleEvidence rules={selectedBatch.ruleUses}/>
          {selectedBatch.rulesChanged && <div className="grade-explanation">
            <small>这页批改后，家庭约定有更新。</small>
            {canManage && <button type="button" className="text-button" disabled={retrying} onClick={async () => {
              setRetrying(true);
              try {
                const next = await homeworkPost<{id:string}>("/grading/regrade", {runId:selectedBatch.id});
                const refreshed = await homeworkRequest<{summary:GradingSummary;batches:GradingBatchView[]}>(`/grading?date=${date}`);
                setData(refreshed); setError(""); navigation.current = [{batchId:next.id}]; setSelected({batchId:next.id});
              } catch (e) { setError(e instanceof Error ? e.message : "暂时无法重新批改"); }
              finally { setRetrying(false); }
            }}>按当前约定重批本页</button>}
            {error && <p role="alert">{error}</p>}
          </div>}
          {selectedQuestion ? <QuestionCard detailMode question={selectedQuestion} preview={selectedBatch.previews?.[selectedQuestion.id]} runId={selectedBatch.id} version={selectedBatch.reviewVersions?.[selectedQuestion.id]} canConfirm={canManage} readings={selectedBatch.readings?.[selectedQuestion.id]} date={date} subject={selectedBatch.subject} title={selectedBatch.title} pageId={selectedBatch.primaryPageId} /> :
            <section className="grade-page-detail" aria-label="本页批改情况">
              <h3>{pageStatus(selectedBatch)}</h3>
              {selectedBatch.status === "failed" ? <FailedPage date={date} batch={selectedBatch} canManage={canManage} showPhoto={false} label=""/> : <p>{selectedBatch.status === "done" ? selectedBatch.result?.scopeComplete ? "本页已完成批改。" : selectedBatch.result?.questions.length ? "已批改的内容可在「全部题目」中查看。" : "这页还没有逐题结果。" : readableGradeText(selectedBatch.note || "") || progressText}</p>}
              {error && <p role="alert">{error}</p>}
              <button className="text-button" type="button" onClick={() => window.dispatchEvent(new CustomEvent("xiaobu:ask-homework", { detail: {
                date, gradingTopic: { batchId: selectedBatch.id, pageId: selectedBatch.primaryPageId, label: `${selectedBatch.subject} · ${selectedBatch.title}`.slice(0,400), stem: pageStatus(selectedBatch) },
              } }))}><MessageCircle size={17} aria-hidden="true" />和小步聊这页</button>
              <Photo id={selectedBatch.primaryPageId} />
            </section>}
          {selectedBatch.status !== "failed" && <GradingPageNote page={!selectedQuestion}
            note={selectedBatch.result?.note || (selectedQuestion || selectedBatch.status === "done" ? selectedBatch.note : "") || ""}/>}
        </> : <p>这条记录已经更新，请返回列表查看。</p>}
      </GradeDetail>}
    </>}
  </section>;
}
const MISTAKE_PAGE_SIZE = 10;
type MistakePage = { total: number; items: MistakeView[];analysis?:Analysis;options?:Record<Dimension,string[]>;indexing?:boolean };
function mistakeSourceLabel(item: MistakeView, compact = false) {
  const source = item.provenance;
  if (source?.kind === "exam") return `试卷 · ${source.title}`;
  if (source?.kind === "assignment") return `${compact ? "作业" : "来自作业"} · ${source.title}`;
  if (source?.kind === "practice" || item.origin === "practice") {
    return `${compact ? "小练习" : "来自小练习"} · ${source?.title || item.title}`;
  }
  return source?.title ? `未匹配作业 · ${source.title}` : compact ? "作业待匹配" : "未匹配具体作业";
}
type MistakeFilters = { subject: PracticeSubject | ""; scope: LearningScope | ""; sort: MistakeSort; more?:Selections };

function readMistakes(filters: MistakeFilters, offset: number, signal: AbortSignal, limit=MISTAKE_PAGE_SIZE) {
  const query = new URLSearchParams({ offset: String(offset), limit: String(limit), sort: filters.sort });
  if (filters.subject) query.set("subject", filters.subject);
  if (filters.scope) query.set("scope", filters.scope);
  if(filters.more){
    for(const d of dimensions)for(const value of filters.more[d]??[])query.append(d,value);
    for(const k of ["from","to","grain"] as const)if(filters.more[k])query.set(k,filters.more[k]);
  }
  return homeworkRequest<MistakePage>(`/mistakes?${query}`, { signal });
}

function MistakeScopeEditor({ item, close, saved }: {
  item: MistakeView; close: () => void; saved: () => void;
}) {
  const summary = mistakeQuestionSummary(item.question);
  const current = item.scope || "unknown";
  const [scope, setScope] = useState<LearningScope>(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const saving = useRef(false);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function save() {
    if (saving.current || current === scope) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await homeworkRequest(`/practice/scopes/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope }),
      });
      saved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "归属暂未保存，请重试。");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <dialog ref={dialog} className="reading-dialog mistake-scope-dialog" aria-labelledby="mistake-scope-title"
    onCancel={event => { event.preventDefault(); if (!saving.current) close(); }}>
    <header>
      <h2 id="mistake-scope-title">更改本题归属</h2>
      <button type="button" className="icon-button" aria-label="关闭归属编辑" disabled={busy} onClick={close}><X aria-hidden="true" /></button>
    </header>
    <form className="reading-dialog-body" onSubmit={event => { event.preventDefault(); void save(); }}>
      <p><strong>{summary.title}{isHelpQuestion(item.question) && " · 需要讲解"}</strong></p>
      {summary.preview && <p className="reading-muted">{summary.preview}</p>}
      <p className="mistake-origin">{mistakeSourceLabel(item)}</p>
      <p className="reading-muted"><SubjectBadge subject={item.subject} /> {item.date}</p>
      <label>本题归属
        <select value={scope} disabled={busy} onChange={event => setScope(LearningScopeSchema.parse(event.target.value))}>
          {LearningScopeSchema.options.map(value => <option key={value} value={value}>{scopeLabels[value]}</option>)}
        </select>
      </label>
      <p className="reading-muted">这里只更改这一题，原作业和其他错题的归属保持原样。</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="reading-record-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={close}>取消</button>
        <button type="submit" className="button primary" disabled={busy || scope === current}>{busy ? "正在保存…" : "保存归属"}</button>
      </div>
    </form>
  </dialog>;
}

export function MistakeBook({ canManage = false, initialReview = false }: { canManage?: boolean; initialReview?: boolean }) {
  const [filters, setFilters] = useState<MistakeFilters>({ subject: "", scope: "", sort:"newest" });
  const [data, setData] = useState<MistakePage | null>(null);
  const [review,setReview]=useState(initialReview);
  const readReview=useCallback((offset:number,signal:AbortSignal)=>readMistakes(filters,offset,signal,30),[filters]);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<MistakeView | null>(null);
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const requests = useRef<AbortController>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const openIdRef = useRef(openId);
  openIdRef.current = openId;

  useEffect(() => {
    if(review)return;
    const controller = new AbortController();
    const { signal } = controller;
    requests.current = controller;
    let loading = false;

    async function load() {
      if (loading) return;
      loading = true;
      try {
        const next = await readMistakes(filters, page * MISTAKE_PAGE_SIZE, signal);
        if (signal.aborted) return;
        const lastPage = Math.max(0, Math.ceil(next.total / MISTAKE_PAGE_SIZE) - 1);
        if (page > lastPage) {
          setData(null);
          setOpenId(null);
          setPage(lastPage);
          return;
        }
        setData(next);
        setOpenId(current => next.items.some(item => item.id === current) ? current : null);
        setError("");
      } catch (e) {
        if (!signal.aborted) setError(e instanceof Error ? e.message : "错题本暂未读取成功。");
      } finally {
        loading = false;
      }
    }
    void load();
    const timer = setInterval(() => {
      if (!document.hidden && page === 0 && !openIdRef.current) void load();
    }, 6000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [filters, page, revision, review]);

  function resetResults() {
    requests.current?.abort();
    setData(null);
    setError("");
    setOpenId(null);
  }

  function changeFilters(next: MistakeFilters) {
    if (next.subject === filters.subject && next.scope === filters.scope && next.more===filters.more && next.sort===filters.sort) return;
    requests.current?.abort();
    setOpenId(null);
    setPage(0);
    setFilters(next);
  }

  function changePage(next: number) {
    resetResults();
    setPage(next);
    heading.current?.focus();
  }

  const index = data?.items.findIndex(item => item.id === openId) ?? -1;
  const selected = data?.items[index];
  const sortField = filters.sort === "oldest" || filters.sort === "newest" ? "date" : "occurrences";
  const pageCount = Math.ceil((data?.total ?? 0) / MISTAKE_PAGE_SIZE);
  if(review)return <MistakeReview read={readReview} filtered={!!(filters.subject||filters.scope||filters.more?.from||filters.more?.to||dimensions.some(d=>filters.more?.[d]?.length))}
    close={()=>{setReview(false);requestAnimationFrame(()=>heading.current?.focus());}}/>;
  return <section className="card grade-panel mistake-book" aria-label="错题本">
    <div className="mistake-heading"><h2 ref={heading} tabIndex={-1}>我的错题本{data ? ` · ${data.total}题` : ""}</h2>
      <button type="button" className="text-button" onClick={()=>setReview(true)}><BookOpen size={17}/>专项复习本</button>
    </div>
    <div className="mistake-toolbar" role="group" aria-label="错题筛选与排序">
      <MistakeFilterMenu<PracticeSubject | ""> name="科目" caption={filters.subject || "科目"} value={filters.subject} active={!!filters.subject}
        choices={[{value:"",label:"全部科目"}, ...PracticeSubjectSchema.options.map(value=>({value,label:value}))]}
        onChange={subject=>changeFilters({...filters, subject})} />
      <MistakeFilterMenu<LearningScope | ""> name="归属" caption={filters.scope ? scopeLabels[filters.scope] : "归属"} value={filters.scope} active={!!filters.scope}
        choices={[{value:"",label:"全部归属"}, ...LearningScopeSchema.options.map(value=>({value,label:scopeLabels[value]}))]}
        onChange={scope=>changeFilters({...filters, scope})} />
      <MistakeSortControls value={filters.sort} onChange={sort=>changeFilters({...filters,sort})}/>
    </div>
    {data?.options&&data.analysis&&<MistakeInsights options={data.options} analysis={data.analysis} filters={filters.more??{}} change={more=>changeFilters({...filters,more})} indexing={data.indexing}/>}
    {error && <div className="form-error" role="alert">{error} <button type="button" className="text-button" onClick={() => {
      resetResults();
      setRevision(value => value + 1);
    }}>重试</button></div>}
    {!data && !error && <p role="status">正在打开错题本…</p>}
    {data?.total === 0 && <p>这个分类暂时没有已核验的错题。</p>}
    {data?.items.map(item => {
      const scope = scopeLabels[item.scope || "unknown"];
      const source = mistakeSourceLabel(item, true);
      const summary = mistakeQuestionSummary(item.question);
      return <section className="mistake-entry" key={item.id}>
        <button type="button" className="mistake-toggle" aria-haspopup="dialog"
          onClick={event => {opener.current=event.currentTarget; setOpenId(item.id);}}>
          <span className="mistake-summary">
            <strong>{summary.title}{isHelpQuestion(item.question) && " · 需要讲解"}</strong>
            {summary.preview && <span className="mistake-stem-preview">{summary.preview}</span>}
            <small><SubjectBadge subject={item.subject} /> {item.lastDate || "日期待补充"}{sortField === "occurrences" && ` · 收录${item.occurrences}次`}{item.tags?.form[0]&&item.tags.form[0]!=="待分类"?" · "+item.tags.form[0]:""}</small>
          </span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
        <div className="mistake-scope">
          {canManage ? <button type="button" className="mistake-scope-edit" aria-label={`${scope}，更改本题归属`}
            title="更改本题归属" aria-haspopup="dialog" onClick={() => setEditing(item)}>
            <span className="mistake-scope-chip">{scope}<PencilLine size={14} aria-hidden="true" /></span>
          </button> : <strong className="mistake-scope-chip">{scope}</strong>}
          <span className="mistake-origin" title={source}>{source}</span>
        </div>
      </section>;
    })}
    {selected && data && <GradeDetail label="错题详情" itemKey={selected.id} position={index} count={data.items.length}
      move={n=>setOpenId(data.items[n].id)} close={()=>{
        setOpenId(null);
        requestAnimationFrame(() => (opener.current?.isConnected ? opener.current : heading.current)?.focus({preventScroll:true}));
      }}>
      <p className="grade-detail-source"><SubjectBadge subject={selected.subject} /> {selected.date || "日期待补充"} · {mistakeSourceLabel(selected)}</p>
        <QuestionCard detailMode question={selected.question} date={selected.date} subject={selected.subject} pageId={selected.pageId} imageUrl={selected.imageUrl} displayLabel={mistakeQuestionSummary(selected.question).title} />
        <QuestionTags item={selected} canManage={canManage} saved={()=>setRevision(n=>n+1)}/>
        {selected.retest && <p className="mistake-retest">复测{selected.retest.rounds}轮 · 已判定{selected.retest.attempts}题 · 通过率{selected.retest.passRate === null ? "暂无" : `${selected.retest.passRate}%`}{selected.retest.uncertain ? ` · ${selected.retest.uncertain}题待确认` : ""}{selected.retest.blank ? ` · ${selected.retest.blank}题未作答` : ""}{selected.retest.lastDate ? ` · 最近${selected.retest.lastDate}` : ""}。通过率只统计已确认的对错。</p>}
    </GradeDetail>}
    {pageCount > 1 && <nav className="mistake-pagination" aria-label="错题本分页">
      <button type="button" className="button secondary compact" disabled={page === 0} onClick={() => changePage(page - 1)}>
        <ChevronLeft size={16} aria-hidden="true" />上一页
      </button>
      <span role="status">第{page + 1}／{pageCount}页</span>
      <button type="button" className="button secondary compact" disabled={page + 1 >= pageCount} onClick={() => changePage(page + 1)}>
        下一页<ChevronRight size={16} aria-hidden="true" />
      </button>
    </nav>}
    {canManage && editing && <MistakeScopeEditor item={editing} close={() => setEditing(null)} saved={() => {
      resetResults();
      setEditing(null);
      setRevision(value => value + 1);
    }} />}
  </section>;
}
