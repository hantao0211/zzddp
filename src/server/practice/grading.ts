import { printedChoice } from "./choice-reading";
import { checkMathWork } from "../../domain/math-work";
import { z } from "zod";
import { PracticeAnswerSchema, PracticeGradeSchema, PracticePartSchema } from "../../domain/practice";
import { AIServiceError } from "../ai/provider";
import { equivalentAnswer } from "../../domain/grading";
import type { PracticePaper, PracticeGrade, PracticeAnswer, PracticePart } from "../../domain/practice";
import { practiceLayout, type PartPosition } from "../../domain/practice-parts";

type Reading = Omit<PracticeAnswer, "questionId" | "parts">;
// Keep the normal JSON contract for the model. Isolate malformed readings before
// validation so a bad field in one blank cannot discard the other pages.
function unresolved(): Reading {
  return {studentAnswer:"",expectedAnswer:"",verdict:"uncertain",confidence:"low",
    explanation:"这一处没有足够的作答证据。",evidenceIds:[],mark:null};
}

const positionSchema = PracticePartSchema.pick({sub:true,blank:true}).strip();
const questionKey = PracticeAnswerSchema.pick({questionId:true}).strip();
export const practicePassSchema = z.preprocess(value => {
  if (!value || typeof value !== "object" || !("answers" in value) ||
      !Array.isArray(value.answers) || value.answers.length > 16) return value;
  const answers: PracticeAnswer[] = [];
  for (const raw of value.answers) {
    const id = questionKey.safeParse(raw);
    if (!id.success) continue;
    const parts = Array.isArray(raw.parts) && raw.parts.length <= 64
      ? raw.parts.map((part:unknown) => {
          const parsed = PracticePartSchema.safeParse(part);
          if (parsed.success) return parsed.data;
          const position = positionSchema.safeParse(part);
          return {...unresolved(), ...(position.success ? position.data : {sub:0,blank:0})};
        }) : undefined;
    const answer = PracticeAnswerSchema.safeParse(parts ? {...raw,parts} : raw);
    answers.push(answer.success ? answer.data : {...id.data,...unresolved(),parts});
  }
  // Duplicate question IDs are ambiguous, even if one copy looks valid.
  return {...value,answers:answers.filter(a=>answers.filter(b=>b.questionId===a.questionId).length===1)};
},PracticeGradeSchema);

export function checkedPass(value:unknown,paper:PracticePaper,pages:string[]):PracticeGrade {
  const pass=practicePassSchema.parse(value);
  function check<T extends Reading>(r:T):T {
    if (!r.evidenceIds.length || r.evidenceIds.some(id=>!pages.includes(id))) {
      return {...r,...unresolved()};
    }
    return r;
  }
  const answers = pass.answers.filter(a=>paper.questions.some(q=>q.id===a.questionId))
    .map(a=>({...check(a),parts:a.parts?.map(check)}));
  if (!answers.length) throw new AIServiceError("INVALID_PRACTICE_GRADING",false,"批改题号与答卷无法对应。");
  return {...pass,answers};
}

const normalize = (v: string) => v.normalize("NFKC").toLowerCase().replace(/[\s，,。;；：:]/g, "");
const same = (a: string, b: string) => normalize(a) === normalize(b) || equivalentAnswer(a, b);

export function agreeOnMark(a: Reading, b: Reading) {
  const x = a.mark, y = b.mark;
  if (!x || !y || x.photo !== y.photo || !a.evidenceIds.includes(x.photo) || !b.evidenceIds.includes(x.photo) ||
      Math.abs(x.x - y.x) > 35 || Math.abs(x.y - y.y) > 20) return null;
  return { photo: x.photo, x: (x.x + y.x) / 2, y: (x.y + y.y) / 2 };
}

