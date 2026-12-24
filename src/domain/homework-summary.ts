import { taskUploadReceipt } from "./task-upload-receipt";
import {usesCorrectionInspection} from "./submission-policy";
import {CORRECTION_COMPLETION_VERSION} from "./written-completion";
import { taskSubmission } from "./task-submission";
import { homeworkTaskDetail } from "./homework-task-detail";
import { reviewConclusion } from "./review-conclusion";
import type { HomeworkSnapshot } from "./homework";
import { isWrittenTask, needsWrittenCompletionUpdate } from "./written-completion";
import { needsReviewTraceUpdate, usesReviewTraces } from "./review-policy";

type State = { text: string; tone: "good" | "attention" | "muted"; busy?: boolean };
export type HomeworkSummaryRow = { id: string; title: string; subject: string; photo: State; activity: State; photoDetail: string; activityDetail: string; uploadLabel?: "上传作业" | "选传作业" | "补传照片"; photoCount?: number; recognition?: "failed" | "processing" | "organizing" | "organization_failed" | "unmatched"; failedUploadIds?: string[]; selfTask?: boolean; receiptTask?:boolean; schoolCompletionToken?:string; schoolCompleted?:boolean; completionToken?: string; selfConfirmed?: boolean; updating?: boolean; memoEdited?: boolean; correctionOnly?:boolean; completionOutdated?:boolean; awaitingPhoto?:"upload"|"match"; inferred?:boolean; displayTitle?:string };
// 旧结果仍可见时，进度另行提示。当前状态本身就是处理进度时，只显示一次。
export function homeworkActivityKind(activity: State) {
  if (activity.busy) return "busy";
  if (activity.tone === "good") return "done";
  return ["未做", "未做完", "需要讲解"].includes(activity.text) ? "blank" : "uncertain";
}

