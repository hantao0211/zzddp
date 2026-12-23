import { resolveWorksheet } from "../../domain/numbered-worksheet";
import {usesCorrectionInspection} from "../../domain/submission-policy";
import {isReceiptTask} from "../../domain/submission-policy";
import { HomeworkEssays } from "./essays";
import { HomeworkDayPlanInputSchema, HomeworkWeekdaysSchema, resolveHomeworkDayPlan } from "../../domain/homework-calendar";
import { selectedSubmissionReport } from "./selected-submission";
import { setupWithdrawals } from "./withdraw-page";
import { HomeworkUsageLog } from "./usage";
import type { VerifiedClue } from "./feedback-lessons";
import { CompletionFeedbackStore } from "./completion-feedback";
import { TaskCompletions } from "./task-completions";
import { HomeworkScopes } from "./scopes";
import { PagePreviews } from "./page-previews";
import { inferredReportScope } from "../../domain/inferred-scope";
import { reviewReportConclusion } from "../../domain/review-conclusion";
import { DEFAULT_HOMEWORK_DAILY_CALLS, HomeworkQuotaSettingsSchema, type HomeworkQuota } from "../../domain/homework-quota";
import { currentUploadTarget, readUploadTarget, resolveUploadTarget } from "./upload-target";
import { GradingStore } from "./grading-store";
import { needsWrittenCompletionUpdate } from "../../domain/written-completion";
import { needsReviewTraceUpdate, type ReviewPolicy } from "../../domain/review-policy";
import { effectiveMemo, overlayMemoEdits, sourceHash } from "./memo-context";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DailyReportSchema, ExtractedHomeworkSchema, shanghaiDay, type DailyReport, type HomeworkSnapshot, type UploadInput, type UploadView } from "../../domain/homework";

