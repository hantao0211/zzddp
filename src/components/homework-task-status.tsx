"use client";
import { EssayExport } from "./essay-export";
import { useRef, useState } from "react";
import { CircleHelp, ClipboardList, Download, Image, ImagePlus, Maximize2, Sparkles } from "lucide-react";
import { taskGradingStatus } from "@/domain/grading";
import type { HomeworkSnapshot } from "@/domain/homework";
import type { HomeworkSummaryRow } from "@/domain/homework-summary";
import { homeworkTaskDetail, type TaskEvidencePhoto } from "@/domain/homework-task-detail";
import { TaskGradingReview } from "./task-grading-review";
import { HomeworkPageRemove } from "./homework-page-remove";
import { HomeworkPhoto } from "./homework-photo";
import { PhotoPreviewButton } from "./photo-preview";
import { pagePhotoUrl } from "@/services/homework-photo";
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
    <figcaption><strong>照片{i + 1} · 原件第{photo.number}页</strong>{photo.excerpts.map((text, n) => <p key={n}>{text}</p>)}{photo.issues.map((text, n) => <p className="task-photo-issue" key={n}>{text}</p>)}{!!photo.notes?.length&&<details className="task-photo-notes"><summary>识别备注（供参考）</summary>{photo.notes.map((text,n)=><p key={n}>{text}</p>)}</details>}<div className="task-photo-downloads"><a className="text-button" href={pagePhotoUrl(photo.pageId,"screen",true)}><Download size={15} aria-hidden="true" />下载图片</a>{!photo.partial && <a className="text-button" aria-label="下载原件" href={`/assistant-api/learning/files/${encodeURIComponent(photo.fileId)}`}>原件</a>}</div>{removal && <HomeworkPageRemove {...removal} pageId={photo.pageId} label={`照片${i+1}`}/>}</figcaption>
  </figure>)}</div>{photos.length > 4 && <button className="text-button task-evidence-more" onClick={() => setExpanded(!expanded)}>{expanded ? "收起更多照片" : `展开其余${photos.length - 4}张照片`}</button>}</>;
}
export function HomeworkTaskStatus({ snapshot, row, allUploads, openFailedPages, onUpload, saved, canManage = false }: { snapshot: HomeworkSnapshot; row: HomeworkSummaryRow; canManage?: boolean; allUploads: () => void; openFailedPages: () => void; onUpload?: () => void; saved?: () => Promise<void> }) {
  const photosSection = useRef<HTMLElement>(null);
  const completionSection = useRef<HTMLElement>(null);
  function jumpTo(section: HTMLElement | null) {
    section?.focus({preventScroll:true});
    section?.scrollIntoView({block:"start"});
  }
  const task = snapshot.report?.tasks.find(t => t.id === row.id);
  const detail = task ? homeworkTaskDetail(snapshot, task) : null;
  const counts = snapshot.grading?.tasks[row.id];
  const grade = taskGradingStatus(counts);
  const photoBadge = <StatusIndicator kind={row.selfTask && !row.photoCount ? "neutral" : row.photo.tone === "good" || row.photo.text === "已关联" ? "received" : "uncertain"}>照片 · {row.photo.text}</StatusIndicator>;
  return <div className="task-status-body"><h3>{row.subject} · {row.displayTitle||row.title}</h3>{row.displayTitle&&<p className="hw-secondary">备忘录原记：{row.title}</p>}
    <div className="task-status-badges">{grade && <StatusIndicator kind={grade.kind}>批改 · {grade.label}</StatusIndicator>}{detail ? <button className="text-button task-detail-jump" type="button" aria-label={"查看对应照片，"+row.photo.text} onClick={()=>jumpTo(photosSection.current)}>{photoBadge}</button> : photoBadge}<button className="text-button task-detail-jump" type="button" aria-label={"查看完成情况，"+row.activity.text} onClick={()=>jumpTo(completionSection.current)}><StatusIndicator kind={row.activity.tone === "good" ? "done" : ["未做", "未做完"].includes(row.activity.text) ? "blank" : "uncertain"}>完成情况 · {row.activity.text}</StatusIndicator></button></div>
    {task && <EssayExport key={snapshot.date+":"+task.id} date={snapshot.date} task={task} canManage={canManage}/> }
    {counts && <TaskGradingReview key={snapshot.date+":"+row.id} date={snapshot.date} taskId={row.id} photos={detail?.homework.photos ?? []} openFailedPages={openFailedPages} counts={counts} canManage={canManage} />}
    <section ref={completionSection} tabIndex={-1} aria-label="完成情况" className="study-status-explanation task-status-completion"><h4>完成情况 · {row.activity.text}</h4><details><summary>查看完成依据</summary><p>{row.activityDetail}</p></details>{task?.reviewActivity?.status === "marked" && <details className="task-status-requirement"><summary>查看学习痕迹依据</summary><p>{task.reviewActivity.reason}</p></details>}{snapshot.completionFeedback?.[row.id]?.latest?.status !== "confirmed" && !!detail?.parts.length && <ul>{detail.parts.map((part, i) => <li key={i}><strong>{part.label}</strong> · {part.status === "blank" ? "未作答" : "AI未看清"}{detail.homework.photos.some(p => p.pageId === part.evidence.fileId) && <PhotoPreviewButton src={pagePhotoUrl(part.evidence.fileId, "full")} alt={`${part.label}所在的作业照片`}>查看这一题照片</PhotoPreviewButton>}</li>)}</ul>}
    {row.selfTask && row.completionToken && saved && <TaskCompleteButton row={row} date={snapshot.date} saved={saved} />}
    {saved && snapshot.completionFeedback?.[row.id] && <CompletionFeedbackForm key={snapshot.completionFeedback[row.id].token} date={snapshot.date} taskId={row.id} feedback={snapshot.completionFeedback[row.id]} finding={task?.feedbackFinding} checks={task?.referencedChecks} canManage={canManage} pending={snapshot.pending} saved={saved} />}
    </section>
    <section className="study-status-explanation"><p>{row.photoDetail}</p>
      {!!detail?.concerns.length && <div className="task-status-concerns"><h4><CircleHelp size={19} aria-hidden="true" />AI记录的具体疑点</h4><ul>{detail.concerns.map((text, i) => <li key={i}>{text}</li>)}</ul><p>这是AI的判断依据，不等于确实缺页或作业没做。先看下面对应的照片，不必重复上传。</p></div>}
      {detail && !detail.concerns.length && row.photo.tone !== "good" && <p className="task-status-no-reason">这次记录没有说明具体缺哪一页，不能据此要求补拍。可查看已上传照片，或让小步说明。</p>}
    </section>
    {detail && <section ref={photosSection} tabIndex={-1} className="task-status-evidence" aria-label="这项作业对应的照片"><h4><Image size={19} aria-hidden="true" />{row.selfTask ? "补充照片" : "已对应照片"} · {detail.homework.photos.length}张</h4>{onUpload && <button type="button" className="study-task-upload" onClick={onUpload}><span>{detail.homework.photos.length || task?.evidence.length ? "补传照片" : row.selfTask ? "选传作业" : "上传作业"}</span><ImagePlus size={16} aria-hidden="true"/></button>}{detail.homework.photos.length ? <EvidencePhotos key={row.id} photos={detail.homework.photos} removal={saved ? {date:snapshot.date,saved} : undefined} /> : <p>{row.selfTask ? "这项不需要上传照片。" : "暂未对应到可查看的作业照片，不表示没有上传。"}</p>}{detail.homework.unavailable > 0 && <p role="status">有{detail.homework.unavailable}条照片依据暂时无法定位，系统没有把它当成缺交，请查看当天上传。</p>}</section>}
    {(task?.inferredScope||task?.inferredMeaning)&&<section className="task-inferred-scope" aria-label="推断的作业要求"><strong><Sparkles size={17} aria-hidden="true"/>根据作业推断</strong>{task?.inferredMeaning&&<p>{task.inferredMeaning.description}</p>}{task?.inferredScope&&<p>{task.inferredScope.description}</p>}<details><summary>推断依据</summary>{task?.inferredMeaning?.evidence.map((e,i)=><p key={i}>页面写有：{e.excerpt}</p>)}{task?.inferredScope&&<p>{task.inferredScope.note}</p>}</details></section>}
    {detail && <details className="task-status-requirement"><summary><ClipboardList size={17} aria-hidden="true" />系统理解的作业要求</summary><p>{detail.requirement}</p></details>}
    {!!detail?.memo.photos.length && <details className="task-status-memo"><summary><ClipboardList size={17} aria-hidden="true" />查看备忘录原文和照片</summary><EvidencePhotos key={row.id} photos={detail.memo.photos} /></details>}
    <button className="text-button task-status-all" onClick={allUploads}><Image size={17} aria-hidden="true" />查看当天全部上传</button>
  </div>;
}
