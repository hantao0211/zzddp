import { resolveTargetedWorksheet } from "../../domain/numbered-worksheet";
import { createHash } from "node:crypto";
import { MemoRecognitionSchema } from "../../domain/ai-contracts";
import { MemoNoteSchema, type ClarificationReceipt } from "../../domain/clarifications";
import { ExtractedHomeworkSchema, type DailyReport } from "../../domain/homework";
import type { HomeworkStore, UploadRow } from "./store";
export const sourceHash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export type NoteRow = { id: string; owner: string; date: string; memo_id: string; entry_index: number; source_hash: string; payload: string; created_at: string; undone_at: string | null };
export function effectiveMemo(store: HomeworkStore, upload: UploadRow, appliedIds?: ReadonlySet<string>) {
  const original = MemoRecognitionSchema.parse(JSON.parse(upload.result!));
  const result = structuredClone(original);
  // Apply consent only to this exact recognition and selected day. Keep the OCR evidence intact.
  if (original.date && original.date!==upload.date && store.db.prepare(
    "SELECT 1 FROM memo_date_confirmations WHERE memo_id=? AND day=? AND result_hash=?"
  ).get(upload.id,upload.date,sourceHash(original))) result.date=upload.date;
  const notes = (appliedIds === undefined
    ? store.db.prepare("SELECT * FROM clarifications WHERE memo_id=? AND undone_at IS NULL ORDER BY rowid").all(upload.id)
    : store.db.prepare("SELECT * FROM clarifications WHERE memo_id=? ORDER BY rowid").all(upload.id).filter(note => appliedIds.has(note.id as string))) as NoteRow[];
  const resolved = new Set<number>(), excludedIndices = new Set<number>();
  const receipts: ClarificationReceipt[] = [];
  for (const note of notes) {
    const source = original.assignments[note.entry_index];
    if (!source || note.source_hash !== sourceHash(source)) { result.uncertainties.push("有一份家庭说明与当前识别版本不符，未自动采用。"); continue; }
    const payload = MemoNoteSchema.parse(JSON.parse(note.payload));
    const assignment = result.assignments[note.entry_index];
    const removed = "removed" in payload && payload.removed;
    if (removed) excludedIndices.add(note.entry_index);
    for (const field of ["subject", "title", "requirement", "format"] as const) {
      const change = payload.changes[field];
      if (change !== null) Object.assign(assignment, { [field]: change });
    }
    for (const index of payload.resolves) resolved.add(index);
    const entryId = `${upload.id}:entry:${note.entry_index}`;
    for (const receipt of receipts) if (receipt.entryId === entryId) receipt.current = false;
    receipts.push({ id: note.id, date: upload.date, entryId, current: true, requirement: removed?`已从家庭作业移除：${payload.reason}`:assignment.requirement, userQuote: payload.userQuote, title: assignment.title, createdAt: note.created_at, ...(removed ? { removed:true,reason:payload.reason } : {}) });
  }
  result.assignments = result.assignments.map((task,index)=>resolveTargetedWorksheet(task,()=>{
    // Match the immutable memo entry, never a mutable display position or just the subject.
    const rows = store.db.prepare(`SELECT u.result FROM submitted_uploads u JOIN upload_targets t ON t.upload_id=u.id
      WHERE u.date=? AND u.kind='homework' AND u.status!='uploading' AND u.result IS NOT NULL
      AND json_extract(t.payload,'$.memoId')=? AND json_extract(t.payload,'$.entryIndex')=?
      AND json_extract(t.payload,'$.sourceHash')=?`).all(upload.date,upload.id,index,sourceHash(original.assignments[index]));
    return rows.flatMap(row=>ExtractedHomeworkSchema.parse(JSON.parse(String(row.result))).pages);
  }));
  result.uncertainties = result.uncertainties.filter((_, i) => !resolved.has(i));
  return { original, result, receipts, excludedIndices, unresolved: original.uncertainties.flatMap((text, index) => resolved.has(index) ? [] : [{ index, text }]) };
}

export function overlayMemoEdits(store: HomeworkStore, upload: UploadRow, report: DailyReport): string[] {
  const appliedIds = new Set(report.familyNotes.map(note => note.id));
  const effective = effectiveMemo(store, upload);
  report.familyNotes = effective.receipts;
  const appliedState=effectiveMemo(store,upload,appliedIds);
  const classified = appliedState.result.assignments.flatMap((a,index)=>a.subject?[index]:[]);
  const removedTasks = new Set(classified.flatMap((index,position)=>effective.excludedIndices.has(index)?[`${upload.id}:task:${position}`]:[]));
  report.tasks = report.tasks.filter(task=>!removedTasks.has(task.id));
  if (appliedIds.size === effective.receipts.length && effective.receipts.every(note => appliedIds.has(note.id))) return [];

  const unknown=appliedState.result.assignments.flatMap((a,index)=>!a.subject&&!appliedState.excludedIndices.has(index)?[index]:[]);
  report.unclassified=report.unclassified.filter((_,position)=>!effective.excludedIndices.has(unknown[position]));
  // Report task positions refer to the classified assignments at the time it was built.
  const applied = appliedState.result.assignments.flatMap((assignment, index) => assignment.subject ? [{ assignment, index }] : []);
  const revised: string[] = [];
  const fields = ["subject", "title", "requirement", "format"] as const;
  report.tasks = report.tasks.map(task => {
    const position = Number(task.id.startsWith(`${upload.id}:task:`)?task.id.slice(`${upload.id}:task:`.length):NaN);
    const source = applied[position];
    if (!source || task.id !== `${upload.id}:task:${position}` || fields.some(field => task[field] !== source.assignment[field])) return task;
    const { subject, title, requirement, format } = effective.result.assignments[source.index];
    if (!subject || (subject === task.subject && title === task.title && requirement === task.requirement && format === task.format)) return task;
    revised.push(task.id);
    const sameSubject = subject === task.subject;
    return { ...task, subject, title, requirement, format, evidence: sameSubject ? task.evidence : [], coverage: sameSubject ? task.coverage : "none", missing: [], writtenCompletion: null, reviewActivity: null, inferredMeaning: undefined, inferredScope: undefined, selectedSubmission: undefined };
  });
  return revised;
}