export class HomeworkError extends Error { constructor(public status: number, message: string) { super(message); } }
export type UploadRow = { id: string; date: string; kind: "memo" | "homework"; created_at: string; status: UploadView["status"]; note: string; result: string | null; subjects: string; ai_ms: number };
export type FileRow = { id: string; upload_id: string; name: string; size: number; sha256: string; partial?: number; stored: number; mime: string | null };
export type PageRow = { id: string; file_id: string; number: number };
export type Job = { id: number; kind: "recognize" | "organize"; upload_id: string | null; date: string; revision: number; attempts: number };
const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
export class HomeworkStore {
  readonly db: DatabaseSync;
  readonly grading: GradingStore;
  readonly feedback: CompletionFeedbackStore;
  readonly completions: TaskCompletions;
  readonly scopes: HomeworkScopes;
  readonly previews: PagePreviews;
  readonly usage: HomeworkUsageLog;
  readonly essays: HomeworkEssays;
  constructor(readonly directory: string, readonly now = Date.now, readonly reviewPolicy: ReviewPolicy | null = null, readonly writtenCompletionEnabled = false, readonly autoGradingEnabled = false) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    for (const part of ["originals", "pages", "incoming"]) mkdirSync(join(directory, part), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(join(directory, "homework.sqlite"));
    const version = (this.db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
    if (version !== 0 && version !== 1) throw new Error("Unsupported homework database version");
    const hasQuotaWaits = !!this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='homework_quota_waits'").get();
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS uploads (id TEXT PRIMARY KEY, fingerprint TEXT UNIQUE NOT NULL, date TEXT NOT NULL, kind TEXT NOT NULL, created_at TEXT NOT NULL, status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', result TEXT, subjects TEXT NOT NULL DEFAULT '[]', ai_ms INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, upload_id TEXT NOT NULL REFERENCES uploads(id), name TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL, stored INTEGER NOT NULL DEFAULT 0, mime TEXT);
      CREATE TABLE IF NOT EXISTS upload_receipts(file_id TEXT PRIMARY KEY,stored_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS pages (id TEXT PRIMARY KEY, file_id TEXT NOT NULL REFERENCES files(id), number INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS days (date TEXT PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 0, report TEXT, status TEXT NOT NULL DEFAULT 'queued', note TEXT NOT NULL DEFAULT '');
      CREATE TABLE IF NOT EXISTS jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, upload_id TEXT, date TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'queued', attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS clarification_drafts (id TEXT PRIMARY KEY, owner TEXT NOT NULL, date TEXT NOT NULL, memo_id TEXT NOT NULL, entry_index INTEGER NOT NULL, revision INTEGER NOT NULL, source_hash TEXT NOT NULL, payload TEXT NOT NULL, expires_at INTEGER NOT NULL, confirmed_id TEXT);
      CREATE TABLE IF NOT EXISTS clarifications (id TEXT PRIMARY KEY, owner TEXT NOT NULL, date TEXT NOT NULL, memo_id TEXT NOT NULL, entry_index INTEGER NOT NULL, source_hash TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL, undone_at TEXT);
      CREATE TABLE IF NOT EXISTS memo_date_confirmations (memo_id TEXT PRIMARY KEY, day TEXT NOT NULL, result_hash TEXT NOT NULL, actor TEXT NOT NULL, confirmed_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS clarification_memo ON clarifications(memo_id,entry_index);
      CREATE TABLE IF NOT EXISTS learned_memories (id TEXT PRIMARY KEY, kind TEXT NOT NULL, trigger_text TEXT NOT NULL, trigger_key TEXT NOT NULL, subject TEXT, summary TEXT NOT NULL, source_quote TEXT NOT NULL, source_date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', replaces_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS learned_memory_status ON learned_memories(status,kind,trigger_key);
      CREATE TABLE IF NOT EXISTS upload_targets (upload_id TEXT PRIMARY KEY REFERENCES uploads(id), payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS analysis_cache (key TEXT PRIMARY KEY, result TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS homework_quota_waits (job_id INTEGER PRIMARY KEY REFERENCES jobs(id));
      CREATE TABLE IF NOT EXISTS homework_quota (id INTEGER PRIMARY KEY CHECK(id=1), daily_calls INTEGER NOT NULL CHECK(daily_calls BETWEEN 1 AND 5000), updated_by TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS homework_calendar_settings (id INTEGER PRIMARY KEY CHECK(id=1), weekdays TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS homework_day_plans (date TEXT PRIMARY KEY, no_homework INTEGER NOT NULL CHECK(no_homework IN (0,1)), updated_by TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS budget (day TEXT PRIMARY KEY, calls INTEGER NOT NULL DEFAULT 0, batches INTEGER NOT NULL DEFAULT 0, bytes INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS jobs_queue ON jobs(status,next_at,id); CREATE INDEX IF NOT EXISTS uploads_date ON uploads(date);
      PRAGMA user_version=1;`);
    this.usage = new HomeworkUsageLog(this);
    this.essays = new HomeworkEssays(this);
    setupWithdrawals(this.db);
    this.grading = new GradingStore(this);
    this.feedback = new CompletionFeedbackStore(this);
    this.completions = new TaskCompletions(this);
    this.scopes = new HomeworkScopes(this);
    this.previews = new PagePreviews(directory);
    // Restart recovers interrupted work, without erasing attempts, quotas or originals.
    this.db.exec("UPDATE jobs SET status='queued' WHERE status='running'; UPDATE uploads SET status='queued', note='后台已恢复，等待继续整理。' WHERE status IN ('converting','recognizing');");
    if (!hasQuotaWaits) this.db.prepare("INSERT OR IGNORE INTO homework_quota_waits(job_id) SELECT id FROM jobs WHERE status='queued' AND next_at%86400000=57600000 AND (date IN (SELECT date FROM days WHERE note=?) OR upload_id IN (SELECT id FROM uploads WHERE note=?))").run("今天的AI整理限额已到，原件已保存，明天自动继续。", "今天的AI整理限额已到，原件已保存，明天自动继续。");
    this.resumeQuotaWork();
  }
  transaction<T>(fn: () => T): T { this.db.exec("BEGIN IMMEDIATE"); try { const result = fn(); this.db.exec("COMMIT"); return result; } catch (e) { this.db.exec("ROLLBACK"); throw e; } }
  upload(id: string) { return this.db.prepare("SELECT * FROM submitted_uploads WHERE id=?").get(id) as UploadRow | undefined; }
  files(id: string) { return this.db.prepare("SELECT * FROM submitted_files WHERE upload_id=? ORDER BY sort_order").all(id) as FileRow[]; }
  file(id: string) { return this.db.prepare("SELECT * FROM submitted_files WHERE id=?").get(id) as FileRow | undefined; }
  pages(fileId: string) { return this.db.prepare("SELECT * FROM submitted_pages WHERE file_id=? ORDER BY number").all(fileId) as PageRow[]; }
  page(id: string) { return this.db.prepare("SELECT * FROM submitted_pages WHERE id=?").get(id) as PageRow | undefined; }
  view(id: string): UploadView {
    const u = this.upload(id); if (!u) throw new HomeworkError(404, "没有找到这份资料。");
    const scopeSource = u.kind === "homework" ? this.scopes.sourceForUpload(u) : undefined;
    const result = u.result ? u.kind === "memo" ? effectiveMemo(this, u).result : JSON.parse(u.result) : null;
    const issues: UploadView["issues"] = result ? u.kind === "memo" ? result.uncertainties.map((message: string) => ({ pageId: null, message })) : result.pages.flatMap((p: { fileId: string; readable: boolean; subject: string | null; uncertainties: string[] }) => [...(!p.readable ? ["这一页关键内容看不清，请对准整页补拍。"] : []), ...(!p.subject ? ["这一页暂不能确定科目。"] : []), ...p.uncertainties].map((message) => ({ pageId: p.fileId, message }))) : [];
    return { scopeSource, resolvedTaskId: resolveUploadTarget(this,u.id)?.taskId ?? null, ...(readUploadTarget(this, u.id) ? { target: readUploadTarget(this, u.id) } : {}), id: u.id, date: u.date, kind: u.kind, createdAt: u.created_at, status: u.status, note: u.status === "processed" ? u.note.replace("正在对照已上传作业", "可在当天作业查看查缺结果").replace("正在对照当天备忘录查缺", "可在当天作业查看查缺结果") : u.note, subjects: JSON.parse(u.subjects), aiMs: u.ai_ms, issues, files: this.files(id).map((f) => ({ id: f.id, name: f.name, size: f.size, stored: !!f.stored, storedAt: (this.db.prepare("SELECT stored_at FROM upload_receipts WHERE file_id=?").get(f.id) as {stored_at:string}|undefined)?.stored_at, ...(f.partial ? {partial:true} : {}), pages: this.pages(f.id).map((p) => ({ id: p.id, number: p.number })) })) };
  }
  begin(input: UploadInput) {
    if (input.targetTaskId && input.kind !== "homework") throw new HomeworkError(400, "备忘录不能指定作业。");
    const target = input.targetTaskId ? currentUploadTarget(this, input.date, input.targetTaskId) : null;
    const tasks = target ? this.snapshot(input.date).report?.tasks || [] : [];
    const shown = tasks.find(t => t.id === input.targetTaskId);
    if (input.targetTaskId && (!target || !shown || shown.subject !== target.subject || shown.title !== target.title || shown.requirement !== target.requirement)) throw new HomeworkError(409, "作业清单已更新，请刷新后从对应作业上传。照片尚未提交。");
    if (target && shown?.evidence.length) {
      const otherPages = new Set(tasks.filter(t => t.id !== shown.id).flatMap(t => t.evidence.map(e => e.fileId)));
      target.priorPageIds = [...new Set(shown.evidence.map(e => e.fileId))].filter(id => !otherPages.has(id));
    }
    const fingerprint = hash({ date: input.date, kind: input.kind, files: input.files.map(({ size, sha256 }) => ({ size, sha256 })) });
    const old = this.db.prepare("SELECT id FROM uploads WHERE fingerprint=?").get(fingerprint) as { id: string } | undefined;
    if (old) {
      if (target || input.scope) this.transaction(() => {
        const upload = this.upload(old.id)!;
        if (target) {
          const saved = readUploadTarget(this, old.id);
          if (saved && (saved.memoId !== target.memoId || saved.entryIndex !== target.entryIndex || saved.sourceHash !== target.sourceHash)) throw new HomeworkError(409, "这批照片已交给另一项作业，不能重复归到本项。请检查所选照片。");
          if (!saved) {
            this.db.prepare("INSERT INTO upload_targets(upload_id,payload) VALUES(?,?)").run(old.id, JSON.stringify(target));
            if (upload.status !== "uploading") this.bump(input.date);
          }
        }
        if (input.scope) this.scopes.confirmNewUpload(upload, input.scope);
      });
      return this.view(old.id);
    }
    return this.transaction(() => {
      const size = input.files.reduce((n, f) => n + f.size, 0);
      const day = shanghaiDay(this.now()); this.db.prepare("INSERT OR IGNORE INTO budget(day) VALUES(?)").run(day);
      const budget = this.db.prepare("SELECT * FROM budget WHERE day=?").get(day) as { batches: number; bytes: number };
      const total = this.db.prepare("SELECT COALESCE(SUM(size),0) AS bytes FROM files").get() as { bytes: number };
      if (budget.batches >= 40 || budget.bytes + size > 200 * 1024 * 1024) throw new HomeworkError(429, "今天的上传限额已用完，明天可以继续。已保存资料不受影响。");
      if (total.bytes + size > 5 * 1024 ** 3) throw new HomeworkError(507, "家庭存储空间需要扩容，请联系家长。已有资料仍保留。");
      this.db.prepare("UPDATE budget SET batches=batches+1, bytes=bytes+? WHERE day=?").run(size, day);
      const id = randomUUID();
      this.db.prepare("INSERT INTO uploads(id,fingerprint,date,kind,created_at,status) VALUES(?,?,?,?,?,'uploading')").run(id, fingerprint, input.date, input.kind, new Date(this.now()).toISOString());
      if (target) this.db.prepare("INSERT INTO upload_targets(upload_id,payload) VALUES(?,?)").run(id, JSON.stringify(target));
      if (input.kind === "memo") this.scopes.markNewMemo(id);
      else this.scopes.confirmNewUpload(this.upload(id)!, input.scope);
      for (const f of input.files) this.db.prepare("INSERT INTO files(id,upload_id,name,size,sha256) VALUES(?,?,?,?,?)").run(randomUUID(), id, f.name, f.size, f.sha256);
      return this.view(id);
    });
  }
  stored(id: string, mime: string) { this.transaction(()=>{ const file=this.db.prepare("SELECT stored FROM files WHERE id=?").get(id); if(!file)return; if(!file.stored)this.db.prepare("INSERT OR IGNORE INTO upload_receipts VALUES(?,?)").run(id,new Date(this.now()).toISOString()); this.db.prepare("UPDATE files SET stored=1,mime=? WHERE id=?").run(mime, id); }); }
  bump(date: string) {
    this.db.prepare("INSERT INTO days(date,revision,status,note) VALUES(?,1,'queued','正在整理当天资料。') ON CONFLICT(date) DO UPDATE SET revision=revision+1,status='queued',note='正在整理当天资料。'").run(date);
    const revision = this.revision(date);
    this.db.prepare("UPDATE jobs SET status='done' WHERE date=? AND kind='organize' AND status='queued' AND revision<?").run(date,revision);
    this.db.prepare("INSERT OR IGNORE INTO jobs(key,kind,date,revision) VALUES(?,'organize',?,?)").run(`day:${date}:${revision}`, date, revision);
  }
  revision(date: string) { return (this.db.prepare("SELECT revision FROM days WHERE date=?").get(date) as { revision: number } | undefined)?.revision || 0; }
  finalize(id: string) {
    return this.transaction(() => {
      const u = this.upload(id); if (!u) throw new HomeworkError(404, "资料不存在。");
      if (u.status !== "uploading") return this.view(id);
      if (this.files(id).some((f) => !f.stored)) throw new HomeworkError(409, "还有文件没有上传成功，请重新上传这批资料以继续。");
      this.db.prepare("UPDATE uploads SET status='queued',note='原件已保存，等待AI整理。' WHERE id=?").run(id);
      this.db.prepare("INSERT OR IGNORE INTO jobs(key,kind,upload_id,date) VALUES(?,'recognize',?,?)").run(`upload:${id}`, id, u.date);
      this.bump(u.date); return this.view(id);
    });
  }
  setStatus(id: string, status: UploadView["status"], note: string) { this.db.prepare("UPDATE uploads SET status=?,note=? WHERE id=?").run(status, note, id); }
  setPages(fileId: string, pages: PageRow[]) {
    this.transaction(() => { this.db.prepare("DELETE FROM pages WHERE file_id=?").run(fileId); for (const p of pages) this.db.prepare("INSERT INTO pages(id,file_id,number) VALUES(?,?,?)").run(p.id, fileId, p.number); });
  }
  recognized(job: Job, result: unknown, subjects: string[], needsRescan: boolean, aiMs: number, note: string) {
    this.transaction(() => {
      if (this.db.prepare("SELECT 1 FROM homework_page_withdrawals WHERE upload_id=?").get(job.upload_id!)) {
        if (!this.upload(job.upload_id!)) { this.done(job); return; }
        const pages = (result as import("../../domain/homework").ExtractedHomework).pages.filter(p => this.page(p.fileId));
        result = { pages };
        subjects = [...new Set(pages.flatMap(p => p.subject ? [p.subject] : []))];
        needsRescan = pages.some(p => !p.readable || !p.subject);
      }
      this.db.prepare("UPDATE uploads SET status=?,result=?,subjects=?,ai_ms=ai_ms+?,note=? WHERE id=?").run(needsRescan ? "needs_rescan" : "processed", JSON.stringify(result), JSON.stringify(subjects), aiMs, note, job.upload_id!);
      this.done(job); this.bump(job.date);
    });
  }
  uploads(date: string) { return this.db.prepare("SELECT * FROM submitted_uploads WHERE date=? AND status!='uploading' ORDER BY created_at,sort_order").all(date) as UploadRow[]; }
  busy(date: string) { return !!this.db.prepare("SELECT id FROM jobs WHERE date=? AND kind='recognize' AND status IN ('queued','running') LIMIT 1").get(date); }
  claim(): Job | undefined {
    return this.transaction(() => {
      this.db.exec("UPDATE jobs SET status='done' WHERE kind='organize' AND status='queued' AND revision < (SELECT revision FROM days WHERE days.date=jobs.date)");
      const job = this.db.prepare("SELECT j.* FROM jobs j WHERE j.status='queued' AND j.next_at<=? AND (j.kind='recognize' OR NOT EXISTS (SELECT 1 FROM jobs busy WHERE busy.date=j.date AND busy.status IN ('queued','running') AND (busy.kind='recognize' OR (busy.kind='organize' AND busy.status='running')))) ORDER BY CASE j.kind WHEN 'recognize' THEN 0 ELSE 1 END,j.id LIMIT 1").get(this.now()) as Job | undefined;
      if (!job) return;
      this.db.prepare("UPDATE jobs SET status='running', attempts=attempts+1 WHERE id=?").run(job.id);
      this.db.prepare("DELETE FROM homework_quota_waits WHERE job_id=?").run(job.id);
      return { ...job, attempts: job.attempts + 1 };
    });
  }
  done(job: Job) { this.db.prepare("UPDATE jobs SET status='done' WHERE id=?").run(job.id); }
  publish(job: Job, report: DailyReport | null, status: string, note: string, learning?: ReadonlyMap<string, VerifiedClue[]>) {
    this.transaction(() => {
      if (this.revision(job.date) === job.revision) this.db.prepare("UPDATE days SET report=?,status=?,note=? WHERE date=?").run(report ? JSON.stringify(DailyReportSchema.parse(report)) : null, status, note, job.date);
      if (this.revision(job.date) === job.revision) {
        if (learning?.size) for (const task of report?.tasks || []) {
          const id = task.reviewedFeedbackId;
          const clues = id && learning.get(id);
          if (!id || !clues) continue;
          const token = this.feedback.token(job.date,task);
          if (this.feedback.latest(token)?.id === id) this.feedback.lessons.record(job.date,task,token,id,clues);
        }
        this.grading.queueDay(job.date, report);
      }
      this.done(job);
    });
  }
  dailyCallLimit() {
    const row = this.db.prepare("SELECT daily_calls FROM homework_quota WHERE id=1").get() as { daily_calls: number } | undefined;
    return row ? HomeworkQuotaSettingsSchema.parse({ dailyCalls: row.daily_calls }).dailyCalls : DEFAULT_HOMEWORK_DAILY_CALLS;
  }
  quota(): HomeworkQuota {
    const day = shanghaiDay(this.now());
    const usage = this.db.prepare("SELECT calls FROM budget WHERE day=?").get(day) as { calls: number } | undefined;
    return { day, calls: usage?.calls || 0, limit: this.dailyCallLimit() };
  }
  setQuota(value: unknown, actor: string) {
    const settings = HomeworkQuotaSettingsSchema.parse(value);
    return this.transaction(() => {
      this.db.prepare("INSERT INTO homework_quota(id,daily_calls,updated_by,updated_at) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET daily_calls=excluded.daily_calls,updated_by=excluded.updated_by,updated_at=excluded.updated_at").run(settings.dailyCalls, actor, new Date(this.now()).toISOString());
      this.resumeQuotaWork();
      return this.quota();
    });
  }
  private resumeQuotaWork() {
    const quota = this.quota();
    if (quota.calls >= quota.limit) return;
    // Wake quota waits only. Network backoff and exhausted failure retries remain intact.
    const reason = "今天的AI整理限额已到，原件已保存，明天自动继续。";
    this.db.prepare("UPDATE jobs SET next_at=0 WHERE status='queued' AND id IN (SELECT job_id FROM homework_quota_waits)").run();
    this.db.prepare("UPDATE uploads SET status='queued',note='额度已可用，等待继续整理。' WHERE status='retrying' AND note=? AND id IN (SELECT upload_id FROM jobs WHERE status='queued' AND next_at=0)").run(reason);
    this.db.prepare("UPDATE days SET status='queued',note='额度已可用，正在继续整理。' WHERE status='retrying' AND note=? AND date IN (SELECT date FROM jobs WHERE status='queued' AND next_at=0)").run(reason);
    this.db.prepare("DELETE FROM homework_quota_waits WHERE job_id IN (SELECT id FROM jobs WHERE status!='queued' OR next_at=0)").run();
    this.db.prepare("UPDATE grading_runs SET next_at=0,note='' WHERE active=1 AND status='queued' AND note='今天的AI额度已用完，批改会在明天继续，原件已保存。'").run();
  }
  reserve() {
    const day = shanghaiDay(this.now()); this.db.prepare("INSERT OR IGNORE INTO budget(day) VALUES(?)").run(day);
    const usage = this.db.prepare("SELECT calls FROM budget WHERE day=?").get(day) as { calls: number };
    if (usage.calls >= this.dailyCallLimit()) throw new HomeworkError(429, "今天的AI整理限额已到，原件已保存，明天自动继续。");
    this.db.prepare("UPDATE budget SET calls=calls+1 WHERE day=?").run(day);
  }
  fail(job: Job, note: string, retry: boolean, budget = false, attemptLimit = 3) {
    this.transaction(() => {
      if (job.upload_id && !this.upload(job.upload_id)) { this.done(job); return; }
      if (budget) this.db.prepare("INSERT OR IGNORE INTO homework_quota_waits(job_id) VALUES(?)").run(job.id);
      else this.db.prepare("DELETE FROM homework_quota_waits WHERE job_id=?").run(job.id);
      const again = budget || (retry && job.attempts < attemptLimit);
      const nextAt = budget ? new Date(shanghaiDay(this.now()) + "T00:00:00+08:00").getTime() + 86400_000 : this.now() + (job.attempts === 1 ? 15000 : 60000);
      this.db.prepare("UPDATE jobs SET status=?,next_at=?,attempts=? WHERE id=?").run(again ? "queued" : "failed", nextAt, budget ? Math.max(0, job.attempts - 1) : job.attempts, job.id);
      if (!again && retry) note = "识别暂未完成，原件已保存。可重试处理，无需重复上传。";
      if (job.upload_id) this.setStatus(job.upload_id, again ? "retrying" : "failed", note);
      this.db.prepare("UPDATE days SET status=?,note=? WHERE date=?").run(again ? "retrying" : "failed", note, job.date);
    });
  }
  retry(id: string) {
    return this.transaction(() => {
      const u = this.upload(id); if (!u) throw new HomeworkError(404, "资料不存在。");
      if (u.status !== "failed") throw new HomeworkError(409, "这份资料正在处理或已经整理，无需重复提交。");
      const job = this.db.prepare("SELECT id,attempts FROM jobs WHERE upload_id=? AND kind='recognize'").get(id) as { id:number; attempts: number } | undefined;
      if (!job) throw new HomeworkError(409,"未找到处理记录，请刷新后重试。");
      if (job.attempts >= 6) throw new HomeworkError(429, "这份资料已多次处理失败，原件仍在。请先检查模型服务或联系维护，不必重复上传。");
      // A user action starts one fresh recovery round. Automatic retries retain
      // this revision, so the alternate provider is never retried in a loop.
      this.db.prepare("UPDATE jobs SET status='queued',next_at=0,revision=revision+1 WHERE id=?").run(job.id);
      this.setStatus(id, "queued", "已重新排队，继续处理已保存的原件，无需再次上传。");
    });
  }
  confirmMemoDate(id:string,date:string,revision:number,detected:string,actor:string) {
    this.transaction(()=>{
      const memo=this.uploads(date).filter(u=>u.kind==="memo").at(-1);
      if(!memo?.result || memo.id!==id || this.revision(date)!==revision || this.busy(date))
        throw new HomeworkError(409,"备忘录已更新，请刷新后核对日期。");
      const {original,result,excludedIndices}=effectiveMemo(this,memo);
      if(!result.date || result.date===date || result.date!==detected)
        throw new HomeworkError(409,"日期已更新，请刷新后核对。");
      this.db.prepare("INSERT OR REPLACE INTO memo_date_confirmations VALUES(?,?,?,?,?)")
        .run(id,date,sourceHash(original),actor,new Date(this.now()).toISOString());
      const uncertain=!result.readable||!result.assignments.length||result.assignments.some((a,i)=>!excludedIndices.has(i)&&!a.subject);
      this.setStatus(id,uncertain?"needs_rescan":"processed",`家长确认按 ${date} 使用备忘录。`+(uncertain?"部分内容仍需核对。":""));
      this.bump(date);
    });
  }
  changeDate(id: string, date: string) {
    const u = this.upload(id); if (!u) throw new HomeworkError(404, "资料不存在。");
    if (["queued", "converting", "recognizing", "retrying", "uploading"].includes(u.status)) throw new HomeworkError(409, "请等待当前上传或整理结束后再调整日期。");
    if (u.date === date) return;
    this.transaction(() => {
      // A recognized memo keeps its literal date; correcting the selected date needs no new vision call.
      const fingerprint = this.db.prepare("SELECT 1 FROM homework_page_withdrawals WHERE upload_id=?").get(id) ? id : hash({ date, kind: u.kind, files: this.files(id).map(({ size, sha256 }) => ({ size, sha256 })) });
      if (this.db.prepare("SELECT id FROM uploads WHERE fingerprint=? AND id!=?").get(fingerprint, id)) throw new HomeworkError(409, "目标日期已有相同资料，无需重复迁移。");
      this.db.prepare("UPDATE uploads SET date=?,fingerprint=? WHERE id=?").run(date, fingerprint, id);
      this.db.prepare("DELETE FROM memo_date_confirmations WHERE memo_id=?").run(id);
      this.db.prepare("UPDATE jobs SET date=? WHERE upload_id=?").run(date, id);
      if (u.kind === "memo" && u.result) {
        const r = effectiveMemo(this, this.upload(id)!).result;
        const uncertain = !r.readable || !r.assignments.length || r.assignments.some((a: { subject: string | null }) => !a.subject) || (r.date && r.date !== date);
        this.setStatus(id, uncertain ? "needs_rescan" : "processed", uncertain ? "日期已调整，部分备忘录内容仍需补拍或检查日期。" : "日期已调整，正在重新对照当天资料。");
      }
      this.bump(u.date); this.bump(date);
    });
  }
  completionRecheck(jobId:number) {
    const row=this.db.prepare("SELECT key FROM jobs WHERE id=?").get(jobId) as {key:string}|undefined;
    if(!row?.key.startsWith("completion-recheck:"))return;
    let value;
    try{value=JSON.parse(row.key.slice(row.key.indexOf("{")));}catch{throw new HomeworkError(409,"单项核对请求已失效，请重新打开作业。");}
    if(typeof value.taskId!=="string"||typeof value.token!=="string"||!/^[a-f0-9]{64}$/.test(value.token)||typeof value.previousStatus!=="string"||typeof value.previousNote!=="string")throw new HomeworkError(409,"单项核对请求不完整，请重新打开作业。");
    return value as {taskId:string;token:string;previousStatus:string;previousNote:string};
  }
  retryCompletion(date:string,taskId:string,token:string) {
    return this.transaction(()=>{
      const snapshot=this.snapshot(date),task=snapshot.report?.tasks.find(t=>t.id===taskId);
      if(snapshot.pending)throw new HomeworkError(409,"资料正在处理，请稍后再核对这一项。");
      if(!task||!(isReceiptTask(task)||this.writtenCompletionEnabled&&usesCorrectionInspection(task))||!task.evidence.length||snapshot.memoEdits?.includes(task.id)||this.feedback.token(date,task)!==token)throw new HomeworkError(409,"作业或照片已更新，请重新打开后核对。");
      this.queueCompletionRecheck(date,taskId,token,snapshot.status,snapshot.note);
    });
  }
  // Called inside the source-validated request/feedback transaction.
  queueCompletionRecheck(date:string,taskId:string,token:string,previousStatus:string,previousNote:string) {
    const request={taskId,token,previousStatus,previousNote};
    this.bump(date);const revision=this.revision(date);
    const queued=this.db.prepare("UPDATE jobs SET key=? WHERE date=? AND revision=? AND key=? AND status='queued'").run(`completion-recheck:${date}:${revision}:`+JSON.stringify(request),date,revision,`day:${date}:${revision}`);
    if(Number(queued.changes)!==1)throw new HomeworkError(503,"单项核对暂未排队，请重试。");
    this.db.prepare("UPDATE days SET note=? WHERE date=?").run("正在核对这一项的完成情况，其他作业保留原结果。",date);
  }
  publishCompletion(job:Job,task:DailyReport["tasks"][number],request:NonNullable<ReturnType<HomeworkStore["completionRecheck"]>>,learning:ReadonlyMap<string,VerifiedClue[]>) {
    this.transaction(()=>{
      if(job.revision!==this.revision(job.date)){this.done(job);return;}
      const current=this.snapshot(job.date).report?.tasks.find(t=>t.id===request.taskId);
      if(!current||this.feedback.token(job.date,current)!==request.token)throw new HomeworkError(409,"作业范围已变化，本次结果未覆盖新资料。");
      const row=this.db.prepare("SELECT report FROM days WHERE date=?").get(job.date) as {report:string};
      const report=DailyReportSchema.parse(JSON.parse(row.report));
      report.tasks=report.tasks.map(t=>t.id===task.id?{...t,writtenCompletion:task.writtenCompletion,reviewedFeedbackId:task.reviewedFeedbackId,feedbackFinding:task.feedbackFinding,referencedChecks:task.referencedChecks}:t);
      this.db.prepare("UPDATE days SET report=?,status=?,note=? WHERE date=?").run(JSON.stringify(report),request.previousStatus,request.previousStatus==="processed"?"已核对这一项的完成情况，其他作业与批改结果保留。":request.previousNote,job.date);
      const id=task.reviewedFeedbackId,clues=id&&learning.get(id);
      if(id&&clues&&this.feedback.latest(request.token)?.id===id)this.feedback.lessons.record(job.date,task,request.token,id,clues);
      this.done(job);
    });
  }
  retryDay(date: string) {
    this.transaction(() => {
      const snapshot = this.snapshot(date);
      if (snapshot.pending) throw new HomeworkError(409, "AI正在整理，无需重复操作。");
      const outdated = snapshot.report?.tasks.some((task) => needsReviewTraceUpdate(task, this.reviewPolicy) || needsWrittenCompletionUpdate(task, this.writtenCompletionEnabled));
      if (snapshot.status !== "failed" && !outdated) throw new HomeworkError(409, "当天资料已按当前规则整理，无需重复操作。");
      this.bump(date);
    });
  }
  dayPlan(date: string) {
    const settings = this.db.prepare("SELECT weekdays FROM homework_calendar_settings WHERE id=1").get() as { weekdays: string } | undefined;
    const weekdays = settings ? HomeworkWeekdaysSchema.parse(JSON.parse(settings.weekdays)) : [1];
    const saved = this.db.prepare("SELECT no_homework FROM homework_day_plans WHERE date=?").get(date) as { no_homework: number } | undefined;
    const hasWork = !!this.db.prepare("SELECT id FROM submitted_uploads WHERE date=? LIMIT 1").get(date)
      || !!this.db.prepare("SELECT date FROM days WHERE date=? AND report IS NOT NULL").get(date);
    return resolveHomeworkDayPlan(date, weekdays, saved ? !!saved.no_homework : null, hasWork);
  }
  setDayPlan(value: unknown, actor: string) {
    const parsed = HomeworkDayPlanInputSchema.safeParse(value);
    if (!parsed.success) throw new HomeworkError(400, "请选择有效日期和无作业日安排。");
    const plan = parsed.data;
    return this.transaction(() => {
      if (plan.noHomework === true && this.dayPlan(plan.date).hasWork) throw new HomeworkError(409, "这一天已有作业资料，继续显示作业进展；每周无作业日安排仍可修改。");
      const updatedAt = new Date(this.now()).toISOString();
      if (plan.weekdays !== undefined) this.db.prepare("INSERT INTO homework_calendar_settings(id,weekdays,updated_by,updated_at) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET weekdays=excluded.weekdays,updated_by=excluded.updated_by,updated_at=excluded.updated_at").run(JSON.stringify(plan.weekdays), actor, updatedAt);
      if (plan.noHomework === null) this.db.prepare("DELETE FROM homework_day_plans WHERE date=?").run(plan.date);
      else if (plan.noHomework !== undefined) this.db.prepare("INSERT INTO homework_day_plans(date,no_homework,updated_by,updated_at) VALUES(?,?,?,?) ON CONFLICT(date) DO UPDATE SET no_homework=excluded.no_homework,updated_by=excluded.updated_by,updated_at=excluded.updated_at").run(plan.date, Number(plan.noHomework), actor, updatedAt);
      return this.dayPlan(plan.date);
    });
  }
  snapshot(date: string): HomeworkSnapshot {
    const day = this.db.prepare("SELECT * FROM days WHERE date=?").get(date) as { status: string; note: string; report: string | null } | undefined;
    const all = this.db.prepare("SELECT id FROM submitted_uploads WHERE date=? ORDER BY created_at DESC,sort_order DESC").all(date) as { id: string }[];
    const dates = (this.db.prepare("SELECT date FROM submitted_uploads UNION SELECT date FROM homework_day_plans ORDER BY date DESC").all() as { date: string }[]).map((r) => r.date);
    const pending = !!this.db.prepare("SELECT id FROM jobs WHERE date=? AND status IN ('queued','running') AND (kind='recognize' OR revision=(SELECT revision FROM days WHERE date=jobs.date)) LIMIT 1").get(date);
    let report = day?.report ? reviewReportConclusion(DailyReportSchema.parse(JSON.parse(day.report)), this.reviewPolicy) : null;
    if (report) {
      report.tasks = report.tasks.map(resolveWorksheet);
      const pages = this.uploads(date).filter(u=>u.kind==="homework" && u.result).flatMap(u=>ExtractedHomeworkSchema.parse(JSON.parse(u.result!)).pages).filter(p=>{const file=this.file(this.page(p.fileId)?.file_id||"");const owner=file?this.upload(file.upload_id):undefined;return !!file?.stored&&owner?.kind==="homework"&&owner.date===date;});
      report=inferredReportScope(selectedSubmissionReport(this,report),pages);
    }
    const memo = report?.memoId ? this.upload(report.memoId) : undefined;
    const latest=this.uploads(date).filter(u=>u.kind==="memo").at(-1);
    const memoEdits = report && memo?.result && latest?.id === memo.id ? overlayMemoEdits(this, memo, report) : [];
    let memoCheck:HomeworkSnapshot["memoCheck"];
    if(latest?.result&&!pending&&!report?.tasks.length){
      const {result,excludedIndices}=effectiveMemo(this,latest);
      const conflict=result.date&&result.date!==date?result.date:undefined;
      const total=result.assignments.length,removed=excludedIndices.size;
      if(conflict||(total&&total===removed)) memoCheck={uploadId:latest.id,revision:this.revision(date),conflict,total,removed};
    }
    if (report) report.tasks = report.tasks.map(task => this.completions.view(date, task));
    const pendingUploads=pending?all.map(u=>this.upload(u.id)!).filter(u=>{
      const active=["queued","converting","recognizing","retrying"].includes(u.status);
      const unorganized=!!u.result&&(report?.organizedUploadIds?!report.organizedUploadIds.includes(u.id):!report?.updatedAt||u.created_at>report.updatedAt);
      return active||unorganized;
    }):[];
    const scoped=pendingUploads.filter(u=>u.kind==="homework").map(u=>({upload:u,target:resolveUploadTarget(this,u.id)}));
    const processing=pending?{taskIds:[...new Set(scoped.flatMap(s=>s.target?[s.target.taskId]:[]))],memo:pendingUploads.some(u=>u.kind==="memo"),subjects:[...new Set(scoped.filter(s=>!s.target).flatMap(s=>JSON.parse(s.upload.subjects)))],unclassified:scoped.some(s=>!s.target&&(!s.upload.result||!JSON.parse(s.upload.subjects).length)),retrying:day?.status==="retrying"}:undefined;
    if(processing){const focused=this.db.prepare("SELECT id FROM jobs WHERE date=? AND revision=? AND status IN ('queued','running') AND key LIKE 'completion-recheck:%' ORDER BY id DESC LIMIT 1").get(date,this.revision(date)) as {id:number}|undefined;const request=focused&&this.completionRecheck(focused.id);if(request)processing.taskIds=[request.taskId];}
    const taskScopeSources = report ? Object.fromEntries(this.scopes.tasks(date, report.tasks)) : undefined;
    const completionFeedback: NonNullable<HomeworkSnapshot["completionFeedback"]> = {};
    for (const task of report?.tasks || []) {
      if (memoEdits.includes(task.id)) continue;
      const feedback = this.feedback.view(date, task, pending);
      if (feedback) completionFeedback[task.id] = feedback;
      if (!pending && feedback?.latest?.status!=="confirmed") this.grading.applyReviewedCompletion(date,task);
    }
    return { date, ...(memoCheck?{memoCheck}:{}), completionFeedback, dayPlan: this.dayPlan(date), processing, taskScopeSources, ...(memoEdits.length ? { memoEdits } : {}), grading: this.grading.summary(date), writtenCompletionEnabled: this.writtenCompletionEnabled, reviewPolicy: this.reviewPolicy, status: day?.status || "empty", note: day?.note || "先上传当天的作业备忘录，再把作业照片交给AI整理。", report, uploads: all.map((u) => this.view(u.id)), dates, quota: this.quota(), pending };
  }
  close() { this.db.close(); }
}
