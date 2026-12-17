import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { COPY_COLUMN_CHECK, copiedWord, isChineseCopying, possibleColumnMixups } from "../../domain/copy-column-check";
import { GradingInspectionSchema, GradingVerificationSchema, type GradedQuestion, type GradingResult } from "../../domain/grading";
import type { GradingSource } from "./grading-store";

export function learnFromColumnCorrection(
  db: DatabaseSync, reviewId: string, runId: string, source: GradingSource, result: GradingResult, corrected: GradedQuestion,
) {
  if (!isChineseCopying(source.subject, source.title) || corrected.verdict !== "correct") return;
  if (db.prepare("SELECT 1 FROM grading_column_lessons WHERE subject=?").get(source.subject)) return;
  const lookup = db.prepare("SELECT result FROM analysis_cache WHERE key=?");
  const suffix = ":" + result.version + ":" + runId;
  const first = lookup.get("grade-first" + suffix);
  const blind = lookup.get((result.pageLocated ? "grade-verify-blind-v3" : "grade-verify-blind-v2") + suffix);
  if (!first || !blind) return;
  const inspection = GradingInspectionSchema.safeParse(JSON.parse(String(first.result)));
  const verification = GradingVerificationSchema.safeParse(JSON.parse(String(blind.result)));
  if (!inspection.success || !verification.success) return;
  const questions = inspection.data.questions.map(q => ({
    ...q, id: createHash("sha256").update(runId + ":" + q.label).digest("hex"),
  }));
  const initial = questions.find(q => q.id === corrected.id);
  const word = copiedWord(corrected.studentAnswer);
  if (!initial || !word || copiedWord(initial.studentAnswer) !== word) return;
  if (!possibleColumnMixups(source.primaryPageId, questions, verification.data.checks).has(corrected.id)) return;
  const page = source.pages.find(p => p.id === source.primaryPageId);
  if (page) db.prepare("INSERT OR IGNORE INTO grading_column_lessons(id,subject,review_id,date,page) VALUES(?,?,?,?,?)")
    .run(randomUUID(), source.subject, reviewId, source.date, page.number);
}

export function columnLessonCatalog(db: DatabaseSync) {
  const rows = db.prepare("SELECT id,subject,date,page FROM grading_column_lessons WHERE disabled=0").all() as {
    id: string; subject: string; date: string; page: number;
  }[];
  return rows.map(row => ({
    ...row, family: "词语抄写", description: COPY_COLUMN_CHECK, excerpt: "已核对同一行两栏的笔迹和逐题复核记录。",
  }));
}

// Upgrade installations with an existing, audited correction. Ignore superseded
// reviews and keep an explicitly disabled lesson disabled across restarts.
export function initializeColumnLessons(db: DatabaseSync) {
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='grading_column_lessons'").get()) return;
  db.exec(`CREATE TABLE grading_column_lessons (
    id TEXT PRIMARY KEY, subject TEXT NOT NULL UNIQUE, review_id TEXT NOT NULL REFERENCES grading_reviews(id),
    date TEXT NOT NULL, page INTEGER NOT NULL, disabled INTEGER NOT NULL DEFAULT 0
  )`);
  const reviews = db.prepare(`SELECT v.id, v.run_id, v.question_id, r.result, r.source
    FROM grading_reviews v JOIN grading_runs r ON v.run_id=r.id
    WHERE r.active=1 AND r.status='done' AND json_extract(r.source,'$.subject')='语文'
    AND (json_extract(r.source,'$.title') LIKE '%抄写%' OR json_extract(r.source,'$.title') LIKE '%誊写%')
    AND NOT EXISTS (SELECT 1 FROM grading_reviews newer WHERE newer.run_id=v.run_id
      AND newer.question_id=v.question_id AND newer.rowid>v.rowid)
    AND (EXISTS (SELECT 1 FROM grading_previews p WHERE p.id=v.id AND p.applied=1)
      OR CASE WHEN json_valid(v.reason) THEN json_extract(v.reason,'$.actor')='system'
        AND (json_extract(v.reason,'$.reason') LIKE '%串栏%' OR json_extract(v.reason,'$.reason') LIKE '%串到%栏%') ELSE 0 END)
    ORDER BY v.rowid DESC`);
  for (const row of reviews.all()) {
    const result = JSON.parse(String(row.result)) as GradingResult;
    const question = result.questions.find(q => q.id === row.question_id);
    if (question) learnFromColumnCorrection(db, String(row.id), String(row.run_id), JSON.parse(String(row.source)), result, question);
    if (db.prepare("SELECT 1 FROM grading_column_lessons").get()) break;
  }
}
