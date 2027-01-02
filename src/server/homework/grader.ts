import { sameEnumerationTable, sharedPlanError } from "../../domain/enumeration-grading";
import { agreedHelp } from "../../domain/homework-help";
import { circleDrawingAgreement } from "../../domain/circle-agreement";
import { COPY_COLUMN_CHECK, copiedWord, isChineseCopying, possibleColumnMixups, readsWholeColumn, unresolvedColumn } from "../../domain/copy-column-check";
import { agreedWordCopies } from "../../domain/copy-agreement";
import { agreedDictationCorrection } from "../../domain/dictation-agreement";
import type { ReviewPolicy } from "../ai/review-policy";
import { record } from "../diagnostics/events";
import { isParentSigningPart } from "../../domain/grading-signature";
import { assignmentRequirement, gradedAssignmentQuestions, isMemoTrackingPart } from "../../domain/memo-assignment";
import { sameRewriteWord, verifiedRewriteSpelling, agreedRewrite, isCorrectionAssignment, blindGradingQuestions, reconcileFocusedQuestion, verificationPages } from "../../domain/grading-verification";
import type { GradingStage } from "../../domain/grading-failure";
import { mapParallel } from "../work/concurrency";
import { HomeworkExecution } from "./execution";
import { createHash } from "node:crypto";
import { GradingInspectionSchema, GradingVerificationSchema, GRADING_VERSION, equivalentAnswer, printedUnitAgreement, wordProblemAgreement, reconcileQuestion, type GradingResult } from "../../domain/grading";
import { AIRecoveryError, AIServiceError, type StructuredAI } from "../ai/provider";
import { HomeworkError, type HomeworkStore } from "./store";
import type { ImagePipeline } from "./images";
import { hasCountingDiagram, type GradingSource } from "./grading-store";
import { automaticAttemptLimit } from "../../domain/homework-usage";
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
      // Match the blind reader's image order. File-local page numbers can repeat.
      const pages = verificationPages(source.pages, source.primaryPageId, []);
      const ai = this.execution.forJob(undefined, () => {
        const current = this.store.db.prepare("SELECT active FROM grading_runs WHERE id=?").get(run.id) as { active: number };
        if (!current.active) throw new HomeworkError(409, "这页的作业要求已更新，使用新的批改任务继续。");
      }, { date: source.date, title: source.title, runId: run.id, pageId: source.primaryPageId, attempt: run.attempts });
      const expectedLabels = source.expectedLabels.filter(label => !isParentSigningPart(label) && !source.requirements.some(req => isMemoTrackingPart(label, req)));
      const { regradesRunId: _previousRun, ...assignment } = source;
      const inputSource = { ...assignment, expectedLabels, requirements: source.requirements.map(assignmentRequirement), pages: pages.map(p => ({ fileId: p.id, page: p.number })) };
      const { expectedLabels: _expectedLabels, taskIds: _taskIds, ...verificationSource } = inputSource;
      const correctionTask = isCorrectionAssignment(source.title, inputSource.requirements);
      const primary = pages[0];
      let details = source.countDiagram && this.images.countDetails ? await this.images.countDetails(primary) : [];
      const inspectionImages = () => [...this.images.images(pages), ...details];
      const recoveryRound = (pass?: string) => run.recovery_round ? `retry:${run.recovery_round}:${pass ?? "main"}` : pass;
      const first = await this.cached(`grade-first:${GRADING_VERSION}:${run.id}`, async () => {
        const checked = GradingInspectionSchema.superRefine(value => {
          for (const q of value.questions) {
            if (!q.evidence.some(e => e.fileId === source.primaryPageId) || q.evidence.some(e => !source.pages.some(p => p.id === e.fileId && (e.page === null || e.page === p.number)))) throw new AIServiceError("INVALID_GRADING_EVIDENCE", true, "批改题目没有对应原图。");
          }
          if (new Set(value.questions.map(q => q.label)).size !== value.questions.length) throw new AIServiceError("DUPLICATE_GRADING_QUESTION", true, "批改题号重复。");
        });
        const prompt = pages.length === 1 ? inputSource : {
          ...inputSource,
          evidencePolicy: "第一张是唯一待批主图，其他照片仅用于核对跨页材料。每道题的 evidence 必须包含主图的 fileId，page 填该文件的页序，不能填印刷页码或图片排列次序。只属于邻页的题目不要收录。",
          primaryEvidence: {fileId:primary.id,page:primary.number},
        };
        return ai.run("grade_homework", checked, prompt, inspectionImages, {round:recoveryRound()});
      });
      const questions = gradedAssignmentQuestions(first.questions, source.requirements).map(q => ({ ...q, id: createHash("sha256").update(run.id + ":" + q.label).digest("hex") }));
      const locationVersion = source.pages.length > 1 ? "v3" : "v2";
      let suspectColumns = new Set<string>();
      const verifyGroup = (selected: Pick<typeof questions[number], "id" | "label" | "evidence">[], round?: string) => {
        const focus = !!round;
        const columnOnly = focus && selected.every(q => suspectColumns.has(q.id));
        const pages = columnOnly ? [primary] : verificationPages(source.pages, source.primaryPageId, selected, correctionTask);
        const metadata = { source: { ...verificationSource, pages: pages.map(p => ({ fileId:p.id, page:p.number })), focus }, questions: blindGradingQuestions(questions, selected) };
        const ids = new Set(selected.map(q => q.id));
        const checked = GradingVerificationSchema.superRefine(value => {
          if (value.checks.length !== ids.size || new Set(value.checks.map(q => q.questionId)).size !== ids.size || value.checks.some(q => !ids.has(q.questionId)))
            throw new AIServiceError(focus ? "INVALID_GRADING_FOCUS" : "INVALID_GRADING_VERIFICATION", true, "复核结果没有逐题对应。");
        });
        return ai.run("verify_homework_grading", checked, metadata, () => [...this.images.images(pages), ...details], {round:recoveryRound(round)});
      };
      const lastFailure = run.attempts>1 ? this.store.db.prepare("SELECT stage,code FROM grading_diagnostics WHERE run_id=?").get(run.id) : null;
      const verify = async (items: Parameters<typeof verifyGroup>[0], round?:string) => {
        const retryStage = round ? "recheck" : "verification";
        const interrupted = run.recovery_round && lastFailure?.code==="AI_RECOVERY_FAILED" &&
          (lastFailure.stage===retryStage || (!round && lastFailure.stage==="inspection"));
        const invalid = lastFailure?.stage===retryStage &&
          ["INVALID_RESULT","INVALID_ENVELOPE","INCOMPLETE_RESPONSE","INVALID_GRADING_VERIFICATION","INVALID_GRADING_FOCUS"].includes(String(lastFailure.code));
        if (items.length<=4 || !(interrupted || invalid)) return verifyGroup(items,round);
        const combined: Awaited<ReturnType<typeof verifyGroup>> = {scopeComplete:true,omittedLabels:[],checks:[]};
        for(let i=0;i<items.length;i+=4){
          const group=items.slice(i,i+4);
          const key=["grade-part-v1",run.id,round??"verification",...group.map(q=>q.id)].join(":");
          const part=await this.cached(key,()=>verifyGroup(group,round));
          combined.checks.push(...part.checks);
          combined.scopeComplete &&= part.scopeComplete;
          combined.omittedLabels=[...new Set([...combined.omittedLabels,...part.omittedLabels])];
        }
        return combined;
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
          return verify(questions);
        });
        if (isChineseCopying(source.subject, source.title) && source.familyRules?.some(rule => rule.convention === COPY_COLUMN_CHECK)) {
          suspectColumns = possibleColumnMixups(source.primaryPageId, questions, second.checks);
        }
        if (isChineseCopying(source.subject, source.title)) {
          for (const q of questions) {
            const check = second.checks.find(c => c.questionId === q.id)!;
            if (readsWholeColumn(q, check)) suspectColumns.add(q.id);
          }
        }
        const omittedQuestions = second.omittedLabels.filter(label => !isParentSigningPart(label) && !source.requirements.some(req=>isMemoTrackingPart(label,req)));
        result = { version: GRADING_VERSION, scopeComplete: first.scopeComplete && second.scopeComplete && !omittedQuestions.length, note: [...new Set([first.note, ...omittedQuestions.map(l => `尚未完整识别：${l}`)].filter(Boolean))].join("；"), questions: questions.map(q => {
          const check = second.checks.find(c => c.questionId === q.id)!;
          if (suspectColumns.has(q.id)) return unresolvedColumn(q);
          const agreed = agreedRewrite(correctionTask, q, check) ?? verifiedRewriteSpelling(source, q, check)
            ?? agreedDictationCorrection(source.subject, source.primaryPageId, q, check)
            ?? agreedWordCopies(source.subject, source.primaryPageId, q, check);
          if (agreed) agreedReadings.add(q.id);
          const graded = agreed ?? reconcileQuestion(q.id, q, check, source.subject);
          if (source.subject === "数学" && source.assigned && !correctionTask && sameEnumerationTable(graded,q,check)) {
            agreedReadings.add(q.id);
            return {...graded,studentAnswer:q.studentAnswer,expectedAnswer:q.expectedAnswer,verdict:"correct" as const,
              confidence:"high" as const,verification:"agreed" as const,explanation:q.explanation};
          }
          const help = source.assigned && !correctionTask && agreedHelp(graded,[q,check]);
          if (help) { agreedReadings.add(q.id); return help; }
          return graded;
        }) };

        const policy=this.modelPolicy;
        const recovered = policy?.recoveredGradingRound(run.id);
        if(policy && policy.policy.dailyQuestions>0){
          const crossChecks: typeof second.checks = [];
          for(const [i, graded] of result.questions.entries()){
            if(graded.kind!=="objective" || agreedReadings.has(graded.id) || suspectColumns.has(graded.id)) continue;
            const original=questions[i], blind=second.checks.find(c=>c.questionId===original.id)!;
            const opposed=[original.verdict,blind.verdict].includes("correct") && [original.verdict,blind.verdict].some(v=>v==="wrong" || v==="blank");
            const wordingAgrees = graded.verification === "agreed" && (wordProblemAgreement(source.subject,original,blind) || circleDrawingAgreement(original.question,original,blind));
            const distinct=!wordingAgrees && !sameRewriteWord(source,original,blind) && !printedUnitAgreement(original,blind) && original.studentAnswer.trim()!==blind.studentAnswer.trim() && !equivalentAnswer(original.studentAnswer,blind.studentAnswer);
            if(!opposed && !distinct) continue;
            routed.add(original.id);
            const evidenceIds=new Set([...original.evidence.map(e=>e.fileId), ...(source.dictationReferenceIds ?? [])]);
            const pages=verificationPages(source.pages, source.primaryPageId, [original], correctionTask).filter(p=>correctionTask || evidenceIds.has(p.id));
            const target=blindGradingQuestions(questions,[original]);
            const photo=[...this.images.images(pages), ...(isFigureCount(original) ? details : [])];
            const identity=[pages.map((p)=>[this.store.file(p.file_id)?.sha256 ?? p.id,p.number]),source.subject,source.title,source.assigned,verificationSource.requirements,source.familyRules,...(source.gradingLessons ?? []).map(lesson=>lesson.version),original.label,i,...(locationVersion==="v3" ? [locationVersion] : [])];
            const metadata={source:{...verificationSource,pages:pages.map(p=>({ fileId:p.id, page:p.number })),focus:true},questions:target};
            const review=await policy.review(identity,source.title+" · "+original.label,distinct?"识读冲突":"正误冲突",metadata,photo,original.id,run.id,!!recovered);
            if(!review){
              result.questions[i]={...graded,verdict:"uncertain",confidence:"low",verification:"uncertain",explanation:distinct
                ? "两轮读到的作答不同，暂无额外复核结论。请对照照片核对作答。"
                : "两轮对正误的判断不同，暂无额外复核结论。请核对解答。"};
              continue;
            }
            crossChecks.push(review.check);
            const a=reconcileFocusedQuestion(original,{...original,questionId:original.id},review.check,source.subject);
            const b=reconcileFocusedQuestion(original,blind,review.check,source.subject);
            const chosen = [a,b].find((candidate,index) => {
              if (candidate.verification !== "agreed") return false;
              const prior = index === 0 ? original : {...original,...blind};
              return !distinct || wordProblemAgreement(source.subject, prior, review.check)
                || circleDrawingAgreement(original.question, prior, review.check)
                || equivalentAnswer(prior.studentAnswer, review.check.studentAnswer)
                || prior.studentAnswer.trim() === review.check.studentAnswer.trim();
            });
            const allCorrect = [original,blind,review.check].every(r => r.verdict === "correct");
            const explanation = allCorrect
              ? "三轮都判对，但记录的作答或参考答案还没核对一致。请对照原图检查。"
              : "独立复核仍有分歧，留待确认。";
            const readings = [original,blind,review.check];
            const resolved = source.assigned && !correctionTask
              ? agreedHelp(graded,readings) ?? (source.subject==="数学" ? sharedPlanError(graded,readings) : undefined)
              : undefined;
            result.questions[i]=resolved ?? chosen ?? {...graded,verdict:"uncertain",confidence:"low",verification:"uncertain",explanation};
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
          return verify(pending, stage);
        });
        const failures: NonNullable<GradingResult["questions"][number]["recheckFailures"]> = [];
        const checkedRecheck = async (round: string) => {
          try { return await recheck(round); }
          catch (error) {
            // Initial grading and blind verification are already saved. Exhausting
            // both providers on an optional check must not discard those results.
            if (!(error instanceof AIServiceError)) throw error;
            if (!(error instanceof AIRecoveryError) && (!error.retryable || run.attempts < automaticAttemptLimit(error.code))) throw error;
            failures.push({round:round === "one" ? "focusOne" : "focusTwo",code:error.code});
            return null;
          }
        };
        const [one, two] = await mapParallel(["one", "two"], 2, checkedRecheck);
        if (failures.length) result.note += (result.note ? "；" : "") + pending.length + "题的补充复查未完成，已保留初批和独立核对，需逐题确认。";
        result.questions = result.questions.map(q => {
          if (q.verdict !== "uncertain" || routed.has(q.id)) return q;
          if (!one || !two) return {...q,recheckFailures:failures,
            explanation:"初批和独立核对尚未判清这题，补充复查因服务中断未完成。请对照原图和已保存依据核对。"};
          const a = one.checks.find(c => c.questionId === q.id)!, b = two.checks.find(c => c.questionId === q.id)!;
          const original = questions.find(item => item.id === q.id)!;
          if (suspectColumns.has(q.id)) {
            const word = copiedWord(original.studentAnswer);
            if (![a, b].every(check => copiedWord(check.studentAnswer) === word)) return unresolvedColumn(original);
          }
          return agreedRewrite(correctionTask, {...original,...a}, b) ?? reconcileFocusedQuestion(original, a, b, source.subject);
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
