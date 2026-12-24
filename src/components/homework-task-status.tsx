"use client";
import { SubjectBadge } from "@/components/subject-badge";
import { homeworkPost } from "@/services/homework-gateway";
import { EssayExport } from "./essay-export";
import { useRef, useState } from "react";
import { CircleHelp, ClipboardList, Download, Image, ImagePlus, Maximize2, Sparkles } from "lucide-react";
import { taskGradingStatus } from "@/domain/grading";
import type { HomeworkSnapshot } from "@/domain/homework";
import { homeworkActivityKind, type HomeworkSummaryRow } from "@/domain/homework-summary";
import { homeworkTaskDetail, readableTaskText, type TaskEvidencePhoto } from "@/domain/homework-task-detail";
import { TaskGradingReview } from "./task-grading-review";
import { HomeworkPageRemove } from "./homework-page-remove";
import { HomeworkPhoto } from "./homework-photo";
import { PhotoPreviewButton } from "./photo-preview";
import { pagePhotoUrl } from "@/services/homework-photo";
import { SchoolCompleteButton } from "./school-complete-button";
import { TaskCompleteButton } from "./task-complete-button";
import { CompletionFeedbackForm } from "./completion-feedback-form";
import { StatusIndicator } from "./status-indicator";

function EvidencePhotos({ photos, removal }: { photos: TaskEvidencePhoto[]; removal?: {date:string;saved:()=>Promise<void>} }) {
  const [expanded, setExpanded] = useState(false);
  return <><div className="task-evidence-photos">{(expanded ? photos : photos.slice(0, 4)).map((photo, i) => <figure key={photo.pageId}>
    <PhotoPreviewButton className="photo-preview-thumbnail task-photo-preview" src={pagePhotoUrl(photo.pageId, "full")}
      label={`查看照片${i + 1}大图`} alt={`${photo.name} 第${photo.number}页`}>
      <HomeworkPhoto pageId={photo.pageId} size="thumb" alt={`照片${i + 1} · ${photo.name} 第${photo.number}页`} />
      <span><Maximize2 size={15} aria-hidden="true" />查看大图</span>
    </PhotoPreviewButton>
    <figcaption><strong>照片{i + 1} · 原件第{photo.number}页</strong>{photo.excerpts.map((text, n) => <p key={n}>{readableTaskText(text,photos)}</p>)}{photo.issues.map((text, n) => <p className="task-photo-issue" key={n}>{readableTaskText(text,photos)}</p>)}{!!photo.notes?.length&&<details className="task-photo-notes"><summary>识别备注（供参考）</summary>{photo.notes.map((text,n)=><p key={n}>{readableTaskText(text,photos)}</p>)}</details>}<div className="task-photo-downloads"><a className="text-button" href={pagePhotoUrl(photo.pageId,"screen",true)}><Download size={15} aria-hidden="true" />下载图片</a>{!photo.partial && <a className="text-button" aria-label="下载原件" href={`/assistant-api/learning/files/${encodeURIComponent(photo.fileId)}`}>原件</a>}</div>{removal && <HomeworkPageRemove {...removal} pageId={photo.pageId} label={`照片${i+1}`}/>}</figcaption>
  </figure>)}</div>{photos.length > 4 && <button className="text-button task-evidence-more" onClick={() => setExpanded(!expanded)}>{expanded ? "收起更多照片" : `展开其余${photos.length - 4}张照片`}</button>}</>;
}
export function HomeworkTaskStatus({ snapshot, row, allUploads, openFailedPages, onUpload, onRecheck, onEdit, saved, canManage = false }: { snapshot: HomeworkSnapshot; row: HomeworkSummaryRow; canManage?: boolean; allUploads: () => void; openFailedPages: () => void; onUpload?: () => void; onRecheck?: () => void | Promise<void>; onEdit?: () => void; saved?: () => Promise<void> }) {
  const [retrying, setRetrying] = useState(false), [retryError, setRetryError] = useState("");
  async function retryRecognition() {
    if (retrying || !saved) return;
    setRetrying(true); setRetryError("");
    try {
      for (const id of row.failedUploadIds ?? []) await homeworkPost(`/uploads/${encodeURIComponent(id)}/retry`);
    } catch (error) { setRetryError(error instanceof Error ? error.message : "暂未排队，请稍后重试。"); }
    finally { try { await saved(); } catch { setRetryError("状态刷新失败，请刷新查看。"); } setRetrying(false); }
  }
  const photosSection = useRef<HTMLElement>(null);
  const completionSection = useRef<HTMLElement>(null);
  function jumpTo(section: HTMLElement | null) {
    section?.focus({preventScroll:true});
    section?.scrollIntoView({block:"start"});
  }
  const task = snapshot.report?.tasks.find(t => t.id === row.id);
  const detail = task ? homeworkTaskDetail(snapshot, task) : null;
  const counts = snapshot.grading?.tasks[row.id];
  const grade = row.receiptTask || row.schoolCompleted ? null : taskGradingStatus(counts);
  const feedback = snapshot.completionFeedback?.[row.id];
  const remaining = detail?.parts.length===1 && detail.parts[0].status==="unclear" ? detail.parts[0] : null;
  const showAreas = !!detail?.unclearAreas.length && row.activity.tone!=="good" && !row.schoolCompleted && !row.receiptTask && !row.awaitingPhoto && !row.recognition;
  const onlyBlur = showAreas && !detail.concerns.length && !detail.parts.length && !row.correctionOnly && !row.completionOutdated
    && task?.writtenCompletion?.reason==="对应照片有关键内容看不清，暂时无法检查是否写完。";
  const completion = remaining && detail && !showAreas && !detail.concerns.length && task?.writtenCompletion?.status==="unclear"
    && task.coverage==="complete" && feedback && feedback.latest?.status!=="confirmed" && !snapshot.pending && saved
    ? {part:remaining,feedback,saved} : undefined;
  const simpleCompletion = row.selfTask || !!row.awaitingPhoto || !!row.recognition;
  const needsHelp = !snapshot.pending && !simpleCompletion && row.activity.tone!=="good" && detail?.parts.some(p=>p.status==="needs_help");
  const showBlanks = detail?.onlyBlanks && !snapshot.pending && !simpleCompletion && !row.receiptTask
    && !row.correctionOnly && !row.schoolCompleted && row.activity.tone !== "good";
  const feedbackForm = saved && snapshot.completionFeedback?.[row.id] && <CompletionFeedbackForm key={snapshot.completionFeedback[row.id].token} recheck={row.completionOutdated&&canManage?onRecheck:undefined} correctionOnly={row.correctionOnly} needsCompletion={row.activity.tone!=="good"} date={snapshot.date} taskId={row.id} feedback={snapshot.completionFeedback[row.id]} finding={task?.feedbackFinding} checks={task?.referencedChecks} canManage={canManage} pending={snapshot.pending} saved={saved} />;
  const photoBadge = <StatusIndicator kind={row.selfTask && !row.photoCount ? "neutral" : row.photo.tone === "good" || row.photo.text === "已关联" ? "received" : "uncertain"}>照片 · {row.photo.text}</StatusIndicator>;
  return <div className="task-status-body"><h3><SubjectBadge subject={row.subject} /> {row.displayTitle||row.title}</h3>{row.receiptTask&&<p className="hw-secondary">通知回执 · 签字照片或家长手动完成</p>}{row.displayTitle&&<p className="hw-secondary">备忘录原记：{row.title}</p>}
    <div className="task-status-badges">{grade && <StatusIndicator kind={grade.kind}>批改 · {grade.label}</StatusIndicator>}{detail ? <button className="text-button task-detail-jump" type="button" aria-label={"查看对应照片，"+row.photo.text} onClick={()=>jumpTo(photosSection.current)}>{photoBadge}</button> : photoBadge}<button className="text-button task-detail-jump" type="button" aria-label={"查看完成情况，"+row.activity.text} onClick={()=>jumpTo(completionSection.current)}><StatusIndicator kind={homeworkActivityKind(row.activity)}>完成情况 · {row.activity.text}</StatusIndicator></button></div>
    {task && !simpleCompletion && <EssayExport key={snapshot.date+":"+task.id} date={snapshot.date} task={task} canManage={canManage}/> }
    <section ref={completionSection} tabIndex={-1} aria-label="完成情况" className="study-status-explanation task-status-completion"><h4>{row.activity.tone==="good" ? "这项已完成" : row.selfTask ? "完成后直接确认" : row.recognition ? row.activity.text : row.updating ? "正在核对完成情况" : row.awaitingPhoto ? row.activity.text : needsHelp ? "需要讲解" : showBlanks ? `还需补 ${detail.parts.length} 处` : onlyBlur ? "还不能确认是否写完" : "这项还卡在哪里"}</h4>
    {showBlanks && <>
      <ul className="task-blank-list">{detail.parts.map((part, i) => <li key={i}>
        <strong>{readableTaskText(part.label, detail.homework.photos)}</strong>
        <PhotoPreviewButton src={pagePhotoUrl(part.evidence.fileId, "full")} alt={`${part.label}所在的作业照片`}>看原图</PhotoPreviewButton>
      </li>)}</ul>
      <p className="task-completion-next">补好后，拍下补写的地方上传就可以了。</p>
      <details><summary>查看核对说明</summary>
        <p>{readableTaskText(row.activityDetail, detail.homework.photos)}</p>
        {detail.concerns.length > 0 && <p>照片中有字迹不清的地方，已能看出作答的部分不用重写。</p>}
      </details>
    </>}
    {!showBlanks && !onlyBlur && <p>{readableTaskText(row.activityDetail,detail?.homework.photos??[])}</p>}
    {showAreas && detail.unclearAreas.map(({number,photo,locations})=><div className="task-status-concerns" key={number}>
      <h4><CircleHelp size={19} aria-hidden="true" />{snapshot.pending?"上次没看清的地方":"小步没看清这些地方"}</h4>
      <ul>{locations.map(label=><li key={label}>{label}</li>)}</ul>
      {photo&&<PhotoPreviewButton src={pagePhotoUrl(photo.pageId,"full")} alt={"作业照片"+number}>查看照片{number}大图</PhotoPreviewButton>}
    </div>)}
    {onlyBlur&&(!snapshot.pending||!feedback||!saved)&&<p className="task-completion-next">{snapshot.pending?"小步还在处理照片，等结果更新后再核对，不用重复上传。":"请对照原作业核对。写齐了，家长可直接确认写完。也可以只补拍看不清的地方。"}</p>}
    {row.recognition && <div className="study-status-actions">
      {onUpload && row.uploadLabel && <button type="button" className="study-task-upload" onClick={onUpload}><span>{row.uploadLabel}</span><ImagePlus size={16} aria-hidden="true" /></button>}
      {row.recognition==="failed" && !!row.failedUploadIds?.length && saved && <button type="button" className="button primary compact" disabled={retrying} onClick={()=>void retryRecognition()}>{retrying?"正在排队…":"重试识别"}</button>}{row.recognition==="organization_failed" && canManage && onRecheck && <button type="button" className="button primary compact" disabled={snapshot.pending} onClick={onRecheck}>继续整理已上传照片</button>}<button type="button" className="text-button" onClick={()=>jumpTo(photosSection.current)}>查看已上传照片</button></div>}
    {retryError && <p role="alert">{retryError}</p>}
    {row.selfTask && row.completionToken && saved && <TaskCompleteButton row={row} date={snapshot.date} saved={saved} />}
    {canManage&&saved&&row.schoolCompletionToken&&!row.receiptTask&&<SchoolCompleteButton key={snapshot.date+row.id} row={row} date={snapshot.date} saved={saved} disabled={snapshot.pending}/> }
    {!needsHelp && !showBlanks && !onlyBlur && !simpleCompletion && row.activity.tone!=="good" && !snapshot.pending && <p className="task-completion-next">{row.receiptTask ? "只需核对回执签字。签好后拍照上传，也可由家长手动完成，不用补写学科作答。" : row.correctionOnly ? row.completionOutdated ? "先按订正要求重新核对已有照片，不必照旧清单补做整卷。" : "只核对本次要求订正的题；已答对的原题不必重抄。看不清订正或取消含义时先核对原图。" : detail?.parts.some(p=>p.status==="blank") ? "先补完下面标出的空题，再补传对应照片；如果标错了，可让小步重看，或由家长核对后确认。" : detail?.concerns.length ? "先核对下面的范围疑点和已传照片。如果要求已全部完成，家长可直接确认写完，不用重复上传全部照片。" : "先查看对应照片。看不清的作答可补拍；已经写完的，可让小步重看，或由家长核对后确认。"}</p>}
    {task?.reviewActivity?.status === "marked" && <details className="task-status-requirement"><summary>查看学习痕迹依据</summary><p>{task.reviewActivity.reason}</p></details>}{!showBlanks && snapshot.completionFeedback?.[row.id]?.latest?.status !== "confirmed" && !simpleCompletion && !!detail?.parts.length && !row.schoolCompleted && !row.receiptTask && <ul>{detail.parts.map((part, i) => <li key={i}><strong>{readableTaskText(part.label,detail.homework.photos)}</strong> · {row.correctionOnly ? row.completionOutdated ? "订正记录待复核" : part.status==="blank" ? "未见本题订正" : "订正待核对" : part.status==="needs_help" ? "需要讲解" : part.status === "blank" ? "未作答" : "AI未看清"}{detail.homework.photos.some(p => p.pageId === part.evidence.fileId) && <PhotoPreviewButton src={pagePhotoUrl(part.evidence.fileId, "full")} alt={`${part.label}所在的作业照片`}>查看这一题照片</PhotoPreviewButton>}</li>)}</ul>}
      {!showBlanks && !simpleCompletion && !row.schoolCompleted && !row.receiptTask && row.activity.tone!=="good" && !!detail?.concerns.length && <div className="task-status-concerns"><h4><CircleHelp size={19} aria-hidden="true" />待核对的范围</h4><ul>{detail.concerns.map((text, i) => <li key={i}>{text}</li>)}</ul></div>}
    {needsHelp && feedback && onUpload && row.uploadLabel && <button type="button" className="study-task-upload" onClick={onUpload}><ImagePlus size={16} aria-hidden="true"/>上传补做照片</button>}
    {row.activity.tone!=="good" && !row.recognition && !row.selfTask && (!feedback||row.receiptTask||row.awaitingPhoto) && !row.completionOutdated && <div className="study-status-actions">{!detail?.homework.photos.length && onUpload && <button type="button" className="button primary compact" disabled={snapshot.pending} onClick={onUpload}>上传这项作业</button>}{canManage && onRecheck && !!detail?.homework.photos.length && <button type="button" className="button primary compact" disabled={snapshot.pending} onClick={onRecheck}>{row.receiptTask?"重新检查签字":"重新整理当天照片"}</button>}</div>}
    {row.activity.tone!=="good" && canManage && onEdit && <button type="button" className="text-button task-completion-edit" disabled={snapshot.pending} onClick={onEdit}>修改要求或移出家庭作业</button>}
    {row.receiptTask && canManage && row.completionToken && saved && (row.activity.tone!=="good"||row.selfConfirmed) && <TaskCompleteButton row={row} date={snapshot.date} saved={saved} disabled={snapshot.pending}/> }
    {!row.recognition && !row.selfTask && !row.schoolCompleted && !row.receiptTask && saved && snapshot.completionFeedback?.[row.id] && (needsHelp ? <details><summary>识别有误？重新核对</summary>{feedbackForm}</details> : feedbackForm)}
    {!showBlanks && !onlyBlur && !simpleCompletion && !row.schoolCompleted && !row.receiptTask && <p className="task-completion-separation">{row.correctionOnly?"完成看本次要求的订正是否齐全；答案正确性在下方单独批改。":"完成看是否写齐；答案对错、订正和批改进度在下面单独查看。"}</p>}
    </section>
    {!row.schoolCompleted && !row.receiptTask && counts && <details className="task-status-grading" open={needsHelp || undefined}><summary>查看答案批改{grade ? ` · ${grade.label}` : ""}</summary><TaskGradingReview key={snapshot.date+":"+row.id} date={snapshot.date} taskId={row.id} completion={completion} photos={detail?.homework.photos ?? []} openFailedPages={openFailedPages} counts={counts} canManage={canManage} /></details>}
    {!showBlanks && !simpleCompletion && !onlyBlur && <section className="study-status-explanation"><p>{row.photoDetail}</p>
      {detail && !showAreas && !row.schoolCompleted && !detail.concerns.length && row.photo.tone !== "good" && <p className="task-status-no-reason">这次记录没有说明具体缺哪一页，不能据此要求补拍。可查看已上传照片，或让小步说明。</p>}
    </section>}
    {detail && <section ref={photosSection} tabIndex={-1} className="task-status-evidence" aria-label="这项作业对应的照片"><h4><Image size={19} aria-hidden="true" />{row.recognition ? "已上传照片" : row.selfTask ? "补充照片" : "已对应照片"} · {detail.homework.photos.length}张</h4>{onUpload && !row.recognition && !row.schoolCompleted && <button type="button" className="study-task-upload" onClick={onUpload}><span>{detail.homework.photos.length || task?.evidence.length ? "补传照片" : row.selfTask ? "选传作业" : "上传作业"}</span><ImagePlus size={16} aria-hidden="true"/></button>}{detail.homework.photos.length ? <EvidencePhotos key={row.id} photos={detail.homework.photos} removal={saved ? {date:snapshot.date,saved} : undefined} /> : <p>{row.selfTask || row.schoolCompleted ? "这项不需要上传照片。" : row.awaitingPhoto==="upload" ? "尚未上传照片。" : "尚未匹配到本项照片，可查看当天全部上传。"}</p>}{detail.homework.unavailable > 0 && <p role="status">有{detail.homework.unavailable}条照片依据暂时无法定位，系统没有把它当成缺交，请查看当天上传。</p>}</section>}
    {(task?.inferredScope||task?.inferredMeaning)&&<section className="task-inferred-scope" aria-label="推断的作业要求"><strong><Sparkles size={17} aria-hidden="true"/>根据作业推断</strong>{task?.inferredMeaning&&<p>{task.inferredMeaning.description}</p>}{task?.inferredScope&&<p>{task.inferredScope.description}</p>}<details><summary>推断依据</summary>{task?.inferredMeaning?.evidence.map((e,i)=><p key={i}>页面写有：{e.excerpt}</p>)}{task?.inferredScope&&<p>{task.inferredScope.note}</p>}</details></section>}
    {detail && <details className="task-status-requirement"><summary><ClipboardList size={17} aria-hidden="true" />系统理解的作业要求</summary><p>{detail.requirement}</p></details>}
    {!!detail?.memo.photos.length && <details className="task-status-memo"><summary><ClipboardList size={17} aria-hidden="true" />查看备忘录原文和照片</summary><EvidencePhotos key={row.id} photos={detail.memo.photos} /></details>}
    <button className="text-button task-status-all" onClick={allUploads}><Image size={17} aria-hidden="true" />查看当天全部上传</button>
  </div>;
}
