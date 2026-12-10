import type { HomeworkSnapshot } from "./homework";
import { taskSubmission } from "./task-submission";

/** Required answer evidence only. Optional later photos must not move the deadline. */
export function homeworkCompletedAt(snapshot:HomeworkSnapshot):number {
  const tasks=snapshot.report?.tasks??[];
  if(!tasks.length)return NaN;
  const times=tasks.map(task=>{
    // A parent confirmation records completion, not the actual in-school finish time.
    if(task.schoolCompletion)return NaN;
    if(taskSubmission(task)==="self"||taskSubmission(task)==="receipt"&&task.selfCompletion)return Date.parse(task.selfCompletion?.confirmedAt??"");
    const parts=task.writtenCompletion?.parts;
    const evidence=!task.selectedSubmission&&parts?.length?parts.map(p=>p.evidence):task.evidence;
    const ids=[...new Set(evidence.map(e=>e.fileId))];
    if(!ids.length)return NaN;
    const pages=ids.map(id=>snapshot.uploads.filter(u=>u.date===snapshot.date&&u.kind==="homework").flatMap(u=>u.files).find(f=>f.stored&&f.pages.some(p=>p.id===id)));
    const values=pages.map(p=>Date.parse(p?.storedAt??""));
    return values.every(Number.isFinite)?Math.max(...values):NaN;
  });
  return times.every(Number.isFinite)?Math.max(...times):NaN;
}