export function homeworkSummary(snapshot: HomeworkSnapshot | null) {
  if (!snapshot || (!snapshot.uploads.length && !snapshot.report?.tasks.length)) return null;
  const receipt = (kind: "memo" | "homework") => {
    const uploads = snapshot.uploads.filter(u => u.kind === kind);
    const count = uploads.flatMap(u => u.files).filter(f => f.stored).length;
    return count ? `已上传${count}份` : uploads.length ? "上传未完成" : "未上传";
  };
  // Only general uploads can still be matched to another task. A stale
  // destination stays reserved until the family resolves it.
  const hasUnassignedUpload = snapshot.uploads.some(u => u.kind === "homework" && u.date === snapshot.date
    && !u.target && !u.resolvedTaskId && u.status !== "uploading" && u.files.some(f => f.stored));
  const rows: HomeworkSummaryRow[] = (snapshot.report?.tasks || []).map(original => {
    const task = reviewConclusion(original, snapshot.reviewPolicy);
    if(task.schoolCompletion)return {id:task.id,title:task.title,subject:task.subject,schoolCompleted:true,schoolCompletionToken:task.schoolCompletionToken,photo:{text:"无需照片",tone:"good"},activity:{text:"校内已完成 · 已上交",tone:"good"},photoDetail:"家长确认已在学校完成并上交，无需补传照片。",activityDetail:"家长已确认校内完成并上交，计入当天完成进度。此标记不代表答案全部正确，可撤销。"};
    const correctionOnly=usesCorrectionInspection(task);
    const completionOutdated=correctionOnly&&!!task.writtenCompletion&&task.writtenCompletion.version!==CORRECTION_COMPLETION_VERSION&&task.writtenCompletion.status!=="done";
    if (snapshot.memoEdits?.includes(task.id) && taskSubmission(task) !== "self") {
      const hasEvidence = task.evidence.length > 0;
      const photo: State = hasEvidence ? { text: "已关联", tone: "attention" } : { text: "待匹配", tone: "muted" };
      const activity: State = snapshot.pending ? { text: "重新检查中", tone: "muted", busy: true } : { text: "待重试", tone: "attention" };
      return { id: task.id, title: task.title, subject: task.subject, photo, activity, memoEdited: true, updating: snapshot.pending,
        photoDetail: hasEvidence ? "之前关联的照片可继续查看，小步会按新要求核对。" : "已保存新要求，小步会重新核对对应照片。",
        activityDetail: snapshot.pending ? "正在按新要求重新检查。" : "新要求已保存，重新检查未完成。可以用已上传的照片重试。" };
    }
    if (taskSubmission(task) === "self") {
      const confirmed=task.selfCompletion;const marked=task.reviewActivity?.status === "marked";
      const photoCount=homeworkTaskDetail(snapshot,task).homework.photos.length;
      return {id:task.id,title:task.title,subject:task.subject,selfTask:true,updating:false,completionToken:task.completionToken,selfConfirmed:!!confirmed,photoCount,uploadLabel:photoCount ? undefined : "选传作业",photo:{text:photoCount?`已收到${photoCount}张`:"照片可选",tone:"good"},activity:{text:confirmed?"已完成（手动）":marked?"已做":"待完成",tone:confirmed||marked?"good":"attention"},photoDetail:photoCount?`已收到这项作业的${photoCount}张补充照片。这项不强制交照片，无需额外补拍。`:"这项通常没有书面成果，不要求交照片。已上传的照片仅作补充参考。",activityDetail:confirmed?`${confirmed.confirmedBy}已确认完成。这是手动完成标记，可在这里撤销确认。`:marked?"已看到学习痕迹，按家庭约定记为已做；也可以自己确认完成。":"做好后点“我完成了”即可，不用为了证明完成而拍照或补写笔记。"};
    }
    const received = taskUploadReceipt(snapshot,task);
    const hasPhotos = hasUnassignedUpload || received.fileCount > 0;
    const completionConfirmed = !!task.selfCompletion || task.writtenCompletion?.status === "done" || snapshot.completionFeedback?.[task.id]?.latest?.status === "confirmed";
    if (received.fileCount && !completionConfirmed && (received.unrecognized || received.awaitingOrganization || !task.evidence.length)) {
      const processing = received.processing;
      const organizing = !received.unrecognized && received.awaitingOrganization && snapshot.pending;
      const stage: NonNullable<HomeworkSummaryRow["recognition"]> = processing ? "processing"
        : received.unrecognized ? "failed" : organizing ? "organizing"
        : received.awaitingOrganization ? "organization_failed" : "unmatched";
      const count = received.pages.length;
      const description = count ? `已收到${count}张照片` : `已收到${received.fileCount}份原件`;
      const labels = {processing:"识别中",failed:"识别未完成",organizing:"整理检查中",organization_failed:"整理未完成",unmatched:"对应待确认"};
      const explanations = {
        processing:`${description}，正在识别。完成后会继续检查作业。`,
        failed:`${description}，后台识别未成功。原件保留，可直接重试；这不表示孩子没做。`,
        organizing:`${description}，识别已完成，正在整理并检查这项作业。`,
        organization_failed:`${description}，识别已完成，但后续整理检查尚未完成。可继续整理已有照片，无需重新上传。`,
        unmatched:`${description}，尚未确认这些照片与作业要求的对应关系。请先查看已上传照片并核对内容，无需重复上传。`,
      };
      return {id:task.id,title:task.title,subject:task.subject,photoCount:count,
        recognition:stage,uploadLabel:"补传照片",failedUploadIds:received.failed.map(u=>u.id),updating:processing||organizing,
        photo:{text:description,tone:"good"},activity:{text:labels[stage],busy:processing||organizing,tone:processing||organizing?"muted":"attention"},
        photoDetail:`${description}，已交到这项作业。漏页只需补传新照片。`,activityDetail:explanations[stage],
        receiptTask:taskSubmission(task)==="receipt",completionToken:task.completionToken};
    }
    if(taskSubmission(task)==="receipt") {
      const photoCount=homeworkTaskDetail(snapshot,task).homework.photos.length,confirmed=task.selfCompletion;
      const check=task.writtenCompletion?.version==="receipt-v1"?task.writtenCompletion:null;
      const done=!!confirmed||check?.status==="done";
      const updating=!!snapshot.pending&&!snapshot.processing?.memo&&(!!snapshot.processing?.taskIds?.includes(task.id)||!!snapshot.processing?.subjects.includes(task.subject));
      return {id:task.id,title:task.title,subject:task.subject,receiptTask:true,completionToken:task.completionToken,selfConfirmed:!!confirmed,photoCount,updating,
        photo:{text:photoCount?`已收到${photoCount}张`:confirmed?"照片可选":"待传签字照片",tone:photoCount||confirmed?"good":"attention"},
        activity:{busy:updating && !done,text:confirmed?"已完成（手动）":done?"已签字完成":updating?"签字检查中":check?.status==="incomplete"?"待签字":check?.status==="unclear"?"签字待核对":photoCount?"待检查签字":"待完成",tone:done?"good":"attention"},
        photoDetail:photoCount?"已收到本项回执照片，只检查签字，不批改通知正文。":"签字后上传对应通知回执照片，也可由家长手动完成，无需强制交照片。",
        activityDetail:confirmed?"家长已手动确认这项通知回执完成，可撤销此手动标记。":check?.reason||"这是一项通知回执。签字拍照即可完成，也可由家长直接手动完成；无需抄写通知或补写笔记。",
        uploadLabel:done ? undefined : photoCount ? "补传照片" : updating ? undefined : "上传作业"};
    }
    const photo: State = { text: { complete: "已收到", partial: "对应待确认", none: hasPhotos ? "未匹配" : "未上传", uncertain: task.evidence.length ? "已关联" : hasPhotos ? "待匹配" : "未上传" }[task.coverage], tone: task.coverage === "complete" ? "good" : "attention" };
    let activity: State = { text: "尚未判断", tone: "muted" };
    if (needsReviewTraceUpdate(task, snapshot.reviewPolicy)) activity = { text: "需重新整理", tone: "attention" };
    else if (task.reviewActivity?.status === "marked") activity = { text: "已做", tone: "good" };
    else if (task.reviewActivity?.status === "blank") activity = { text: "未做", tone: "attention" };
    else if (task.reviewActivity?.status === "unclear") activity = { text: "AI未判清", tone: "attention" };
    if (task.writtenCompletion) {
      const value = task.writtenCompletion;
      activity = { text: value.status === "done" ? "已做完" : value.status === "incomplete" ? value.parts.every(p => p.status === "blank") ? "未做" : "未做完" : value.status === "missing" ? "缺照片" : "AI未判清", tone: value.status === "done" ? "good" : "attention" };
      if(value.parts.some(p=>p.status==="needs_help"))activity={text:"需要讲解",tone:"attention"};
      if(correctionOnly)activity={text:completionOutdated?"订正待复核":value.status==="done"?"订正已完成":value.status==="incomplete"?"订正待完成":value.status==="missing"?"缺订正照片":"订正待核对",tone:value.status==="done"?"good":"attention"};
    } else if (needsWrittenCompletionUpdate(task, snapshot.writtenCompletionEnabled)) activity = { text: "需检查", tone: "attention" };
    const photoDetail = task.selectedSubmission ? task.selectedSubmission.note : task.inferredScope ? "已根据对应作业推断本次检查范围，照片已收到。未说明的额外词语或续页不算缺交；答案对错另看批改。" : task.coverage === "complete" ? "已收到与这项作业对应的照片。照片收到与作业做完、答案正确是不同的判断。" : task.coverage === "partial" || task.evidence.length > 0 ? "已关联这项作业的照片，但AI尚未确认是否覆盖全部要求。具体疑点和对应照片见下方；这不等于需要重新上传。" : hasPhotos ? "当天已经有作业照片，但AI还没把照片与这一项对应起来。可能是内容不一致、页码不清，或备忘录识别有误；不代表孩子没做，也不必重复上传所有照片。" : "还没有收到这项作业的照片。做好后点“上传作业”即可。";
    let activityDetail = task.writtenCompletion?.reason || task.reviewActivity?.reason || (isWrittenTask(task) ? "还没有生成这项作业的作答检查结果。对应照片整理完成后，系统会自动检查，不需要家长逐题核对。" : "这一项还没有自动完成检查结果，不表示没做。没有额外书面要求时，不需要为了证明完成而补写笔记。");
    if (correctionOnly && task.coverage === "uncertain" && task.writtenCompletion?.status === "unclear"
        && task.writtenCompletion.scopeComplete && task.writtenCompletion.parts.length
        && task.writtenCompletion.parts.every(part => part.status === "answered")) {
      activityDetail = "已检查的部分都有作答，还需核对是否覆盖全部订正要求。" + (task.missing.length ? "具体位置见下方提示。" : "");
    }
    if(completionOutdated)activityDetail="这是一项订正任务，旧检查尚未区分原答与订正。下面条目需要重看，不能据此认定原题没做或要求补做整卷。";
    if (snapshot.reviewPolicy && usesReviewTraces(task) && task.reviewActivity?.status === "marked" && !task.writtenCompletion) activityDetail = "已看到对应页面的圈画、注音或批注等学习痕迹，按家庭约定记为已做；不需要补充复习方式、笔记或未布置题目的答案。";
    if ((isWrittenTask(task) || task.reviewActivity) && (task.coverage === "none" || task.coverage === "uncertain") && !task.evidence.length) {
      activity = { text: hasPhotos ? "照片待匹配" : "未上传", tone: "muted" };
      activityDetail = hasPhotos ? "当天有已上传照片，但尚未对应到这项作业。可查看已上传照片，或上传本项照片。" : "这项作业尚未上传照片，完成后直接上传即可。";
    }
    if (snapshot.completionFeedback?.[task.id]?.latest?.status === "confirmed") {
      activity = {text:correctionOnly?"订正已完成（家长确认）":"已做完（家长确认）",tone:"good"};
      activityDetail = correctionOnly?"家长已核对本次要求的订正并确认完成。":"家长已核对这项作业并确认写完。";
    }
    const updating=!!snapshot.pending&&!snapshot.processing?.memo&&(!!snapshot.processing?.taskIds?.includes(task.id)||!!snapshot.processing?.subjects.includes(task.subject));
    const awaitingPhoto = activity.tone!=="good" && !task.evidence.length && (task.coverage==="none"||task.coverage==="uncertain") ? hasPhotos ? "match" as const : "upload" as const : undefined;
    if(awaitingPhoto&&!updating){activity={text:awaitingPhoto==="upload"?"未上传":"照片待匹配",tone:"muted"};activityDetail=awaitingPhoto==="upload"?"这项作业尚未上传照片，完成后直接上传即可。":"当天有已上传照片，但尚未对应到这项作业。可查看已上传照片，或上传本项照片。";}
    // 后台整理不影响定向补交。没有对应照片时，先等匹配结束再提示首次上传。
    const uploadLabel = photo.tone === "good" && activity.tone === "good" ? undefined
      : task.evidence.length || received.fileCount ? "补传照片" : updating ? undefined : "上传作业";
    return { id: task.id, title: task.title, correctionOnly, completionOutdated, awaitingPhoto, uploadLabel, displayTitle:task.inferredMeaning?.displayTitle, subject: task.subject, inferred:!!task.inferredScope||!!task.inferredMeaning, photo, activity, photoDetail:photoDetail+(task.missing.some(text=>text.startsWith("这张照片交给"))?" "+task.missing.filter(text=>text.startsWith("这张照片交给")).join(" "):"")+(updating?" 新照片还在整理，当前显示上次结果。":""), activityDetail:activityDetail+(updating?" 新照片还在整理，当前显示上次结果。":""), updating };
  });
  for(const row of rows)row.schoolCompletionToken=snapshot.report?.tasks.find(t=>t.id===row.id)?.schoolCompletionToken;
  for (const [index, task] of (snapshot.report?.unclassified || []).entries()) rows.push({ id: `unclassified-${index}`, title: task.title, subject: "待识别", photo: { text: "未对应好", tone: "attention" }, activity: { text: "先确认科目", tone: "muted" }, photoDetail: "这项备忘录的科目还没识别清楚，因此还没对应照片。可以直接修改科目和作业要求。", activityDetail: "先把这项作业的科目和要求说清楚，系统才能对应照片并检查。" });
  const check=snapshot.memoCheck;
  const empty=check?.conflict ? `备忘录写的是 ${check.conflict}，当前选择的是 ${snapshot.date}。` :
    check?.removed&&check.removed===check.total ? `已移除全部 ${check.removed} 项作业，可在「修改清单」中恢复。` :
    snapshot.pending ? "AI正在整理，完成后会显示每项作业。" : !snapshot.uploads.some(u => u.kind === "memo") ? "补一张备忘录，就能列出各项作业。" : "AI还没整理出清单，已上传的照片会保留。";
  return { memo: receipt("memo"), homework: receipt("homework"), rows, empty };
}