// The worker runs two independent reads without the paper key. A medium
// reading can corroborate another, but never upgrade it to high confidence.
function jointConfidence(a:Reading,b:Reading) {
  if (a.confidence==="high" && b.confidence==="high") return "high";
  if (![a,b].every(r=>r.confidence==="high" || r.confidence==="medium")) return null;
  if (a.mark && b.mark && !agreeOnMark(a,b)) return null;
  return "medium";
}

function hasWrittenAnswer(text:string) {
  const value=text.normalize("NFKC").trim();
  return !!value && !/^(?:[?…_—]+|空白|未作答|未填写|未答题?|未辨清|看不清|无法(?:辨认|识别)|不清晰|字迹不清)$/u.test(value);
}

function reviewReason(a:Reading,b:Reading,reference:string,equal:typeof same) {
  if (!a.evidenceIds.some(id=>b.evidenceIds.includes(id))) return "两次对应的原卷照片不同，请先核对题目位置。";
  if (a.mark && b.mark && !agreeOnMark(a,b)) return "两次标出的作答位置不同，请核对是否读到了同一处。";
  if (!equal(a.studentAnswer,b.studentAnswer)) return "两次读到的作答不同，请对照原卷看写的是哪一个。";
  if (a.verdict==="blank" && b.verdict==="blank" && !a.studentAnswer.trim())
    return "两次都读为空白，请检查这处是否有浅色笔迹。";
  if (a.verdict!==b.verdict) return "两次读到的作答相同，但判定不同。请核对题意和答案。";
  if (!equal(a.expectedAnswer,b.expectedAnswer)) return "两次读到的作答相同，但算出的参考答案不同。";
  if (!reference.trim()) return "参考答案未能对应到这一处，请核对。";
  if (a.verdict==="uncertain") return "两次都没能判断对错，请对照原卷核对。";
  if (a.verdict!=="blank" && (!equal(a.expectedAnswer,reference)||!equal(b.expectedAnswer,reference)))
    return "两次识别一致，但解答和本卷参考答案不符。";
  if (!hasWrittenAnswer(a.studentAnswer) || !hasWrittenAnswer(b.studentAnswer)) return "缺少清楚的作答内容，请对照原卷。";
  if (a.confidence==="low"||b.confidence==="low") return "有一轮把握较低，请核对原卷笔迹。";
  if (jointConfidence(a,b)==="medium" && !equivalentPart(a.studentAnswer,b.studentAnswer))
    return "两次记录的写法有差别，请对照原卷核对。";
  return "两次结果一致，但判定与作答或参考答案不符。";
}

function reconcileReading(a: Reading, b: Reading, reference: string, equal = same): Reading {
  // Only normalize explicit blank labels. Illegible handwriting stays uncertain.
  const emptyLabel = (v: Reading) => v.verdict === "blank" && /^(?:空白|未作答|未填写|未答题|未答)$/u.test(v.studentAnswer.trim());
  if (emptyLabel(a)) a = { ...a, studentAnswer: "" };
  if (emptyLabel(b)) b = { ...b, studentAnswer: "" };
  const confidence=a.evidenceIds.some(id=>b.evidenceIds.includes(id)) ? jointConfidence(a,b) : null;
  const mark=agreeOnMark(a,b);
  // Without written content, two medium reads need matching positions as well.
  if (a.verdict==="blank" && b.verdict==="blank" && !a.studentAnswer.trim() && !b.studentAnswer.trim()
      && confidence && (confidence==="high" || mark)) {
    return {...a,confidence,studentAnswer:"",expectedAnswer:reference,explanation:"",mark};
  }
  const consistent = a.verdict === "correct" ? equal(a.studentAnswer, reference)
    : a.verdict === "wrong" ? !!a.studentAnswer.trim() && !equal(a.studentAnswer, reference)
    : false;
  // For medium reads require actual ink and preserve case, punctuation and
  // decimal points even where the legacy whole-question comparator is looser.
  const corroborated = confidence==="high" || (
    hasWrittenAnswer(a.studentAnswer) && hasWrittenAnswer(b.studentAnswer) &&
    equivalentPart(a.studentAnswer,b.studentAnswer) &&
    equivalentPart(a.expectedAnswer,reference) && equivalentPart(b.expectedAnswer,reference) &&
    (a.verdict!=="correct" || equivalentPart(a.studentAnswer,reference))
  );
  const agreed = !!reference.trim() && consistent && corroborated &&
    a.verdict === b.verdict && equal(a.studentAnswer, b.studentAnswer) &&
    equal(a.expectedAnswer, reference) && equal(b.expectedAnswer, reference);
  return agreed && confidence ? { ...b, confidence, mark, evidenceIds: [...new Set([...a.evidenceIds, ...b.evidenceIds])] }
    : { ...a, mark, verdict: "uncertain", confidence: "low", explanation: reviewReason(a,b,reference,equal) };
}

