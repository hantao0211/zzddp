import { isMemoTrackingPart } from "../../domain/memo-assignment";
import { existingWrittenInspection, type WrittenPageInput } from "./written-cache";
import { evaluateWrittenInspection, evaluateTaskInspection, needsWrittenCompletionUpdate, isWrittenTask } from "../../domain/written-completion";
import { isCorrectionSignTask } from "../../domain/submission-policy";
import type { HomeworkStore } from "./store";
import { ExtractedHomeworkSchema, type DailyReport } from "../../domain/homework";
import { selectedReportConclusion, type SelectedPage } from "../../domain/selected-submission";
import { readUploadTarget, resolveUploadTarget } from "./upload-target";

export function selectedSubmissionReport(store: HomeworkStore, report: DailyReport) {
  const pages: SelectedPage[] = [];
  // An item-specific upload adds to the evidence that was visible when the family selected it.
  const priorPages = new Map<string, SelectedPage["target"]>();
  const automaticPages: Omit<SelectedPage,"target">[] = [];
  const known = new Map<string, WrittenPageInput>();
  for (const upload of store.uploads(report.date).filter(u => u.kind === "homework" && u.result)) {
    const target = resolveUploadTarget(store, upload.id);
    const saved = readUploadTarget(store,upload.id);
    if (target && saved?.priorPageIds && saved.title === target.title && saved.subject === target.subject &&
        saved.requirement === target.requirement && saved.format === target.format) {
      for (const id of saved.priorPageIds) priorPages.set(id,target);
    }
    for (const observed of ExtractedHomeworkSchema.parse(JSON.parse(upload.result!)).pages) {
      const page = store.page(observed.fileId), file = page && store.file(page.file_id);
      if (page && file?.stored && file.upload_id === upload.id) {
        known.set(page.id,{fileId:page.id,page:page.number,printedPage:observed.printedPage});
        if (target) pages.push({ ...observed, page: page.number, target });
        else if (!saved) automaticPages.push({...observed,page:page.number});
      }
    }
  }
  for (const page of automaticPages) {
    const target = priorPages.get(page.fileId);
    if (!target || page.subject !== target.subject ||
        report.tasks.some(t => t.id !== target.taskId && t.evidence.some(e => e.fileId === page.fileId))) continue;
    pages.push({...page,target,previouslyMatched:true});
  }
  // Restore the scope flag omitted by old reports only from the exact saved
  // inspection. Do this before the printed-page fallback can recreate old doubts.
  if (store.writtenCompletionEnabled) report = {...report,tasks:report.tasks.map(task => {
    if (!task.reviewedFeedbackId || !task.writtenCompletion) return task;
    const feedback = store.feedback.latest(store.feedback.token(report.date,task));
    if (feedback?.id !== task.reviewedFeedbackId || feedback.confirmed) return {...task,writtenCompletion:{...task.writtenCompletion,scopeComplete:false}};
    if (task.writtenCompletion.scopeComplete !== undefined) return task;
    const ids = new Set(task.evidence.map(e=>e.fileId));
    const batch = [...known.values()].filter(page=>ids.has(page.fileId));
    const cached = batch.length === ids.size ? existingWrittenInspection(store,task,batch,report.date) : null;
    return cached && JSON.stringify(cached.parts) === JSON.stringify(task.writtenCompletion.parts)
      ? {...task,writtenCompletion:{...task.writtenCompletion,scopeComplete:cached.scopeComplete}} : task;
  })};
  const projected = selectedReportConclusion(report, pages, store.writtenCompletionEnabled);
  if (!store.writtenCompletionEnabled) return projected;
  return {...projected,tasks:projected.tasks.map(task => {
    if ((task.reviewedFeedbackId || task.referencedChecks?.length) && task.writtenCompletion) return task;
    const prior = task.writtenCompletion;
    const hasMemoParts = prior?.parts.some(p => isMemoTrackingPart(p.label, task.requirement));
    if (!hasMemoParts && (!task.selectedSubmission || !isWrittenTask(task) || isCorrectionSignTask(task) || task.writtenCompletion && task.writtenCompletion.status !== "unclear" && !needsWrittenCompletionUpdate(task,true))) return task;
    const ids = new Set(task.evidence.map(e => e.fileId));
    const batch = [...known.values()].filter(page => ids.has(page.fileId));
    const cached = batch.length === ids.size ? existingWrittenInspection(store,task,batch,report.date) : null;
    if (hasMemoParts && prior) {
      // Historical reports lack the scope flag. Recover it only from the same
      // inspection and never promote a partial, stale or unmatched set of pages.
      const scopeComplete = !!cached?.scopeComplete && JSON.stringify(cached.parts) === JSON.stringify(prior.parts)
        && batch.every(page => prior.parts.some(p => p.evidence.fileId === page.fileId));
      return { ...task, writtenCompletion: evaluateWrittenInspection({ ...prior, scopeComplete }, task.coverage, task.requirement) };
    }
    return cached ? {...task,writtenCompletion:evaluateTaskInspection(cached, task)} : task;
  })};
}
