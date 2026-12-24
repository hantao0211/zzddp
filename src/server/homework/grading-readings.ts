import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { GradingInspectionSchema, GradingVerificationSchema, type GradingReading, type GradingResult } from "../../domain/grading";

export function reviewReadings(db: DatabaseSync, runId: string, result: GradingResult | null, display = false) {
  const pending = new Set(result?.questions.filter(q => q.verdict === "uncertain" || q.verdict === "passedWithNote" || (display && ((q.verdict === "blank" || q.verdict === "wrong") && q.studentAnswer.includes("不会") || q.dictationCorrection || q.drawingAgreement || q.familyReview?.adoptedStage))).map(q => q.id));
  if (!pending.size || !result) return undefined;
  const version = result.pageLocated ? "v3" : "v2";
  const stages = {
    verification: `grade-verify-blind-${version}`, focusOne: `grade-focus-blind-${version}-one`, focusTwo: `grade-focus-blind-${version}-two`,
  } as const;
  const readings: Record<string, GradingReading[]> = {};
  const lookup = db.prepare("SELECT result FROM analysis_cache WHERE key=?");
  for (const stage of Object.keys(stages) as (keyof typeof stages)[]) {
    const row = lookup.get(`${stages[stage]}:${result.version}:${runId}`) as { result: string } | undefined;
    if (!row) continue;
    const cached = GradingVerificationSchema.safeParse(JSON.parse(row.result));
    if (!cached.success) continue;
    for (const { questionId, studentAnswer, expectedAnswer, verdict, confidence, explanation } of cached.data.checks) {
      if (pending.has(questionId)) (readings[questionId] ??= []).push({ stage, studentAnswer, expectedAnswer, verdict, confidence, explanation });
    }
  }
  // A spelling doubt in the inspection may be more specific than the blind
  // readers' missing-source notes. Don't change the inputs to other decisions.
  const rewrites = new Set(result.questions.filter(q => pending.has(q.id) && /订正书写|订正字形|重写的字形/.test(q.question)).map(q => q.id));
  if (display || rewrites.size) {
    const first = lookup.get(`grade-first:${result.version}:${runId}`);
    if (first) {
      const parsed = GradingInspectionSchema.safeParse(JSON.parse(String(first.result)));
      for (const q of parsed.data?.questions ?? []) {
        const id = createHash("sha256").update(runId + ":" + q.label).digest("hex");
        if ((display ? pending : rewrites).has(id)) (readings[id] ??= []).unshift(observation("inspection", q));
      }
    }
  }
  if (display) {
    const cross = lookup.get(`grade-cross:${result.version}:${runId}`);
    const checks: (ReturnType<typeof GradingVerificationSchema.shape.checks.element.parse> & {provider?:"deepseek"|"openai";model?:string})[] = cross ? GradingVerificationSchema.shape.checks.parse(JSON.parse(String(cross.result))) : [];
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='model_reviews'").get()) {
      const providerColumn=db.prepare("PRAGMA table_info(model_reviews)").all().some(c=>c.name==="provider");
      for (const row of db.prepare(`SELECT result,${providerColumn ? "provider" : "NULL AS provider"},model FROM model_reviews WHERE substr(key,66)=? AND probe=0 AND result IS NOT NULL`).all(runId)) {
        const check = GradingVerificationSchema.shape.checks.element.safeParse(JSON.parse(String(row.result)));
        if (check.success) {
          const saved=checks.find(c=>c.questionId===check.data.questionId);
          const metadata: Pick<GradingReading,"provider"|"model">=row.provider==="deepseek" || row.provider==="openai" ? {provider:row.provider,model:String(row.model)} : {};
          if(saved) Object.assign(saved,metadata);else checks.push({...check.data,...metadata});
        }
      }
    }
    for (const check of checks) {
      if (pending.has(check.questionId)) (readings[check.questionId] ??= []).push(observation("crossModel", check));
    }
  }
  return readings;
}

function observation(stage: GradingReading["stage"], {studentAnswer, expectedAnswer, verdict, confidence, explanation, provider, model}: Omit<GradingReading,"stage">): GradingReading {
  return {stage, studentAnswer, expectedAnswer, verdict, confidence, explanation, ...(provider ? {provider,model} : {})};
}
