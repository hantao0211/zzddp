import { taskUploadReceipt } from "./task-upload-receipt";
import { assignmentRequirement } from "./memo-assignment";
import { taskSubmission } from "./task-submission";
import { reviewConclusion } from "./review-conclusion";
import type { DailyReport, HomeworkSnapshot } from "./homework";
import type { z } from "zod";
import type { EvidenceSchema } from "./ai-contracts";

type Evidence = z.infer<typeof EvidenceSchema>;
export type TaskEvidencePhoto = { pageId: string; fileId: string; partial?: boolean; name: string; number: number; excerpts: string[]; issues: string[]; notes?: string[] };
// Model explanations sometimes quote storage IDs. Only link a reference that was
// independently resolved to a stored page of this task, in the same order as the gallery.
const reference = /[a-f\d]{8}[-–—][a-f\d]{4}[-–—][a-f\d]{4}[-–—][a-f\d]{4}[-–—][a-f\d]{12}(?:[-–—]p\d+)?/gi;
const genericBlur = "照片有关键内容看不清，暂时无法检查；不需要补拍封面。";
function photoIndex(id:string,photos:TaskEvidencePhoto[]){
  return photos.findIndex(p=>p.pageId.toLowerCase()===id.toLowerCase().replace(/[–—]/g,"-"));
}
export function readableTaskText(text:string, photos:TaskEvidencePhoto[]) {
  return text.replace(reference, id=>{
    const index=photoIndex(id,photos);
    return index<0 ? "作业照片" : "照片"+(index+1);
  }).trim();
}

function reviewConcerns(missing:string[], photos:TaskEvidencePhoto[]) {
  const other=new Set<string>();
  const areas=new Map<number,string[]>();
  for(const raw of missing){
    const source=raw.trim();
    const ref=source.match(reference)?.[0];
    const pageRef=ref&&source.startsWith(ref)?ref:"";
    const text=readableTaskText(source.slice(pageRef.length),photos);
    if(!text || text===genericBlur)continue;
    // Split only a list of numbered locations with a shared readability finding.
    // Keep other findings intact, especially missing pages or unanswered questions.
    const match=text.match(/^\s*(第\d+页)?[：:，\s]*(第\d+(?:项|题|空)[^。；;，,]*?)(?:看不清|不清楚|不清|模糊)(?:[，,]影响[^。；;，,]*辨读)?(?:[；;，,](?:不是|并非)缺页)?[。.]?$/u);
    if(!match || /未作答|没写|漏写|缺少|未写|空白/.test(text)){
      other.add(readableTaskText(source,photos));continue;
    }
    const index=pageRef?photoIndex(pageRef,photos)+1:0;
    const locations=match[2].split(/(?:、|以及|及|和)(?=第\d+(?:项|题|空))/u);
    const list=areas.get(index)||[];
    for(const location of locations){
      const label=(match[1]&&photos[index-1]?.number!==Number(match[1].slice(1,-1))?match[1]+" · ":"")+location.trim();
      if(!list.includes(label))list.push(label);
    }
    areas.set(index,list);
  }
  if(!areas.size && missing.some(v=>v.trim()===genericBlur))other.add("请对照原作业检查模糊的地方，不用补拍封面。");
  const unclearAreas=Array.from(areas,([number,locations])=>({number,photo:number?photos[number-1]:undefined,locations}));
  return {concerns:[...other],unclearAreas};
}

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
  const homework = resolve([...task.evidence, ...taskUploadReceipt(snapshot,task).uploads.flatMap(u=>u.files.filter(f=>f.stored).flatMap(f=>f.pages.map(p=>({fileId:p.id,page:p.number,excerpt:"上传时已指定给这项作业。"}))))], "homework");
  const review=reviewConcerns(taskSubmission(task)==="self"?[]:task.missing,homework.photos);
  const check = task.writtenCompletion;
  const parts = check?.parts.filter(p => p.status !== "answered" && p.status !== "needs_help") || [];
  // A generic OCR warning can coexist with a complete check of the writing.
  // Keep separate scope concerns and any unreviewed photo in the full view.
  const onlyBlanks = check?.version === "written-v2" && check.status === "incomplete" && check.scopeComplete === true
    && parts.length > 0 && parts.every(p => p.status === "blank")
    && (task.coverage === "complete" || (task.coverage === "uncertain" && task.missing.length > 0))
    && task.missing.every(text => text.trim() === genericBlur)
    && !homework.unavailable && homework.photos.length > 0
    && homework.photos.every(photo => check.parts.some(p => p.evidence.fileId === photo.pageId))
    && check.parts.every(p => homework.photos.some(photo => photo.pageId === p.evidence.fileId));
  return { requirement: assignmentRequirement(task.requirement) || task.title, ...review, homework, onlyBlanks, parts,
    memo: resolve(task.memoEvidence, "memo") };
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