// New answer keys use semicolons. Older ones may have numbered groups with
// comma-separated blanks. Never align by value or shift a later blank to fill a gap.
function referenceParts(answer: string, targets: PartPosition[]) {
  const text = answer.trim().replace(/[。；;]$/u, "");
  const split = (s: string, n: number) => {
    if (n === 1) return [s.trim()];
    for (const delimiter of [/[；;\n]/u, /[；;\n,，、]/u, /[；;\s,，、]+/u]) {
      const values = s.split(delimiter).map(v => v.trim());
      if (values.length === n) return values;
    }
    return [];
  };
  const groups = [...text.matchAll(/[（(](\d{1,2})[）)]/gu)];
  // A missing or repeated numbered key does not move the keys for later questions.
  if (groups.length && targets[0].sub && (groups[0].index === 0 || groups.length === new Set(targets.map(t=>t.sub)).size)) {
    const values = new Map<number, string[]>();
    for (const [i, m] of groups.entries()) {
      const sub = Number(m[1]);
      if (values.has(sub)) { values.set(sub, []); continue; }
      const body = text.slice(m.index! + m[0].length, groups[i + 1]?.index).trim().replace(/[，,、；;。]$/u, "");
      values.set(sub, split(body, targets.filter(t => t.sub === sub).length));
    }
    return targets.map(t => values.get(t.sub)?.[Math.max(0, t.blank - 1)] ?? "");
  }
  return split(text, targets.length);
}

const key = (p: PartPosition) => p.sub + ":" + p.blank;
function uniqueReading(parts: PracticePart[], target: PartPosition) {
  const matches = parts.filter(p => key(p) === key(target));
  return matches.length === 1 ? matches[0] : undefined;
}