/** The badge summarizes completed activities across the full list, including collapsed rows. */
export function homeworkProgress(snapshot: HomeworkSnapshot | null, summary: ReturnType<typeof homeworkSummary>, noHomework: boolean) {
  if (!snapshot) return null;
  if (!summary && noHomework) return { kind: "neutral", text: "无作业日" } as const;
  if (snapshot.pending) return { kind: "pending", text: "正在整理" } as const;
  if (snapshot.memoCheck?.conflict) return {kind:"in-progress",text:"日期待确认"} as const;
  if (snapshot.memoCheck?.removed && snapshot.memoCheck.removed===snapshot.memoCheck.total) return {kind:"neutral",text:"清单已清空"} as const;
  if (snapshot.status === "failed") return { kind: "in-progress", text: "整理待重试" } as const;
  const hasHomework = snapshot.uploads.some(u => u.kind === "homework" && u.files.some(f => f.stored));
  const rows = summary?.rows ?? [];
  if (rows.length) {
    const done = rows.filter(row => row.activity.tone === "good").length;
    const total = `共${rows.length}项`;
    if (done === rows.length) return { kind: "done", text: `（${total}，全部完成）` } as const;
    const started = done > 0 || hasHomework;
    return { kind: started ? "in-progress" : "not-started", text: `（${total}，${done}项已完成）` } as const;
  }
  const memos = snapshot.uploads.filter(u => u.kind === "memo");
  if (!memos.length) return { kind: hasHomework ? "in-progress" : "not-started", text: "备忘录未上传" } as const;
  if (!memos.some(u => u.files.some(f => f.stored))) return { kind: "in-progress", text: "备忘录待传完" } as const;
  return { kind: "in-progress", text: "清单待确认" } as const;
}
