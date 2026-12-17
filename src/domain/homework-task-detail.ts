import { taskUploadReceipt } from "./task-upload-receipt";
import { assignmentRequirement } from "./memo-assignment";
import { taskSubmission } from "./task-submission";
import { reviewConclusion } from "./review-conclusion";
import type { DailyReport, HomeworkSnapshot } from "./homework";
import type { z } from "zod";
import type { EvidenceSchema } from "./ai-contracts";

type Evidence = z.infer<typeof EvidenceSchema>;
export type TaskEvidencePhoto = { pageId: string; fileId: string; partial?: boolean; name: string; number: number; excerpts: string[]; issues: string[]; notes?: string[] };
/** Resolve only real pages from this date and the right kind of upload; never guess a photo by subject. */
export function homeworkTaskDetail(snapshot: HomeworkSnapshot, original: DailyReport["tasks"][number]) {
  const task = reviewConclusion(original, snapshot.reviewPolicy);
  function resolve(evidence: Evidence[], kind: "homework" | "memo") {
    const resolved = new Map<string, TaskEvidencePhoto>();
    const unavailable = new Set<string>();
    for (const ev of evidence) {
      const owner = snapshot.uploads.filter(u => u.date === snapshot.date && u.kind === kind && (kind !== "memo" || u.id === snapshot.report?.memoId)).flatMap(u => u.files.filter(f => f.stored).flatMap(f => f.pages.map(p => ({ upload: u, file: f, page: p })))).find(p => p.page.id === ev.fileId);
      if (!owner) { unavailable.add(ev.fileId); continue; }
      const photo = resolved.get(ev.fileId) || { pageId: owner.page.id, fileId: owner.file.id, partial:owner.file.partial, name: owner.file.name, number: owner.page.number, excerpts: [], issues: kind === "homework" && task.selectedSubmission ? [] : owner.upload.issues.filter(i => i.pageId === ev.fileId).map(i => i.message), ...(kind === "homework" && task.selectedSubmission ? { notes: owner.upload.issues.filter(i => i.pageId === ev.fileId).map(i => i.message) } : {}) };
      if (!photo.excerpts.includes(ev.excerpt)) photo.excerpts.push(ev.excerpt);
      resolved.set(ev.fileId, photo);
    }
    return { photos: [...resolved.values()], unavailable: unavailable.size };
  }
  return { requirement: assignmentRequirement(task.requirement) || task.title, concerns: taskSubmission(task) === "self" ? [] : [...new Set(task.missing.filter(s => s.trim()))], homework: resolve([...task.evidence, ...taskUploadReceipt(snapshot,task).uploads.flatMap(u=>u.files.filter(f=>f.stored).flatMap(f=>f.pages.map(p=>({fileId:p.id,page:p.number,excerpt:"上传时已指定给这项作业。"}))))], "homework"), memo: resolve(task.memoEvidence, "memo"), parts: task.writtenCompletion?.parts.filter(p => p.status !== "answered") || [] };
}

/** Link one completion concern to a unique reviewed answer on its own page. */
export function reviewedCompletionQuestion(
  part: {label:string; evidence:{fileId:string}},
  batches: readonly Pick<import("./grading").GradingBatchView,"status"|"primaryPageId"|"result">[],
) {
  const normalize = (label:string) => label.normalize("NFKC").replace(/[\s“”「」]/gu,"");
  const issue = normalize(part.label);
  const matches = batches.filter(batch=>batch.status==="done" && batch.primaryPageId===part.evidence.fileId)
    .flatMap(batch=>batch.result?.questions ?? []).filter(q=>{
      if(!q.evidence.some(e=>e.fileId===part.evidence.fileId)) return false;
      if([q.label,...q.sourcePartLabels].some(label=>normalize(label)===issue)) return true;
      const locator = /^(?:第)?(\d+)(?:项|题|词)?[、.:：]?/u;
      const partNumber=issue.match(locator), questionNumber=normalize(q.label).match(locator);
      const word=normalize(q.expectedAnswer);
      return !!partNumber && partNumber[1]===questionNumber?.[1] && /^\p{Script=Han}{2,12}$/u.test(word)
        && normalize(q.label).slice(questionNumber[0].length).startsWith(word)
        && issue.slice(partNumber[0].length).startsWith(word);
    });
  return matches.length===1 && matches[0].familyReview && matches[0].verdict==="correct" ? matches[0] : null;
}
