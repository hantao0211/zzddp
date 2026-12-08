import { agreedWordCopies } from "../../domain/copy-agreement";
import { agreedDictationCorrection } from "../../domain/dictation-agreement";
import type { ReviewPolicy } from "../ai/review-policy";
import { record } from "../diagnostics/events";
import { assignmentRequirement, isMemoTrackingPart } from "../../domain/memo-assignment";
import { blindGradingQuestions, reconcileFocusedQuestion, verificationPages } from "../../domain/grading-verification";
import type { GradingStage } from "../../domain/grading-failure";
import { mapParallel } from "../work/concurrency";
import { HomeworkExecution } from "./execution";
import { createHash } from "node:crypto";
import { GradingInspectionSchema, GradingVerificationSchema, GRADING_VERSION, equivalentAnswer, printedUnitAgreement, reconcileQuestion, type GradingResult } from "../../domain/grading";
import { AIServiceError, type StructuredAI } from "../ai/provider";
import { HomeworkError, type HomeworkStore } from "./store";
import type { ImagePipeline } from "./images";
import { hasCountingDiagram, type GradingSource } from "./grading-store";
export class HomeworkGrader {
  private execution: HomeworkExecution;
  constructor(private store: HomeworkStore, ai: () => StructuredAI, private images: Pick<ImagePipeline, "images" | "countDetails">, execution?: HomeworkExecution, private modelPolicy?: ReviewPolicy) { this.execution = execution || new HomeworkExecution(store, ai); }
  private cached<T>(key: string, work: () => Promise<T>): Promise<T> { return this.execution.cached(key, work); }
  async tick() {
    const run = this.store.grading.claim(); if (!run) return false;
    let stage: GradingStage = "inspection";
    try {
      const source = JSON.parse(run.source) as GradingSource;
      const reused = this.store.grading.reuseCompleted(run);
      if (reused) { this.store.grading.save(run, reused); return true; }
      const images = () => this.images.images(source.pages);
      const ai = this.execution.forJob(undefined, () => {
        const current = this.store.db.prepare("SELECT active FROM grading_runs WHERE id=?").get(run.id) as { active: number };
        if (!current.active) throw new HomeworkError(409, "这页的作业要求已更新，使用新的批改任务继续。");
      }, { date: source.date, title: source.title, runId: run.id, pageId: source.primaryPageId, attempt: run.attempts });
      const expectedLabels = source.expectedLabels.filter(label => !source.requirements.some(req => isMemoTrackingPart(label, req)));
      const { regradesRunId: _previousRun, ...assignment } = source;
      const inputSource = { ...assignment, expectedLabels, requirements: source.requirements.map(assignmentRequirement), pages: source.pages.map(p => ({ fileId: p.id, page: p.number })) };
      const { expectedLabels: _expectedLabels, taskIds: _taskIds, ...verificationSource } = inputSource;
      const primary = source.pages.find(p => p.id === source.primaryPageId)!;
      let details = source.countDiagram && this.images.countDetails ? await this.images.countDetails(primary) : [];
      const verificationImages = () => [...images(), ...details];
      const first = await this.cached(`grade-first:${GRADING_VERSION}:${run.id}`, async () => {
        const value = await ai.run("grade_homework", GradingInspectionSchema, inputSource, verificationImages);
        for (const q of value.questions) {
          if (!q.evidence.some(e => e.fileId === source.primaryPageId) || q.evidence.some(e => !source.pages.some(p => p.id === e.fileId && (e.page === null || e.page === p.number)))) throw new AIServiceError("INVALID_GRADING_EVIDENCE", true, "批改题目没有对应原图。");
        }
        if (new Set(value.questions.map(q => q.label)).size !== value.questions.length) throw new AIServiceError("DUPLICATE_GRADING_QUESTION", true, "批改题号重复。");
        return value;
      });
      const questions = first.questions.map(q => ({ ...q, id: createHash("sha256").update(run.id + ":" + q.label).digest("hex") }));
      const locationVersion = source.pages.length > 1 ? "v3" : "v2";
      const verify = (selected: Pick<typeof questions[number], "id" | "label" | "evidence">[], focus = false) => {
        const pages = verificationPages(source.pages, source.primaryPageId, selected);
        const metadata = { source: { ...verificationSource, pages: pages.map(p => ({ fileId:p.id, page:p.number })), focus }, questions: blindGradingQuestions(questions, selected) };
        return ai.run("verify_homework_grading", GradingVerificationSchema, metadata, () => [...this.images.images(pages), ...details]);
      };
      let result: GradingResult = { version: GRADING_VERSION, scopeComplete: first.scopeComplete && !expectedLabels.length, note: first.note, questions: [] };
      const agreedReadings = new Set<string>();
      const routed = new Set<string>();
      const isFigureCount = (q: {question: string; label: string; explanation: string}) =>
        source.subject === "数学" && hasCountingDiagram(q.question + q.label + q.explanation);
      if (!details.length && questions.some(isFigureCount) && this.images.countDetails) details = await this.images.countDetails(primary);
      if (questions.length) {
        stage = "verification";
        const second = await this.cached(`grade-verify-blind-${locationVersion}:${GRADING_VERSION}:${run.id}`, async () => {
          // No first verdict or proposed reference answer is sent to the second solver.
          const value = await verify(questions);
          if (value.checks.length !== questions.length || new Set(value.checks.map(q => q.questionId)).size !== questions.length || value.checks.some(c => !questions.some(q => q.id === c.questionId))) throw new AIServiceError("INVALID_GRADING_VERIFICATION", true, "批改复核题目未完整对应。");
          return value;
        });
        result = { version: GRADING_VERSION, scopeComplete: first.scopeComplete && second.scopeComplete && !second.omittedLabels.length, note: [...new Set([first.note, ...second.omittedLabels.map(l => `尚未完整识别：${l}`)].filter(Boolean))].join("；"), questions: questions.map(q => {
          const check = second.checks.find(c => c.questionId === q.id)!;
          const agreed = agreedDictationCorrection(source.subject, source.primaryPageId, q, check)
            ?? agreedWordCopies(source.subject, source.primaryPageId, q, check);
          if (agreed) agreedReadings.add(q.id);
          return agreed ?? reconcileQuestion(q.id, q, check);
        }) };

        const policy=this.modelPolicy;
        const recovered=policy?.recoveredGradingRound(run.id);
        if(policy && policy.policy.dailyQuestions>0 && (policy.policy.reviewProvider==="deepseek" || policy.policy.monthlyUsd>0)){
          const crossChecks: typeof second.checks = [];
          for(const [i, graded] of result.questions.entries()){
            if(graded.kind!=="objective" || agreedReadings.has(graded.id)) continue;
            const original=questions[i], blind=second.checks.find(c=>c.questionId===original.id)!;
            const opposed=[original.verdict,blind.verdict].includes("correct") && [original.verdict,blind.verdict].some(v=>v==="wrong" || v==="blank");
            const distinct=!printedUnitAgreement(original,blind) && original.studentAnswer.trim()!==blind.studentAnswer.trim() && !equivalentAnswer(original.studentAnswer,blind.studentAnswer);
            if(!opposed && !distinct) continue;
            routed.add(original.id);
            if (recovered && policy.policy.reviewProvider!=="deepseek") {
              result.questions[i]={...graded,verdict:"uncertain",confidence:"low",verification:"uncertain",explanation:"OpenAI 已参与本页中断复测，两轮对本题的判读仍有分歧，请家长核对。"};
              continue;
            }
            const evidenceIds=new Set([...original.evidence.map(e=>e.fileId), ...(source.dictationReferenceIds ?? [])]);
            const pages=verificationPages(source.pages, source.primaryPageId, [original]).filter(p=>evidenceIds.has(p.id));
            const target=blindGradingQuestions(questions,[original]);
            const photo=[...this.images.images(pages), ...(isFigureCount(original) ? details : [])];
            const identity=[pages.map((p)=>[this.store.file(p.file_id)?.sha256 ?? p.id,p.number]),source.subject,source.title,source.assigned,verificationSource.requirements,source.familyRules,original.label,i,...(locationVersion==="v3" ? [locationVersion] : [])];
            const metadata={source:{...verificationSource,pages:pages.map(p=>({ fileId:p.id, page:p.number })),focus:true},questions:target};
            const review=await policy.review(identity,source.title+" · "+original.label,distinct?"识读冲突":"正误冲突",metadata,photo,original.id,run.id);
            if(!review){
              result.questions[i]={...graded,verdict:"uncertain",confidence:"low",verification:"uncertain",explanation:"两次核对有分歧，本次独立复核未完成，留待确认。"};
              continue;
            }
            crossChecks.push(review.check);
            const a=reconcileFocusedQuestion(original,{...original,questionId:original.id},review.check,source.subject);
            const b=reconcileFocusedQuestion(original,blind,review.check,source.subject);
            const chosen=[a,b].find((q,index)=>q.verification==="agreed" && (!distinct || equivalentAnswer((index===0?original:blind).studentAnswer,review.check.studentAnswer) || (index===0?original:blind).studentAnswer.trim()===review.check.studentAnswer.trim()));
            result.questions[i]=chosen ?? {...graded,verdict:"uncertain",confidence:"low",verification:"uncertain",explanation:"独立复核仍有分歧，留待确认。"};
            const verdict=result.questions[i].verdict;
            policy.outcome(review.key,verdict==="uncertain"?"仍待确认":verdict===original.verdict?"与初判一致":"已修正初判");
          }
          if (crossChecks.length) this.store.db.prepare("INSERT OR REPLACE INTO analysis_cache(key,result) VALUES(?,?)")
            .run(`grade-cross:${GRADING_VERSION}:${run.id}`, JSON.stringify(crossChecks));
        }
      }
      const pending = result.questions.filter(q => q.verdict === "uncertain" && !routed.has(q.id));
      if (pending.length) {
        stage = "recheck";
        const recheck = async (stage: string) => this.cached(`grade-focus-blind-${locationVersion}-${stage}:${GRADING_VERSION}:${run.id}`, async () => {
          const value = await verify(pending, true);
          if (value.checks.length !== pending.length || new Set(value.checks.map(q => q.questionId)).size !== pending.length || value.checks.some(c => !pending.some(q => q.id === c.questionId))) throw new AIServiceError("INVALID_GRADING_FOCUS", true, "自动复查未完整对应题目。");
          return value;
        });
        const [one, two] = await mapParallel(["one", "two"], 2, recheck);
        result.questions = result.questions.map(q => {
          if (q.verdict !== "uncertain" || routed.has(q.id)) return q;
          const a = one.checks.find(c => c.questionId === q.id)!, b = two.checks.find(c => c.questionId === q.id)!;
          return reconcileFocusedQuestion(questions.find(original => original.id === q.id)!, a, b, source.subject);
        });
      }
      const covered = new Set(first.questions.flatMap(q => q.sourcePartLabels));
      const omitted = expectedLabels.filter(label => !covered.has(label));
      if (omitted.length) { result.scopeComplete = false; result.note += `${result.note ? "；" : ""}尚未完整覆盖的作答部分：${omitted.join("、")}`; }
      if (!source.assigned) result.questions = result.questions.map(q => q.verdict === "blank" ? { ...q, verdict: "uncertain", verification: "uncertain", explanation: "尚未明确布置范围，不将空白题认定为漏做。" } : q);
      stage = "saving";
      if (locationVersion === "v3") result.pageLocated = true;
      this.store.grading.save(run, result);
      record({ event: "homework.grade", ref: run.id.slice(0, 8), attempt: run.attempts });
    } catch (error) {
      const budget = error instanceof HomeworkError && error.status === 429;
      const code = error instanceof AIServiceError ? error.code : budget ? "BUDGET_LIMIT" : error instanceof HomeworkError && error.status === 409 ? "SUPERSEDED" : "LOCAL_ERROR";
      record({ event: "homework.grade", error: true, ref: run.id.slice(0, 8), code, stage, attempt: run.attempts });
      this.store.grading.fail(run, error instanceof AIServiceError && error.retryable, budget, { code, stage });
    }
    return true;
  }
}
