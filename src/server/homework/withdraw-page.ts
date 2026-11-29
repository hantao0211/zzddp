import type { DatabaseSync } from "node:sqlite";
import type { DailyReport, ExtractedHomework } from "../../domain/homework";
import { HomeworkError, type HomeworkStore } from "./store";

export function setupWithdrawals(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS homework_page_withdrawals (
      page_id TEXT PRIMARY KEY, file_id TEXT NOT NULL, upload_id TEXT NOT NULL,
      date TEXT NOT NULL, actor TEXT NOT NULL, withdrawn_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS homework_withdrawal_file ON homework_page_withdrawals(file_id);
    CREATE INDEX IF NOT EXISTS homework_withdrawal_upload ON homework_page_withdrawals(upload_id);
    CREATE INDEX IF NOT EXISTS homework_pages_by_file ON pages(file_id);
    CREATE INDEX IF NOT EXISTS homework_files_by_upload ON files(upload_id);
    CREATE VIEW IF NOT EXISTS submitted_pages AS SELECT p.* FROM pages p
      WHERE NOT EXISTS (SELECT 1 FROM homework_page_withdrawals w WHERE w.page_id=p.id);
    CREATE VIEW IF NOT EXISTS submitted_files AS SELECT f.*, f.rowid AS sort_order,
      EXISTS (SELECT 1 FROM homework_page_withdrawals w WHERE w.file_id=f.id) AS partial
      FROM files f WHERE NOT EXISTS (SELECT 1 FROM homework_page_withdrawals w WHERE w.file_id=f.id)
      OR EXISTS (SELECT 1 FROM submitted_pages p WHERE p.file_id=f.id);
    CREATE VIEW IF NOT EXISTS submitted_uploads AS SELECT u.*, u.rowid AS sort_order FROM uploads u
      WHERE NOT EXISTS (SELECT 1 FROM homework_page_withdrawals w WHERE w.upload_id=u.id)
      OR EXISTS (SELECT 1 FROM submitted_files f WHERE f.upload_id=u.id);
  `);
}

export function withdrawHomeworkPage(store: HomeworkStore, id: string, date: string, actor: string) {
  store.transaction(() => {
    const db = store.db;
    if (db.prepare("SELECT 1 FROM homework_page_withdrawals WHERE page_id=? AND date=?").get(id,date)) return;
    const page = store.page(id);
    const file = page && store.file(page.file_id);
    const upload = file && store.upload(file.upload_id);
    if (!page || !file || !upload || upload.kind !== "homework" || upload.date !== date) throw new HomeworkError(404,"没有找到这一天的作业照片。");

    db.prepare("INSERT INTO homework_page_withdrawals VALUES(?,?,?,?,?,?)").run(id,file.id,upload.id,date,actor,new Date(store.now()).toISOString());
    const remaining = upload.result ? (JSON.parse(upload.result) as ExtractedHomework).pages.filter(p => p.fileId !== id) : [];
    const subjects = [...new Set(remaining.flatMap(p => p.subject ? [p.subject] : []))];
    // A later explicit re-upload is a new submission, even for the same file.
    db.prepare("UPDATE uploads SET fingerprint=id,result=?,subjects=? WHERE id=?")
      .run(remaining.length ? JSON.stringify({pages:remaining}) : null, JSON.stringify(subjects), upload.id);

    if (remaining.length && ["processed","needs_rescan"].includes(upload.status)) {
      const unclear = remaining.some(p => !p.readable || !p.subject);
      store.setStatus(upload.id, unclear ? "needs_rescan" : "processed", unclear ? "部分页面需要补拍或确认科目。" : "已按保留的照片更新。");
    }
    if (!store.upload(upload.id)) db.prepare("UPDATE jobs SET status='done' WHERE upload_id=? AND status='queued'").run(upload.id);

    const day = db.prepare("SELECT report FROM days WHERE date=?").get(date) as {report:string|null}|undefined;
    if (day?.report) {
      const report = JSON.parse(day.report) as DailyReport;
      for (const task of report.tasks) {
        if (!task.evidence.some(e => e.fileId === id) && !task.selectedSubmission?.pageIds.includes(id)) continue;
        task.evidence = task.evidence.filter(e => e.fileId !== id);
        task.coverage = task.evidence.length ? "uncertain" : "none";
        task.missing = []; task.writtenCompletion = null; task.reviewActivity = null;
        delete task.selectedSubmission; delete task.inferredScope; delete task.inferredMeaning;
        delete task.feedbackFinding; delete task.reviewedFeedbackId; delete task.referencedChecks;
      }
      report.unassigned = report.unassigned.filter(e => e.fileId !== id);
      db.prepare("UPDATE days SET report=? WHERE date=?").run(JSON.stringify(report),date);
    }

    // Retire grades that used this page, including as context for another page.
    const runs = db.prepare(`SELECT id FROM grading_runs WHERE date=? AND active=1 AND
      (primary_page_id=? OR EXISTS (SELECT 1 FROM json_each(source,'$.pages') WHERE json_extract(value,'$.id')=?))`).all(date,id,id) as {id:string}[];
    for (const run of runs) db.prepare("UPDATE grading_runs SET active=0 WHERE id=?").run(run.id);
    for (const run of runs) db.prepare(`UPDATE grading_mistakes SET status='withdrawn'
      WHERE id IN (SELECT mistake_id FROM grading_occurrences WHERE run_id=?)
      AND NOT EXISTS (SELECT 1 FROM grading_occurrences o JOIN grading_runs r ON r.id=o.run_id WHERE o.mistake_id=grading_mistakes.id AND r.active=1)`).run(run.id);
    store.bump(date);
  });
}