function reconcileAt(stem:string, sub:number, a:Reading, b:Reading, reference:string, equal=same):Reading {
  const choice=printedChoice(stem,sub,reference);
  if(!choice || a.verdict==="blank" || b.verdict==="blank")return reconcileReading(a,b,reference,equal);
  const left=choice.resolve(a.studentAnswer),right=choice.resolve(b.studentAnswer);
  const first=choice.resolve(a.expectedAnswer),second=choice.resolve(b.expectedAnswer);
  if(!left || !right || !first || !second){
    // Non-letter transcriptions still use the ordinary conservative comparison.
    const result=reconcileReading(a,b,reference,equal);
    if([a,b].some(r=>/^[A-H]\s*[.、:(]/u.test(r.studentAnswer.normalize("NFKC").trim()) && !choice.resolve(r.studentAnswer)))
      return {...result,verdict:"uncertain",confidence:"low",explanation:"选项字母与所附内容未能对应，请对照原卷核对。"};
    return result;
  }
  const result=reconcileReading({...a,studentAnswer:left,expectedAnswer:first},
    {...b,studentAnswer:right,expectedAnswer:second},choice.key,equivalentPart);
  return {...result,studentAnswer:a.studentAnswer,expectedAnswer:result.verdict==="uncertain"?a.expectedAnswer:reference};
}

function reconcileQuestion(subject: PracticePaper["subject"], q: PracticePaper["questions"][number], a: PracticeAnswer, b: PracticeAnswer): PracticeAnswer {
  const first = a.parts ?? [], second = b.parts ?? [];
  const layout = practiceLayout(q.question);
  let targets = layout.targets;
  if (layout.singleResponse || (!targets.length && Math.max(first.length, second.length) < 2)) {
    const sharedPage = a.evidenceIds.some(id => b.evidenceIds.includes(id));
    const confidence=jointConfidence(a,b);
    const work = sharedPage && confidence && subject === "数学" && !first.length && !second.length
      ? checkMathWork(q.question,a,b,q.answer,"medium") : "unknown";
    if (work === "verified" && confidence) return {...b, confidence, questionId:q.id, parts:undefined, expectedAnswer:q.answer,
      mark:agreeOnMark(a,b), evidenceIds:[...new Set([...a.evidenceIds,...b.evidenceIds])]};
    const result = sharedPage ? reconcileAt(q.question, 0, a, b, q.answer) : unresolved();
    if (work === "conflict") return {...result, questionId:q.id, parts:undefined, verdict:"uncertain", confidence:"low",
      explanation:"算式、单位或答句没有核对一致，请对照原卷检查计算过程。"};
    return { ...result, questionId: q.id, parts: undefined };
  }
  // Unnumbered open questions may still contain separately answerable tasks.
  if (!targets.length) {
    targets = [...new Map([...first, ...second].map(({ sub, blank }) => [key({ sub, blank }), { sub, blank }])).values()]
      .sort((x, y) => x.sub - y.sub || x.blank - y.blank);
  }
  const refs = referenceParts(q.answer, targets);
  const parts = targets.map((target, i): PracticePart => {
    const x = uniqueReading(first, target), y = uniqueReading(second, target);
    if (!x || !y || !x.evidenceIds.some(id => y.evidenceIds.includes(id)) || (!target.sub && !target.blank)) {
      return { ...target, studentAnswer: "", expectedAnswer: refs[i] || "", evidenceIds: [], mark: null,
        verdict: "uncertain", confidence: "low", explanation: "缺少两次独立的对应作答，请核对这一处。" };
    }
    const reading = reconcileAt(q.question, target.sub, x, y, refs[i] ?? "", equivalentPart);
    if (!refs[i] && reading.verdict !== "blank") reading.explanation = "参考答案未能对应到这一处，请核对。";
    return { ...reading, ...target };
  });
  const extra = [...first, ...second].some(p => !targets.some(t => key(t) === key(p)));
  const verdict = extra || parts.some(p => p.verdict === "uncertain") ? "uncertain"
    : parts.some(p => p.verdict === "blank") ? "blank"
    : parts.some(p => p.verdict === "wrong") ? "wrong" : "correct";
  return {
    questionId: q.id, parts, verdict, mark: null,
    confidence: verdict === "uncertain" ? "low" : parts.some(p=>p.confidence==="medium") ? "medium" : "high",
    studentAnswer: parts.map(p => p.studentAnswer || "—").join("；"), expectedAnswer: q.answer,
    evidenceIds: [...new Set(parts.flatMap(p => p.evidenceIds))],
    explanation: extra ? "小题或空格数量不一致，请核对原卷。" : "",
  };
}

function equivalentPart(a: string, b: string) {
  // A decimal point or an English capital can change the answer.
  return a.normalize("NFKC").trim() === b.normalize("NFKC").trim() ||
    (/^[+-]?\d+(?:\/\d+)?$/.test(a.trim()) && /^[+-]?\d+(?:\/\d+)?$/.test(b.trim()) && equivalentAnswer(a, b));
}

export function reconcilePractice(paper: PracticePaper, one: PracticeGrade, two: PracticeGrade): PracticeGrade {
  function read(pass: PracticeGrade, questionId: string): PracticeAnswer {
    const matches=pass.answers.filter(a=>a.questionId===questionId);
    return matches.length===1 ? matches[0] : {questionId,...unresolved()};
  }
  const answers=paper.questions.map(q=>reconcileQuestion(paper.subject,q,read(one,q.id),read(two,q.id)));
  const missing=answers.some(a=>a.parts?.length
    ? a.parts.some(p=>!p.evidenceIds.length)
    : !a.evidenceIds.length);
  const blank=answers.some(a=>a.verdict==="blank" || a.parts?.some(p=>p.verdict==="blank"));
  const pending=answers.some(a=>a.verdict==="uncertain");
  return {
    scopeComplete: one.scopeComplete && two.scopeComplete && !missing,
    note: blank || pending ? [blank?"有未答题":"",pending?"有作答待核对":""].filter(Boolean).join("，")
      : [...new Set([one.note, two.note].filter(Boolean))].join("；").slice(0,1500),
    answers,
  };
}

export const practicePassKey = (row:{id:string;version:number}, pass:"one"|"two") =>
  `practice-grade-v5:${row.id}:${row.version}:${pass}`;

// Hydrate the display copy only. The two independent reads already exist for
// older submissions too. Never rerun grading or infer a missing pass from the merge.
export function attachPracticeRounds(result:PracticeGrade,paper:PracticePaper,pages:string[],
  read:(pass:"one"|"two")=>string|undefined,showSolutions:boolean) {
  function load(pass:"one"|"two") {
    const raw=read(pass);
    if (!raw) return [];
    try { return checkedPass(JSON.parse(raw),paper,pages).answers; }
    catch { return []; } // A stale cache entry must not hide the saved result.
  }
  const first=load("one"), second=load("two");
  function snapshot(r?:Reading) {
    if (!r?.evidenceIds.length) return null;
    const {studentAnswer,verdict,confidence,expectedAnswer}=r;
    return {studentAnswer,verdict,confidence,...(showSolutions?{expectedAnswer}:{})};
  }
  function attach(target:Reading, a:Reading|undefined, b:Reading|undefined, ref:string, equal:typeof same) {
    if (target.verdict!=="uncertain" || target.explanation?.startsWith("家长核对")) return;
    target.rounds=[snapshot(a),snapshot(b)];
    if (!a || !b || !target.rounds[0] || !target.rounds[1]) {
      const missing=target.rounds.some(Boolean)?"只有一次能对应到这处作答。":"没有可对照的两次识别记录。";
      const specific=target.explanation && !/^(两次|只有一次|没有可对照|缺少两次)/.test(target.explanation);
      target.explanation=missing+(specific?target.explanation:"请查看原卷。");
    } else if (!target.explanation || target.explanation.startsWith("两次识别或解答尚未一致") || !a.evidenceIds.some(id=>b.evidenceIds.includes(id))) {
      const replay=reconcileReading(a,b,ref,equal);
      target.explanation=replay.verdict==="uncertain" ? replay.explanation
        : "两次结果一致。这份旧卷按当时的规则保留了待核对状态。";
    }
  }
  for (const answer of result.answers) {
    if (answer.verdict!=="uncertain") continue;
    const q=paper.questions.find(q=>q.id===answer.questionId);
    if (!q) continue;
    const a=first.find(r=>r.questionId===q.id), b=second.find(r=>r.questionId===q.id);
    if (!answer.parts?.length) {
      attach(answer,a,b,q.answer,same);
    } else {
      const refs=referenceParts(q.answer,answer.parts);
      for (const [i,part] of answer.parts.entries()) {
        attach(part,uniqueReading(a?.parts??[],part),uniqueReading(b?.parts??[],part),refs[i]??"",equivalentPart);
      }
      if (answer.parts.every(part=>part.verdict!=="uncertain")) attach(answer,a,b,q.answer,same);
    }
  }
}
