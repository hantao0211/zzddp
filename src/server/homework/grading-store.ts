import { agreedHelp, isHelpQuestion, linkHelpParts, resolveHelpCoverage } from "../../domain/homework-help";
import { worksheetTitle } from "../../domain/numbered-worksheet";
import { gradedAssignmentQuestions } from "../../domain/memo-assignment";
import { reviewedCompletionQuestion } from "../../domain/homework-task-detail";
import { isCorrectionSignTask } from "../../domain/submission-policy";
import { selectGradingLessons } from "./grading-guidance";
import {initializeColumnLessons, learnFromColumnCorrection} from "./grading-lessons";
import { agreedDictationCorrection } from "../../domain/dictation-agreement";
import type { MistakeSort } from "../../domain/mistake-sort";
import { isSignatureRecord, signatureRecord, signatureReview } from "../../domain/grading-signature";
import type { HomeworkRule } from "../../domain/memory";
import { SubjectSchema } from "../../domain/contracts";
import { LearnedMemories, rememberCandidates, reviewConvention } from "./memory";
import { reviewReadings } from "./grading-readings";
import { mixedCalculationReading, singleCalculation, settleReviewedQuestion } from "../../domain/grading-decision";
import { dictationPagePairs } from "../../domain/dictation-pages";
import { isWrittenTask } from "../../domain/written-completion";
import { automaticAttemptLimit } from "../../domain/homework-usage";
import { selectedSubmissionReport } from "./selected-submission";
import { gradingFailureText, type GradingFailure, type GradingStage } from "../../domain/grading-failure";
import { resolveUploadTarget } from "./upload-target";
import { randomUUID, createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { canAdoptGradingReading, readingStageLabels, type GradingReading, GRADING_VERSION, GradingInspectionSchema, GradingVerificationSchema, GradingResultSchema, emptyCounts, type InterruptedGrading, type GradingResult, type GradingSummary, type GradingBatchView, type MistakeView } from "../../domain/grading";
import type { GradeReview, GradePreview } from "../../domain/grade-review";
import { HomeworkError, type HomeworkStore } from "./store";
import type { DailyReport } from "../../domain/homework";
import { isCorrectionAssignment } from "../../domain/grading-verification";

export function hasCountingDiagram(text: string) {
  return /数一数|图案|分组|圈一圈|圈出|每.{1,4}一份|(?:图形|图中|下图|图上).{0,12}(数量|个数|共有|一共|多少|分数)/u.test(text);
}
export type GradingSource = { gradingLessons?: ReturnType<typeof selectGradingLessons>; dictationReferenceIds?: string[]; regradesRunId?: string; assignmentSheets?: (string | null)[]; countDiagram?: boolean; familyRules?: HomeworkRule[]; date: string; title: string; subject: string; assigned: boolean; requirements: string[]; taskIds: string[]; primaryPageId: string; pages: { id: string; file_id: string; number: number }[]; expectedLabels: string[] };
export type GradingRun = { id: string; recovery_round?: number | null; primary_page_id?: string; source: string; status: string; attempts: number; result: string | null; note: string };
const digest = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
export class GradingStore {
  private pageHashes = new Map<string, { stamp: string; hash: string }>();
  constructor(readonly store: HomeworkStore) {
    store.db.exec(`CREATE TABLE IF NOT EXISTS grading_rule_origins(memory_id TEXT PRIMARY KEY,run_id TEXT NOT NULL,question_id TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS grading_runs(id TEXT PRIMARY KEY,date TEXT NOT NULL,primary_page_id TEXT NOT NULL,source TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,status TEXT NOT NULL DEFAULT 'queued',attempts INTEGER NOT NULL DEFAULT 0,next_at INTEGER NOT NULL DEFAULT 0,result TEXT,note TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS grading_retry_rounds(run_id TEXT PRIMARY KEY REFERENCES grading_runs(id) ON DELETE CASCADE,round INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS grading_diagnostics(run_id TEXT PRIMARY KEY REFERENCES grading_runs(id),code TEXT NOT NULL,stage TEXT NOT NULL,attempts INTEGER NOT NULL,failed_at TEXT NOT NULL,source TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS grading_reviews(id TEXT PRIMARY KEY,run_id TEXT NOT NULL REFERENCES grading_runs(id),question_id TEXT NOT NULL,previous_question TEXT NOT NULL,reason TEXT NOT NULL,created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS grading_previews(id TEXT PRIMARY KEY,run_id TEXT NOT NULL REFERENCES grading_runs(id),question_id TEXT NOT NULL,base TEXT NOT NULL,payload TEXT NOT NULL,applied INTEGER NOT NULL DEFAULT 0,UNIQUE(run_id,question_id));
      CREATE INDEX IF NOT EXISTS grading_by_date ON grading_runs(date,active);
      CREATE INDEX IF NOT EXISTS grading_queue ON grading_runs(active,status,next_at);
      CREATE TABLE IF NOT EXISTS grading_mistakes(id TEXT PRIMARY KEY,first_date TEXT NOT NULL,last_date TEXT NOT NULL,subject TEXT NOT NULL,title TEXT NOT NULL,page_id TEXT NOT NULL,payload TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'verified');
      CREATE TABLE IF NOT EXISTS grading_occurrences(mistake_id TEXT NOT NULL REFERENCES grading_mistakes(id),run_id TEXT NOT NULL REFERENCES grading_runs(id),question_id TEXT NOT NULL,PRIMARY KEY(mistake_id,run_id,question_id));`);
    store.transaction(() => initializeColumnLessons(store.db));
    store.db.exec("UPDATE grading_runs SET status='queued' WHERE status='running'");
    // Retain the original audit trail. Practice and the mistake book both select verified entries.
    const withdraw = store.db.prepare("UPDATE grading_mistakes SET status='withdrawn' WHERE id=?");
    store.transaction(() => {
      for (const row of store.db.prepare("SELECT id,payload FROM grading_mistakes WHERE status IN ('verified','needs_review')").all() as {id:string;payload:string}[]) {
        if (isSignatureRecord(JSON.parse(row.payload))) withdraw.run(row.id);
      }
    });
    for (const row of store.db.prepare("SELECT DISTINCT date FROM grading_runs WHERE active=1").all() as { date: string }[]) this.deduplicate(row.date);
  }
  private pageKey(page: GradingSource["pages"][number]): string {
    const path = join(this.store.directory, "pages", page.id + ".jpg");
    try {
      const stat = statSync(path), stamp = `${stat.size}:${stat.mtimeMs}`;
      let saved = this.pageHashes.get(page.id);
      if (!saved || saved.stamp !== stamp) { saved = { stamp, hash: createHash("sha256").update(readFileSync(path)).digest("hex") }; this.pageHashes.set(page.id, saved); }
      return `rendered:${saved.hash}:${page.number}`;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const file = this.store.file(page.file_id);
      return file ? `original:${file.sha256}:${page.number}` : `unknown:${page.id}`;
    }
  }
  private contentKey(source: GradingSource, fallback = "unknown"): string {
    if (!source.pages?.some(page => page.id === source.primaryPageId)) return `unresolved:${source.primaryPageId || fallback}`;
    const normalize = (text: string) => text.normalize("NFKC").replace(/\s+/g, " ").trim();
    // A punctuation-only edit to a numbered sheet keeps its grading run.
    // Keep the full normalized title (including unit), requirements and image hashes.
    const sheet = source.assigned && worksheetTitle({title:source.title, requirement:source.requirements.join("；"), format:"written"});
    // The effective requirement may repeat the corrected title when an OCR doubt is removed.
    const requirements = source.requirements.map(text=>{
      if (!sheet) return normalize(text);
      const [first,...rest] = text.split("；");
      const heading = worksheetTitle({title:first,requirement:"",format:"written"});
      return normalize(heading?.key===sheet.key ? [sheet.key,...rest].join("；") : text);
    }).sort();
    return digest({ version: GRADING_VERSION, subject: source.subject, title: sheet ? sheet.key : normalize(source.title), assigned: source.assigned,
      requirements, ...(source.familyRules?.length ? {familyRules:source.familyRules} : {}),
      assignmentSheets: source.assignmentSheets, countDiagram: source.countDiagram, primary: source.pages.filter(p => p.id === source.primaryPageId).map(p => this.pageKey(p)), pages: source.pages.map(p => this.pageKey(p)) });
  }
  /** Keep history and originals; only equivalent active work is folded into one run. */
  private deduplicate(date: string) {
    this.store.db.exec("SAVEPOINT grading_deduplicate");
    try {
      const groups = new Map<string, (GradingRun & { active: number })[]>();
      for (const run of this.store.db.prepare("SELECT * FROM grading_runs WHERE date=? AND active=1 ORDER BY rowid").all(date) as (GradingRun & { active: number })[]) {
        const source = JSON.parse(run.source) as GradingSource;
        if (!source.pages?.some(p => p.id === source.primaryPageId)) continue;
        const key = this.contentKey(source), group = groups.get(key) || []; group.push(run); groups.set(key, group);
      }
      const rank = (run: GradingRun) => run.status === "done" && run.result && JSON.parse(run.result).version === GRADING_VERSION ? 0 : run.status === "running" ? 1 : run.status === "failed" ? 2 : run.status === "queued" ? 3 : 4;
      const quality = (run: GradingRun) => { const result = run.result ? JSON.parse(run.result) as GradingResult : null; return result ? (result.scopeComplete ? 1000 : 0) + result.questions.length : 0; };
      for (const group of groups.values()) {
        const active = group.filter(run => run.active); if (!active.length || group.length < 2) continue;
        const keep = [...group].sort((a, b) => rank(a) - rank(b) || quality(b) - quality(a))[0];
        const source = JSON.parse(keep.source) as GradingSource;
        source.taskIds = [...new Set(active.flatMap(run => (JSON.parse(run.source) as GradingSource).taskIds))];
        this.store.db.prepare("UPDATE grading_runs SET active=1,source=? WHERE id=?").run(JSON.stringify(source), keep.id);
        for (const run of active) if (run.id !== keep.id) {
          this.store.db.prepare("UPDATE grading_runs SET active=0 WHERE id=?").run(run.id);
          if (keep.status === "done" && keep.result && JSON.parse(keep.result).scopeComplete) this.store.db.prepare("UPDATE grading_mistakes SET status='duplicate' WHERE id IN (SELECT mistake_id FROM grading_occurrences WHERE run_id=?) AND NOT EXISTS (SELECT 1 FROM grading_occurrences o JOIN grading_runs r ON r.id=o.run_id WHERE o.mistake_id=grading_mistakes.id AND r.active=1)").run(run.id);
        }
      }
      this.store.db.exec("RELEASE grading_deduplicate");
    } catch (error) {
      this.store.db.exec("ROLLBACK TO grading_deduplicate; RELEASE grading_deduplicate");
      throw error;
    }
  }
  private savedDictationAgreements(runId: string, source: GradingSource, result: GradingResult) {
    const changes = new Map<string, GradingResult["questions"][number]>();
    if (source.subject !== "英语" || !result.questions.some(q => q.verdict === "uncertain" && /默写|听写/.test(q.label + q.question))) return changes;
    const lookup = this.store.db.prepare("SELECT result FROM analysis_cache WHERE key=?");
    const first = lookup.get("grade-first:" + result.version + ":" + runId);
    const second = lookup.get((result.pageLocated ? "grade-verify-blind-v3:" : "grade-verify-blind-v2:") + result.version + ":" + runId);
    if (!first || !second) return changes;
    const inspection = GradingInspectionSchema.parse(JSON.parse(String(first.result)));
    const blind = GradingVerificationSchema.parse(JSON.parse(String(second.result)));
    for (const q of result.questions) {
      if (q.familyReview || q.verdict !== "uncertain") continue;
      const a = inspection.questions.find(item => item.label === q.label);
      const b = blind.checks.find(item => item.questionId === q.id);
      if (!a || !b || createHash("sha256").update(runId + ":" + a.label).digest("hex") !== q.id) continue;
      const agreed = agreedDictationCorrection(source.subject, source.primaryPageId, a, b);
      if (agreed) changes.set(q.id, agreed);
    }
    return changes;
  }

  // Called inside a maintenance transaction for the explicitly selected questions only.
  repairDictationQuestions(runId: string, questionIds: string[]) {
    const run = this.store.db.prepare("SELECT * FROM grading_runs WHERE active=1 AND status='done' AND id=?").get(runId) as GradingRun | undefined;
    if (!run?.result) throw new Error("所选批次已更新");
    const result = GradingResultSchema.parse(JSON.parse(run.result));
    const source = JSON.parse(run.source) as GradingSource;
    const changes = this.savedDictationAgreements(runId, source, result);
    const time = new Date(this.store.now()).toISOString();
    for (const id of questionIds) {
      const index = result.questions.findIndex(q=>q.id === id);
      const updated = changes.get(id);
      if (!updated || this.store.db.prepare("SELECT 1 FROM grading_previews WHERE run_id=? AND question_id=? AND applied=0").get(runId,id)) throw new Error("所选题目不满足自动更正条件");
      this.store.db.prepare("INSERT INTO grading_reviews(id,run_id,question_id,previous_question,reason,created_at) VALUES(?,?,?,?,?,?)")
        .run(randomUUID(),runId,id,JSON.stringify(result.questions[index]),JSON.stringify({actor:"system",reason:"两轮默写原答和订正核对一致"}),time);
      result.questions[index] = updated;
      this.syncMistake(run,source,updated);
      if (this.store.db.prepare("SELECT 1 FROM sqlite_master WHERE name='model_reviews' AND type='table'").get()) {
        this.store.db.prepare("UPDATE model_reviews SET outcome=? WHERE substr(key,66)=? AND probe=0 AND json_extract(result,'$.questionId')=?")
          .run("原答错误，已订正",runId,id);
      }
    }
    this.store.db.prepare("UPDATE grading_runs SET result=?,updated_at=? WHERE id=?").run(JSON.stringify(result),time,runId);
  }

  // Repair only explicitly selected historic questions; cached model observations remain immutable.
  repairCircleQuestions(runId:string,questionIds:string[]) {
    return this.store.transaction(()=>{
      const run=this.store.db.prepare("SELECT * FROM grading_runs WHERE id=? AND active=1 AND status='done'").get(runId) as (GradingRun & {date:string})|undefined;
      if(!run?.result)throw new HomeworkError(409,"所选批次已更新。");
      const result=GradingResultSchema.parse(JSON.parse(run.result)),source:GradingSource=JSON.parse(run.source);
      const readings=reviewReadings(this.store.db,runId,result,true),changed:string[]=[];
      const time=new Date(this.store.now()).toISOString();
      for(const id of new Set(questionIds)){
        const index=result.questions.findIndex(q=>q.id===id),q=result.questions[index];
        if(q?.drawingAgreement&&q.verdict==="correct"&&!q.familyReview)continue;
        if(!q||q.familyReview||!["uncertain","passedWithNote"].includes(q.verdict)||this.store.db.prepare("SELECT 1 FROM grading_previews WHERE run_id=? AND question_id=? AND applied=0").get(runId,id))throw new HomeworkError(409,"本题已有家长操作或不再待核对，请查看最新题卡。");
        const updated=settleReviewedQuestion({...q,verdict:"uncertain"},readings?.[id]??[]);
        if(!updated.drawingAgreement||updated.verdict!=="correct")throw new HomeworkError(409,"本题各轮尚不能证实数学条件一致。");
        this.store.db.prepare("INSERT INTO grading_reviews(id,run_id,question_id,previous_question,reason,created_at) VALUES(?,?,?,?,?,?)").run(randomUUID(),runId,id,JSON.stringify(q),JSON.stringify({actor:"system",reason:"各轮圆心及半径或经过点一致，按数学条件合并措辞差异"}),time);
        result.questions[index]=updated;this.syncMistake(run,source,updated);changed.push(id);
        if(this.store.db.prepare("SELECT 1 FROM sqlite_master WHERE name='model_reviews' AND type='table'").get())this.store.db.prepare("UPDATE model_reviews SET outcome=? WHERE substr(key,66)=? AND probe=0 AND json_extract(result,'$.questionId')=?").run("数学条件一致，已判正确",runId,id);
      }
      if(changed.length){
        this.store.db.prepare("UPDATE grading_runs SET result=?,updated_at=? WHERE id=?").run(JSON.stringify(GradingResultSchema.parse(result)),time,runId);
        this.store.db.prepare("INSERT INTO task_completion_versions(date,revision) VALUES(?,1) ON CONFLICT(date) DO UPDATE SET revision=revision+1").run(run.date);
      }
      return changed;
    });
  }

  reuseCompleted(run: GradingRun): GradingResult | null {
    const source = JSON.parse(run.source) as GradingSource;
    if (!source.pages?.some(page => page.id === source.primaryPageId)) return null;
    if (source.regradesRunId) return null;
    const key = this.contentKey(source);
    for (const saved of this.store.db.prepare("SELECT id,source,result FROM grading_runs WHERE active=1 AND status='done' AND result IS NOT NULL ORDER BY rowid DESC").all() as { id:string; source: string; result: string }[]) {
      const previous = JSON.parse(saved.source) as GradingSource; if (this.contentKey(previous) !== key) continue;
      if (digest(previous.gradingLessons ?? []) !== digest(source.gradingLessons ?? [])) continue;
      const result = GradingResultSchema.parse(JSON.parse(saved.result)); if (result.version !== GRADING_VERSION) continue;
      if (source.pages.length > 1 && !result.pageLocated) continue;
      const agreements = this.savedDictationAgreements(saved.id, previous, result);
      result.questions = result.questions.map(q => agreements.get(q.id) ?? q);
      const remap = new Map(previous.pages.map((page, i) => [page.id, source.pages[i]]));
      if (result.questions.some(q => q.evidence.some(e => !remap.has(e.fileId)))) continue;
      return { ...result, questions: result.questions.map(q => ({ ...q, id: createHash("sha256").update(run.id + ":" + q.label).digest("hex"), evidence: q.evidence.map(e => ({ ...e, fileId: remap.get(e.fileId)!.id, page: e.page === null ? null : remap.get(e.fileId)!.number })) })) };
    }
    return null;
  }
  private selectedScope(report: DailyReport | null) {
    const projected = report ? selectedSubmissionReport(this.store, report) : null;
    const excluded = new Set<string>();
    for (const task of projected?.tasks || []) {
      if (!task.selectedSubmission) continue;
      const kept = new Set(task.evidence.map(e => e.fileId));
      for (const evidence of report!.tasks.find(t => t.id === task.id)?.evidence || []) if (!kept.has(evidence.fileId)) excluded.add(evidence.fileId);
    }
    // A page legitimately used by another assignment remains eligible there.
    for (const task of projected?.tasks || []) for (const evidence of task.evidence) excluded.delete(evidence.fileId);
    return { report: projected, excluded };
  }
  /** Retire only stale associations. Preserve originals, results, attempts and all still-current work. */
  reconcileSelectedScope(date: string) {
    const day = this.store.db.prepare("SELECT report FROM days WHERE date=?").get(date) as { report: string | null } | undefined;
    const { excluded } = this.selectedScope(day?.report ? JSON.parse(day.report) : null);
    return this.store.transaction(() => {
      let retired = 0;
      for (const row of this.store.db.prepare("SELECT id,primary_page_id FROM grading_runs WHERE date=? AND active=1").all(date) as { id: string; primary_page_id: string }[]) {
        if (excluded.has(row.primary_page_id)) retired += Number(this.store.db.prepare("UPDATE grading_runs SET active=0 WHERE id=?").run(row.id).changes);
      }
      return retired;
    });
  }
  queueDay(date: string, report: DailyReport | null, onlyPage?:string) {
    if (!this.store.autoGradingEnabled) return;
    const scoped = this.selectedScope(report); report = scoped.report;
    const pages = this.store.uploads(date).filter(u => u.kind === "homework" && u.result).flatMap(u => (JSON.parse(u.result!).pages as { fileId: string; subject: string | null; book: string | null; printedPage?: string | null; dictationRole?: "wordList"|"answers"|"mixed"|"unknown"; content?: string }[]).map(p => {
      const target = resolveUploadTarget(this.store, u.id);
      const assigned = target && report?.tasks.some(t => t.id === target.taskId && t.evidence.some(e => e.fileId === p.fileId));
      return { ...p, subject: p.subject || (assigned ? target.subject : null), page: this.store.page(p.fileId) };
    }));
    // Inferred labels and task IDs may change without changing the work to grade.
    const previous = this.store.db.prepare("SELECT * FROM grading_runs WHERE date=? AND active=1 ORDER BY rowid").all(date) as (GradingRun & { primary_page_id: string })[];
    const sourcesByPage = new Map(previous.map(run => [run.primary_page_id, JSON.parse(run.source) as GradingSource]));
    const dictationPairs = new Map(report?.tasks.map(task => [task.id, dictationPagePairs(task, pages.filter(p=>p.page && !scoped.excluded.has(p.fileId)))]));
    const memories = new LearnedMemories(this.store);
    const byContent = new Map(previous.filter(run => {
      const source = JSON.parse(run.source) as GradingSource;
      if (run.status === "done" && run.result && JSON.parse(run.result).version !== GRADING_VERSION) return false;
      return source.pages?.some(p => p.id === source.primaryPageId);
    }).map(run => [this.contentKey(JSON.parse(run.source)), run]));
    this.store.db.prepare("UPDATE grading_runs SET active=0 WHERE date=? AND (? IS NULL OR primary_page_id=?)").run(date,onlyPage??null,onlyPage??null);
    const time = new Date(this.store.now()).toISOString();
    for (let index = 0; index < pages.length; index++) {
      const primary = pages[index]; if (onlyPage && primary.fileId!==onlyPage) continue; if (!primary.page || !primary.subject) continue;
      if (scoped.excluded.has(primary.fileId)) continue;
      const related = report?.tasks.filter(t => t.evidence.some(e => e.fileId === primary.fileId)) || [];
      const written = related.filter(task => isWrittenTask(task) && !Array.from(dictationPairs.get(task.id)?.values() ?? []).some(refs=>refs.has(primary.fileId)));
      if (related.length && !written.length) continue;
      const linked = new Set(written.flatMap(task => task.evidence.map(e => e.fileId)));
      const candidates = pages.filter(p => p.page && p.subject === primary.subject && !scoped.excluded.has(p.fileId)
        && (linked.size ? linked.has(p.fileId) : p.page.file_id === primary.page!.file_id
          && !report?.tasks.some(task => task.evidence.some(e => e.fileId === p.fileId))));
      const sheet = (p: typeof primary) => p.printedPage?.trim().match(/^(?:第\s*)?(\d{1,4})(?:\s*页)?$/)?.[1] ?? null;
      // Use printed order when available. Keep upload order for unnumbered sheets.
      if (candidates.every(p => sheet(p) !== null)) candidates.sort((a, b) => Number(sheet(a)) - Number(sheet(b)));
      const position = candidates.findIndex(p => p.fileId === primary.fileId);
      const referenceIds = new Set(written.flatMap(task => [...(dictationPairs.get(task.id)?.get(primary.fileId) ?? [])]));
      const correctionSet = written.length === 1 && isCorrectionAssignment(written[0].title, [written[0].requirement]);
      const neighbors = correctionSet && candidates.length <= 6 ? candidates : candidates.slice(Math.max(0, position - 1), position + 2);
      const context = [...neighbors, ...pages.filter(p=>p.page && referenceIds.has(p.fileId) && !neighbors.includes(p))];
      const source: GradingSource = { date, title: written.map(t => t.title).join("、") || primary.book || "已上传作业", subject: primary.subject, assigned: !!written.length, requirements: written.map(t => t.inferredScope ? `${t.requirement}；${t.inferredMeaning?.description||""}检查范围根据已传作业推断：${t.inferredScope.description}；${t.inferredScope.note}` : t.requirement), taskIds: written.map(t => t.id), primaryPageId: primary.fileId, pages: context.map(p => p.page!), expectedLabels: written.flatMap(t => t.writtenCompletion?.parts.filter(p => p.evidence.fileId === primary.fileId).map(p => p.label) || []) };
      if (referenceIds.size) source.dictationReferenceIds = [...referenceIds];
      if (primary.subject === "数学" && hasCountingDiagram([primary.content, ...source.expectedLabels].join(" "))) source.countDiagram = true;
      if (linked.size && candidates.length > 1) source.assignmentSheets = candidates.map(sheet);
      // Freeze conventions for this page across retries and independent checks.
      const prior = sourcesByPage.get(primary.fileId);
      const rules = prior?.subject === primary.subject ? prior.familyRules || [] : memories.forJudgment("homework_grading", [primary.subject], [source.title, ...source.requirements].join(" "));
      if (rules.length) source.familyRules = rules;
      const existing = byContent.get(this.contentKey(source));
      if (existing && existing.primary_page_id === source.primaryPageId) {
        const previousSource = JSON.parse(existing.source) as GradingSource;
        // Keep the original rubric with its cached readings and any human decisions.
        if (previousSource.gradingLessons) source.gradingLessons = previousSource.gradingLessons;
        if (previousSource.regradesRunId) source.regradesRunId = previousSource.regradesRunId;
        this.store.db.prepare("UPDATE grading_runs SET active=1,source=? WHERE id=?").run(JSON.stringify(source), existing.id);
        continue;
      }
      const lessons = selectGradingLessons(source);
      if (lessons.length) source.gradingLessons = lessons;
      const id = digest({ version: GRADING_VERSION, source });
      this.store.db.prepare("INSERT INTO grading_runs(id,date,primary_page_id,source,created_at,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET active=1").run(id, date, primary.fileId, JSON.stringify(source), time, time);
    }
    this.deduplicate(date);
  }
  private changedRules(source: GradingSource) {
    const rules = new LearnedMemories(this.store).forJudgment("homework_grading", [source.subject], [source.title, ...source.requirements].join(" "));
    return digest(rules) === digest(source.familyRules ?? []) ? null : rules;
  }
  regradeWithCurrentRules(runId: string) {
    if (!this.store.autoGradingEnabled) throw new HomeworkError(503, "自动批改尚未启用。");
    return this.store.transaction(() => {
      const old = this.store.db.prepare("SELECT * FROM grading_runs WHERE id=? AND active=1 AND status='done'").get(runId) as GradingRun | undefined;
      if (!old) throw new HomeworkError(409, "本页批改已更新，请查看最新结果。");
      const source = JSON.parse(old.source) as GradingSource;
      const rules = this.changedRules(source);
      if (!rules) throw new HomeworkError(409, "本页已经使用当前家庭约定。");
      source.familyRules = rules;
      source.gradingLessons = selectGradingLessons(source);
      source.regradesRunId = runId;
      const id = randomUUID(), time = new Date(this.store.now()).toISOString();
      this.store.db.prepare("UPDATE grading_runs SET active=0 WHERE id=?").run(runId);
      this.store.db.prepare("INSERT INTO grading_runs(id,date,primary_page_id,source,created_at,updated_at) VALUES(?,?,?,?,?,?)")
        .run(id, source.date, source.primaryPageId, JSON.stringify(source), time, time);
      return {id};
    });
  }
  claim(): GradingRun | undefined {
    if (!this.store.autoGradingEnabled) return;
    return this.store.transaction(() => {
      const busy = new Set((this.store.db.prepare("SELECT source,primary_page_id FROM grading_runs WHERE status='running'").all() as { source: string; primary_page_id: string }[]).map(row => this.contentKey(JSON.parse(row.source), row.primary_page_id)));
      const run = (this.store.db.prepare("SELECT g.*, r.round AS recovery_round FROM grading_runs g LEFT JOIN grading_retry_rounds r ON r.run_id=g.id WHERE g.active=1 AND g.status='queued' AND g.next_at<=? AND NOT EXISTS (SELECT 1 FROM grading_runs busy WHERE busy.primary_page_id=g.primary_page_id AND busy.status='running') ORDER BY g.created_at,g.rowid").all(this.store.now()) as GradingRun[]).find(candidate => !busy.has(this.contentKey(JSON.parse(candidate.source), candidate.primary_page_id || candidate.id)));
      if (!run) return;
      this.store.db.prepare("UPDATE grading_runs SET status='running',attempts=attempts+1,updated_at=? WHERE id=?").run(new Date(this.store.now()).toISOString(), run.id);
      return { ...run, attempts: run.attempts + 1 };
    });
  }
  save(run: GradingRun, result: GradingResult) {
    this.store.transaction(() => {
      const source = JSON.parse(run.source) as GradingSource;
      result = { ...result, questions: gradedAssignmentQuestions(result.questions, source.requirements) };
      this.checkHelpCoverage(run,source,result);
      const reviews = reviewReadings(this.store.db, run.id, result);
      if (reviews) result = { ...result, questions: result.questions.map(q => settleReviewedQuestion(q, reviews[q.id] || [], source.subject)) };
      result = {...result, questions:result.questions.map(q => isSignatureRecord(q) ? signatureRecord(q) : q)};
      const active = this.store.db.prepare("SELECT active FROM grading_runs WHERE id=?").get(run.id) as { active: number };
      this.store.db.prepare("UPDATE grading_runs SET status='done',result=?,note='',updated_at=? WHERE id=?").run(JSON.stringify(GradingResultSchema.parse(result)), new Date(this.store.now()).toISOString(), run.id);
      if (!active.active) return;
      for (const question of result.questions) this.syncMistake(run, source, question);
      if (source.regradesRunId && result.scopeComplete) {
        this.store.db.prepare(`UPDATE grading_mistakes SET status='withdrawn'
          WHERE status='verified' AND id IN (SELECT mistake_id FROM grading_occurrences WHERE run_id=?)
          AND NOT EXISTS (SELECT 1 FROM grading_occurrences o JOIN grading_runs r ON r.id=o.run_id
            WHERE o.mistake_id=grading_mistakes.id AND r.active=1)`).run(source.regradesRunId);
      }
    });
  }
  private syncMistake(run: GradingRun, source: GradingSource, question: GradingResult["questions"][number]) {
    if (isSignatureRecord(question)) return;
    const primaryEvidence = question.evidence.find(e => e.fileId === source.primaryPageId)!;
    const page = this.store.page(primaryEvidence.fileId)!, file = this.store.file(page.file_id)!;
    const id = digest({ file: file.sha256, page: page.number, subject: source.subject, label: question.label.normalize("NFKC").replace(/\s/g, "") });
    if (question.verdict === "wrong" && question.verification === "agreed") {
      this.store.db.prepare("INSERT INTO grading_mistakes(id,first_date,last_date,subject,title,page_id,payload) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET last_date=MAX(last_date,excluded.last_date),payload=excluded.payload,status='verified'").run(id, source.date, source.date, source.subject, source.title, source.primaryPageId, JSON.stringify(question));
      this.store.db.prepare("INSERT OR IGNORE INTO grading_occurrences(mistake_id,run_id,question_id) VALUES(?,?,?)").run(id, run.id, question.id);
    } else if ((question.verdict === "correct" && question.verification === "agreed") || (question.familyReview?.adoptedStage && (question.verdict === "blank" || question.verdict === "feedback"))) this.store.db.prepare("UPDATE grading_mistakes SET status='withdrawn' WHERE id=?").run(id);
    else if (question.verdict === "uncertain" || question.verdict === "passedWithNote") this.store.db.prepare("UPDATE grading_mistakes SET status='needs_review' WHERE id=?").run(id);
  }
  proposeReadingReview(runId:string,questionId:string,base:string,stage:GradingReading["stage"]):GradePreview {
    const run=this.store.db.prepare("SELECT result,source FROM grading_runs WHERE id=? AND active=1 AND status='done'").get(runId) as {result:string;source:string}|undefined;
    const result=run&&GradingResultSchema.parse(JSON.parse(run.result)),q=result?.questions.find(q=>q.id===questionId);
    if(!result||!q||digest(q)!==base)throw new HomeworkError(409,"这题的批改已更新，请打开最新题卡。");
    if(isSignatureRecord(q))throw new HomeworkError(400,"签名记录请从家长核对入口处理。");
    const readings=reviewReadings(this.store.db,runId,result,true)?.[questionId]?.filter(r=>r.stage===stage)??[];
    if(readings.length!==1||!canAdoptGradingReading(readings[0]))throw new HomeworkError(409,"本轮未保存可采用的明确结果，请选择其他轮次或由家长判定。");
    const reading=readings[0];
    if(singleCalculation(q.question)&&mixedCalculationReading(reading))throw new HomeworkError(409,"本轮混入其他题的数值，不能作为这道题的正式结果。");
    return this.proposeReview(runId,questionId,base,{verdict:reading.verdict as "correct"|"wrong"|"blank"|"feedback",original:reading.studentAnswer,expected:reading.expectedAnswer,correction:"",evidence:reading.explanation||`家长采用「${readingStageLabels[stage]}」保存的结果。`,adoptedStage:stage,readingFingerprint:digest(reading)});
  }
  proposeReview(runId: string, questionId: string, base: string, review: GradeReview, parentWroteReason = false): GradePreview {
    const run = this.store.db.prepare("SELECT result,source FROM grading_runs WHERE id=? AND active=1 AND status='done'").get(runId) as {result:string;source:string} | undefined;
    const current = run && GradingResultSchema.parse(JSON.parse(run.result)).questions.find(q => q.id === questionId);
    if (!current || digest(current) !== base) throw new HomeworkError(409,"这题的批改已更新，请打开最新题卡。");
    if (isSignatureRecord(current)) review = signatureReview(review);
    else if (review.verdict === "record") throw new HomeworkError(400,"请按孩子实际写下的答案核对本题。");
    if (parentWroteReason && !isSignatureRecord(current)) {
      const source:GradingSource = JSON.parse(run!.source);
      const trigger=reviewConvention(source.subject,source.title,review.evidence);
      if(trigger) review={...review,familyRuleTrigger:trigger};
    }
    const id = randomUUID();
    this.store.db.prepare("INSERT INTO grading_previews(id,run_id,question_id,base,payload) VALUES(?,?,?,?,?) ON CONFLICT(run_id,question_id) DO UPDATE SET id=excluded.id,base=excluded.base,payload=excluded.payload,applied=0").run(id,runId,questionId,base,JSON.stringify(review));
    return { ...review, id, label: current.label, applied:false };
  }
  confirmReview(id: string, actor: string): GradePreview {
    return this.store.transaction(() => {
      const row = this.store.db.prepare("SELECT * FROM grading_previews WHERE id=?").get(id) as {run_id:string;question_id:string;base:string;payload:string;applied:number} | undefined;
      if (!row) throw new HomeworkError(409,"建议已有更新，请查看题卡上的最新建议。");
      const run = this.store.db.prepare("SELECT * FROM grading_runs WHERE id=? AND active=1 AND status='done'").get(row.run_id) as (GradingRun & {date:string}) | undefined;
      const result = run?.result && GradingResultSchema.parse(JSON.parse(run.result));
      const q = result && result.questions.find(item => item.id === row.question_id);
      if (!run || !result || !q || digest(q) !== row.base) throw new HomeworkError(409,"本题记录已更新，请重新核对。");
      const signature = isSignatureRecord(q);
      const stored: GradeReview = JSON.parse(row.payload);
      const review = signature ? signatureReview(stored) : stored;
      const receipt = {...review,id,label:q.label,applied:true};
      if (row.applied) return receipt;
      if(review.adoptedStage){
        const readings=reviewReadings(this.store.db,run.id,result,true)?.[q.id]?.filter(r=>r.stage===review.adoptedStage)??[];
        if(readings.length!==1||!canAdoptGradingReading(readings[0])||digest(readings[0])!==review.readingFingerprint)throw new HomeworkError(409,"本轮记录已更新，请重新预览后采用。");
      }
      const time = new Date(this.store.now()).toISOString();
      if (review.familyRuleTrigger) {
        const source:GradingSource = JSON.parse(run.source);
        const trigger = reviewConvention(source.subject,source.title,review.evidence);
        if(trigger && trigger === review.familyRuleTrigger) {
          const existing=this.store.db.prepare("SELECT status,summary FROM learned_memories WHERE kind='homework_grading' AND subject=? AND trigger_key=? ORDER BY rowid DESC LIMIT 1").get(source.subject,trigger);
          if(existing?.status === "revoked") receipt.memoryNotice="这类约定已停用，本次只更新题目。";
          else {
            // confirmReview already owns the write transaction.
            const context={db:this.store.db,now:this.store.now,transaction:<T>(fn:()=>T)=>fn()};
            const learned=rememberCandidates(context,[{kind:"homework_grading",subject:SubjectSchema.parse(source.subject),trigger,summary:review.evidence,evidenceQuote:review.evidence,confirmationQuote:null,replacesMemoryId:null}],review.evidence,run.date,[],true);
            if(learned.saved[0]) this.store.db.prepare("INSERT INTO grading_rule_origins(memory_id,run_id,question_id) VALUES(?,?,?)").run(learned.saved[0].id,run.id,q.id);
            receipt.memoryNotice=learned.saved.length || existing?.summary===review.evidence
              ? `已记住，用于${source.subject}${trigger}。` : learned.notices[0] || "本次只更新题目。";
          }
          this.store.db.prepare("UPDATE grading_previews SET payload=? WHERE id=?").run(JSON.stringify({...review,memoryNotice:receipt.memoryNotice}),id);
        }
      }
      this.store.db.prepare("INSERT INTO grading_reviews(id,run_id,question_id,previous_question,reason,created_at) VALUES(?,?,?,?,?,?)").run(id,run.id,q.id,JSON.stringify(q),JSON.stringify({actor,review}),time);
      delete q.dictationCorrection;
      delete q.drawingAgreement;
      delete q.columnLocationUnconfirmed;
      Object.assign(q,{ studentAnswer:review.original,expectedAnswer:review.expected,explanation:review.evidence,verdict:review.verdict,verification:review.verdict==="feedback"?"subjective":"agreed",confidence:"high",familyReview:{correction:review.correction,evidence:review.evidence,...(review.adoptedStage?{adoptedStage:review.adoptedStage}:{})},cause:"原因待确认",causeExplanation:"",nextStep:"" });
      if(review.adoptedStage&&review.verdict==="feedback")q.kind="subjective";
      if (signature) Object.assign(q,signatureRecord(q));
      this.store.db.prepare("UPDATE grading_runs SET result=?,updated_at=? WHERE id=?").run(JSON.stringify(result),time,run.id);
      if(!review.adoptedStage)learnFromColumnCorrection(this.store.db,id,run.id,JSON.parse(run.source),result,q);
      this.syncMistake(run,JSON.parse(run.source),q);
      this.store.db.prepare("UPDATE grading_previews SET applied=1,base=? WHERE id=?").run(digest(GradingResultSchema.parse(result).questions.find(item => item.id === q.id)),id);
      this.store.db.prepare("INSERT INTO task_completion_versions(date,revision) VALUES(?,1) ON CONFLICT(date) DO UPDATE SET revision=revision+1").run(run.date);
      return receipt;
    });
  }
  fail(run: GradingRun, retry: boolean, budget: boolean, diagnostic?: { code: string; stage: GradingStage }) {
    const again = budget || (retry && run.attempts < automaticAttemptLimit(diagnostic?.code || ""));
    const next = budget ? Date.parse(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(this.store.now())) + "T00:00:00+08:00") + 86400000 : this.store.now() + (run.attempts === 1 ? 15000 : 60000);
    const failedAt = new Date(this.store.now()).toISOString();
    const info = diagnostic || { code: budget ? "BUDGET_LIMIT" : "UNKNOWN", stage: "unknown" as const };
    this.store.transaction(() => {
      this.store.db.prepare("UPDATE grading_runs SET status=?,next_at=?,attempts=?,note=?,updated_at=? WHERE id=?").run(again ? "queued" : "failed", next, budget ? Math.max(0, run.attempts - 1) : run.attempts, budget ? "今天的AI额度已用完，批改会在明天继续，原件已保存。" : again ? "批改暂未完成，后台会自动重试。" : "批改未完成，原件已保存，可以稍后重试。", failedAt, run.id);
      this.store.db.prepare("INSERT INTO grading_diagnostics(run_id,code,stage,attempts,failed_at,source) VALUES(?,?,?,?,?,'runtime') ON CONFLICT(run_id) DO UPDATE SET code=excluded.code,stage=excluded.stage,attempts=excluded.attempts,failed_at=excluded.failed_at,source=excluded.source").run(run.id, info.code, info.stage, run.attempts, failedAt);
    });
  }
  private retryLimit(runId:string) {
    const failure=this.store.db.prepare("SELECT stage,code FROM grading_diagnostics WHERE run_id=?").get(runId);
    return failure && ["verification","recheck"].includes(String(failure.stage)) &&
      ["INVALID_ENVELOPE","INVALID_RESULT","INCOMPLETE_RESPONSE","INVALID_GRADING_VERIFICATION","INVALID_GRADING_FOCUS"].includes(String(failure.code)) ? 7 : 6;
  }
  retry(date: string, runId?: string) {
    if (!this.store.autoGradingEnabled) return 0;
    this.reconcileSelectedScope(date);
    return this.store.transaction(()=>{
      const failed=this.store.db.prepare("SELECT id,attempts,source FROM grading_runs WHERE date=? AND active=1 AND status='failed' AND (? IS NULL OR id=?)").all(date,runId??null,runId??null);
      const retry=this.store.db.prepare("UPDATE grading_runs SET status='queued',next_at=0,note='' WHERE id=? AND status='failed'");
      const saved = this.store.db.prepare("SELECT report FROM days WHERE date=?").get(date);
      const report: DailyReport | null = saved?.report ? JSON.parse(String(saved.report)) : null;
      let count = 0;
      for (const row of failed) {
        if (Number(row.attempts) >= this.retryLimit(String(row.id))) continue;
        const source = JSON.parse(String(row.source)) as GradingSource;
        if (report && isCorrectionAssignment(source.title, source.requirements) && report.tasks.some(task =>
          source.taskIds.includes(task.id) && task.evidence.some(e => e.fileId === source.primaryPageId) &&
          task.evidence.some(e => !source.pages.some(p => p.id === e.fileId)))) {
          this.queueDay(date,report,source.primaryPageId);
          const latest = this.store.db.prepare("SELECT id,status FROM grading_runs WHERE date=? AND primary_page_id=? AND active=1").get(date,source.primaryPageId);
          if (latest?.id !== row.id) { if (latest?.status === "queued") count++; continue; }
        }
        if (retry.run(row.id).changes) {
          // Only an explicit retry renews the alternate provider's allowance.
          this.store.db.prepare("INSERT INTO grading_retry_rounds(run_id,round) VALUES(?,1) ON CONFLICT(run_id) DO UPDATE SET round=round+1").run(row.id);
          count++;
        }
      }
      return count;
    });
  }
  private checkHelpCoverage(run: GradingRun, source: GradingSource, result: GradingResult) {
    if (result.scopeComplete || !source.assigned || !result.questions.some(isHelpQuestion)) return;
    const key = `grade-verify-blind-${result.pageLocated ? "v3" : "v2"}:${result.version}:${run.id}`;
    const cached = this.store.db.prepare("SELECT result FROM analysis_cache WHERE key=?").get(key);
    if (!cached) return;
    const verification = GradingVerificationSchema.safeParse(JSON.parse(String(cached.result)));
    if (verification.success) resolveHelpCoverage(result, source.expectedLabels, source.primaryPageId, verification.data);
  }
  // Upgrade one explicitly selected legacy help response. Merely rendering the
  // grade must never create a mistake, change progress or alter a review token.
  repairHelpQuestion(runId: string, questionId: string) {
    return this.store.transaction(() => {
      const run = this.store.db.prepare("SELECT * FROM grading_runs WHERE id=? AND active=1 AND status='done'").get(runId) as GradingRun | undefined;
      if (!run?.result) throw new HomeworkError(409,"这页批改已更新。");
      const source: GradingSource = JSON.parse(run.source);
      const result = GradingResultSchema.parse(JSON.parse(run.result));
      const q = result.questions.find(item => item.id === questionId);
      if (!source.assigned || isCorrectionAssignment(source.title,source.requirements) || !q ||
          !q.evidence.some(e => e.fileId === source.primaryPageId) || q.familyReview ||
          this.store.db.prepare("SELECT 1 FROM grading_previews WHERE run_id=? AND question_id=? AND applied=0").get(runId,questionId))
        throw new HomeworkError(409,"题目已变更或已有核对操作。");
      if (isHelpQuestion(q) && q.verification === "agreed") return false;
      const readings = reviewReadings(this.store.db, run.id, result, true)?.[q.id] ?? [];
      const help = agreedHelp(q,readings);
      if (!help || !readings.some(r=>r.stage==="inspection") || !readings.some(r=>r.stage==="verification"))
        throw new HomeworkError(409,"没有一致的明确求助证据。");
      const time = new Date(this.store.now()).toISOString();
      this.store.db.prepare("INSERT INTO grading_reviews(id,run_id,question_id,previous_question,reason,created_at) VALUES(?,?,?,?,?,?)")
        .run(randomUUID(),run.id,q.id,JSON.stringify(q),JSON.stringify({actor:"system",reason:"明确求助计入作答并收录为错题"}),time);
      Object.assign(q,help);
      this.checkHelpCoverage(run,source,result);
      this.syncMistake(run,source,q);
      this.store.db.prepare("UPDATE grading_runs SET result=?,updated_at=? WHERE id=?").run(JSON.stringify(GradingResultSchema.parse(result)),time,run.id);
      this.store.db.prepare("INSERT INTO task_completion_versions(date,revision) VALUES(?,1) ON CONFLICT(date) DO UPDATE SET revision=revision+1").run(source.date);
      return true;
    });
  }
  summary(date: string): GradingSummary {
    const summary: GradingSummary = { ...emptyCounts(), enabled: this.store.autoGradingEnabled, pending: 0, failed: 0, pages: 0, finished: 0, incomplete: 0, tasks: {} };
    if (!summary.enabled) return summary;
    for (const run of this.store.db.prepare("SELECT * FROM grading_runs WHERE date=? AND active=1 ORDER BY rowid").all(date) as (GradingRun & { active: number })[]) {
      const source = JSON.parse(run.source) as GradingSource; summary.pages++;
      const counts = emptyCounts(); let pending = 0, failed = 0, incomplete = 0, needsHelp = 0;
      if (run.status === "done" && run.result) {
        summary.finished++;
        const result = GradingResultSchema.parse(JSON.parse(run.result));
        for (const q of gradedAssignmentQuestions(result.questions, source.requirements)) {
          counts[isSignatureRecord(q) ? "feedback" : q.verdict]++;
          if(isHelpQuestion(q))needsHelp++;
        }
        incomplete = result.scopeComplete ? 0 : 1;
      }
      else if (run.status === "failed") failed++; else pending++;
      for (const key of Object.keys(counts) as (keyof typeof counts)[]) summary[key] = (summary[key] ?? 0) + counts[key];
      if(needsHelp)summary.needsHelp=(summary.needsHelp??0)+needsHelp;
      summary.pending += pending; summary.failed += failed; summary.incomplete += incomplete;
      for (const id of source.taskIds) {
        const t = summary.tasks[id] ||= { ...emptyCounts(), pending: 0, failed: 0, incomplete: 0 };
        for (const key of Object.keys(counts) as (keyof typeof counts)[]) t[key] = (t[key] ?? 0) + counts[key];
        if(needsHelp)t.needsHelp=(t.needsHelp??0)+needsHelp;
        if (run.status === "running") t.running = (t.running ?? 0) + 1;
        t.pending += pending; t.failed += failed; t.incomplete += incomplete;
      }
    }
    return summary;
  }
  applyReviewedCompletion(date:string, task:DailyReport["tasks"][number]) {
    const completion=task.writtenCompletion;
    if (completion?.version==="written-v2" && completion.status!=="done" && !task.selfCompletion && !task.schoolCompletion
        && completion.parts.some(p=>p.status==="unclear" || p.status==="blank" || p.status==="needs_help")){
      const runs=this.store.db.prepare(`SELECT r.* FROM grading_runs r WHERE r.date=? AND r.active=1
        AND r.status='done' AND r.result LIKE '%不会%' AND json_extract(r.source,'$.subject')=?
        AND EXISTS(SELECT 1 FROM json_each(r.source,'$.taskIds') WHERE value=?)`).all(date,task.subject,task.id) as GradingRun[];
      const questions=runs.flatMap(run=>{
        if(!task.evidence.some(e=>e.fileId===run.primary_page_id))return [];
        const result=GradingResultSchema.parse(JSON.parse(run.result!));
        return result.questions.filter(q=>q.evidence.some(e=>e.fileId===run.primary_page_id));
      });
      task.writtenCompletion=linkHelpParts(completion,questions,task.coverage==="complete" && !task.missing.length);
    }
    if (!isCorrectionSignTask(task) || task.coverage!=="complete" || task.missing.length ||
        completion?.status!=="unclear" || !completion.parts.some(p=>p.status==="answered" && /签字|签名/.test(p.label))) return;
    const outstanding=completion.parts.filter(p=>p.status!=="answered");
    const [part]=outstanding;
    if(outstanding.length!==1 || part.status!=="unclear" || !/红叉|勾叉|红笔|划改/.test(part.label) ||
        /签字|签名|漏抄|缺页|漏写|未重写|未订正/.test(part.label) ||
        !task.evidence.some(e=>e.fileId===part.evidence.fileId)) return;

    const rows=this.store.db.prepare(`SELECT r.primary_page_id page,r.result,
      (SELECT json_group_array(p.question_id) FROM grading_previews p WHERE p.run_id=r.id AND p.applied=1) reviewedIds
      FROM grading_runs r
      WHERE r.date=? AND r.active=1 AND r.status='done' AND r.primary_page_id=?
      AND json_extract(r.source,'$.subject')=? AND EXISTS(SELECT 1 FROM json_each(r.source,'$.taskIds') WHERE value=?)
`).all(date,part.evidence.fileId,task.subject,task.id);
    const batches=rows.map(r=>({status:"done",primaryPageId:String(r.page),result:GradingResultSchema.parse(JSON.parse(String(r.result)))}));
    const q=reviewedCompletionQuestion(part,batches);
    if(!q || !rows.some(r=>(JSON.parse(String(r.reviewedIds)) as string[]).includes(q.id)))return;
    const issue=part.label.normalize("NFKC").replace(/[\s“”「」]/gu,"");
    const word=q.expectedAnswer.trim();
    const tail=issue.replace(/^(?:第)?\d+(?:项|题|词)?[、.:：]?/u,"");
    if(!word || !tail.startsWith(word) || !/^(?:处|旁|右侧|左侧|的)?(?:红叉|红笔|勾叉|划改)/u.test(tail.slice(word.length)))return;
    task.writtenCompletion={...completion,status:"done",reason:`家长已确认「${q.label}」原答正确，签字已记录，其余项目均已完成。`,
      parts:completion.parts.map(p=>p===part?{...p,status:"answered" as const}:p)};
  }
  archivedPages(date:string) {
    const row=this.store.db.prepare("SELECT report FROM days WHERE date=?").get(date);
    if(!row?.report) return [];
    const {report}=this.selectedScope(JSON.parse(String(row.report)));
    const archived=this.store.db.prepare(`SELECT g.primary_page_id AS pageId FROM grading_runs g
      JOIN pages p ON p.id=g.primary_page_id WHERE g.date=? AND g.active=0 AND g.status='done' AND g.result IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM grading_runs a WHERE a.date=g.date AND a.primary_page_id=g.primary_page_id AND a.active=1)
      AND NOT EXISTS(SELECT 1 FROM homework_page_withdrawals w WHERE w.page_id=g.primary_page_id)
      GROUP BY g.primary_page_id ORDER BY max(g.rowid) DESC`).all(date);
    return archived.flatMap(row=>{
      const task=report?.tasks.find(t=>isWrittenTask(t) && t.evidence.some(e=>e.fileId===row.pageId));
      return task ? [{pageId:String(row.pageId),title:task.title,subject:task.subject}] : [];
    });
  }
  results(date: string, taskId?: string, showFamilyRules=false): { summary: GradingSummary; batches: GradingBatchView[]; archivedPages?:ReturnType<GradingStore["archivedPages"]> } {
    const scope = taskId === undefined ? "" : " AND EXISTS (SELECT 1 FROM json_each(grading_runs.source, '$.taskIds') WHERE value=?)";
    return { ...(showFamilyRules && !taskId ? {archivedPages:this.archivedPages(date)} : {}), summary: this.summary(date), batches: (this.store.db.prepare("SELECT * FROM grading_runs WHERE date=? AND active=1" + scope + " ORDER BY rowid").all(date, ...(taskId === undefined ? [] : [taskId])) as (GradingRun & { primary_page_id: string })[]).map(run => { const source = JSON.parse(run.source) as GradingSource;
      const result = run.result ? GradingResultSchema.parse(JSON.parse(run.result)) : null;
      if (result) result.questions = gradedAssignmentQuestions(result.questions, source.requirements);
      const readings = reviewReadings(this.store.db, run.id, result, true);
      const reviewVersions = Object.fromEntries((result?.questions || []).map(q => [q.id,digest(q)]));
      for (const question of result?.questions || []) {
        if (isSignatureRecord(question)) {
          Object.assign(question, signatureRecord(question));
          if (readings) delete readings[question.id];
          continue;
        }
        const observations = readings?.[question.id];
        if (readings && observations && singleCalculation(question.question) && observations.some(mixedCalculationReading)) {
          readings[question.id] = observations.filter(r => !mixedCalculationReading(r));
          if (question.verdict === "uncertain") {
            question.explanation = "有一次复核混入了其他数值，这一小题的结果还需核对。";
            if (mixedCalculationReading(question)) { question.studentAnswer = ""; question.expectedAnswer = ""; }
          }
        }
      }
      const previews: Record<string, GradePreview> = {};
      for (const row of this.store.db.prepare("SELECT id,question_id,base,payload FROM grading_previews WHERE run_id=? AND applied=0").all(run.id) as {id:string;question_id:string;base:string;payload:string}[]) {
        const q = result?.questions.find(item => item.id === row.question_id);
        if (q && reviewVersions[q.id] === row.base) previews[q.id] = {...(isSignatureRecord(q) ? signatureReview(JSON.parse(row.payload)) : JSON.parse(row.payload)),id:row.id,label:q.label,applied:false};
      }
      const ruleUses = showFamilyRules && result ? new LearnedMemories(this.store).gradingUses(run.id).map(rule=>({
        id:rule.id,trigger:rule.trigger,quote:rule.quote,sourceDate:rule.sourceDate
      })) : [];
      const interrupted = showFamilyRules && run.status === "failed" && !result ? this.interrupted(run.id, source.requirements) : undefined;
      return { ...(interrupted ? {interrupted} : {}), ...(ruleUses.length ? {ruleUses} : {}), taskIds: source.taskIds, rulesChanged: run.status === "done" && this.changedRules(source) !== null, reviewVersions, previews, readings, attempts: run.attempts, retryAllowed: run.status === "failed" && run.attempts < this.retryLimit(run.id), failure: run.status === "done" ? null : this.failure(run.id), id: run.id, subject: source.subject, title: source.title, status: run.status, note: run.note, primaryPageId: run.primary_page_id, result }; }) };
  }
  private interrupted(runId: string, requirements: string[]): InterruptedGrading {
    const cached = this.store.db.prepare("SELECT result FROM analysis_cache WHERE key=? AND json_valid(result)").get(`grade-first:${GRADING_VERSION}:${runId}`);
    const inspection = cached && GradingInspectionSchema.safeParse(JSON.parse(String(cached.result))).data;
    const rows = this.store.db.prepare("SELECT attempt,phase,status,error_code FROM homework_ai_calls WHERE run_id=? ORDER BY id").all(runId) as
      (Omit<InterruptedGrading["calls"][number], "reason"> & {error_code: string})[];
    return {
      questions: gradedAssignmentQuestions(inspection?.questions ?? [], requirements).map(({label, studentAnswer, verdict, explanation}) => ({label, studentAnswer, verdict, explanation})),
      calls: rows.map(({attempt, phase, status, error_code}) => ({attempt, phase, status, reason: status === "failed" ? gradingFailureText(error_code).reason : ""})),
    };
  }
  private failure(runId: string): GradingFailure | null {
    const row = this.store.db.prepare("SELECT code,stage,failed_at,source FROM grading_diagnostics WHERE run_id=?").get(runId) as { code: string; stage: GradingStage; failed_at: string; source: GradingFailure["source"] } | undefined;
    return row ? { code: row.code, stage: row.stage, failedAt: row.failed_at, source: row.source, ...gradingFailureText(row.code) } : null;
  }
  mistakes(subject: string | null, offset = 0, limit = 30, sort: MistakeSort = "newest"): { total: number; items: MistakeView[] } {
    const where = "status='verified'" + (subject ? " AND subject=?" : ""); const args = subject ? [subject] : [];
    const total = (this.store.db.prepare(`SELECT COUNT(*) AS n FROM grading_mistakes WHERE ${where}`).get(...args) as { n: number }).n;
    const ordering: Record<MistakeSort,string> = {
      newest: "last_date DESC", oldest: "(last_date = '') ASC, last_date ASC",
      frequent: "occurrences DESC, last_date DESC", leastFrequent: "occurrences ASC, last_date DESC",
    };
    const rows = this.store.db.prepare(`SELECT *, (SELECT COUNT(*) FROM grading_occurrences WHERE mistake_id=grading_mistakes.id) AS occurrences FROM grading_mistakes WHERE ${where} ORDER BY ${ordering[sort]},id ASC LIMIT ? OFFSET ?`).all(...args, limit, offset) as { id: string; first_date: string; last_date: string; subject: string; title: string; page_id: string; payload: string; occurrences: number }[];
    return { total, items: rows.map(r => ({ id: r.id, date: r.first_date, lastDate: r.last_date, subject: r.subject, title: r.title, pageId: r.page_id, occurrences: r.occurrences, question: JSON.parse(r.payload) })) };
  }
}
