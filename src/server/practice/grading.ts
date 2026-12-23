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

function reconcileReading(a: Reading, b: Reading, reference: string, equal = same): Reading {
  // Only normalize explicit blank labels. Illegible handwriting stays uncertain.
  const emptyLabel = (v: Reading) => v.verdict === "blank" && /^(?:空白|未作答|未填写|未答题|未答)$/u.test(v.studentAnswer.trim());
  if (emptyLabel(a)) a = { ...a, studentAnswer: "" };
  if (emptyLabel(b)) b = { ...b, studentAnswer: "" };
  // An explicitly empty space needs matching page evidence, not a matching solution.
  if (a.verdict==="blank" && b.verdict==="blank" && !a.studentAnswer.trim() && !b.studentAnswer.trim()
      && a.confidence==="high" && b.confidence==="high" && a.evidenceIds.some(id=>b.evidenceIds.includes(id))) {
    return {...a,studentAnswer:"",expectedAnswer:reference,explanation:"",mark:agreeOnMark(a,b)};
  }
  const consistent = a.verdict === "correct" ? equal(a.studentAnswer, reference)
    : a.verdict === "wrong" ? !!a.studentAnswer.trim() && !equal(a.studentAnswer, reference)
    : false;
  const agreed = !!reference.trim() && consistent && a.confidence === "high" && b.confidence === "high" &&
    a.verdict === b.verdict && equal(a.studentAnswer, b.studentAnswer) &&
    equal(a.expectedAnswer, reference) && equal(b.expectedAnswer, reference);
  const mark = agreeOnMark(a, b);
  return agreed ? { ...b, mark, evidenceIds: [...new Set([...a.evidenceIds, ...b.evidenceIds])] }
    : { ...a, mark, verdict: "uncertain", confidence: "low", explanation: "两次识别或解答尚未一致，先保留为待确认，可补拍或请家长核对。" };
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

function reconcileQuestion(subject: PracticePaper["subject"], q: PracticePaper["questions"][number], a: PracticeAnswer, b: PracticeAnswer): PracticeAnswer {
  const first = a.parts ?? [], second = b.parts ?? [];
  const layout = practiceLayout(q.question);
  let targets = layout.targets;
  if (layout.singleResponse || (!targets.length && Math.max(first.length, second.length) < 2)) {
    const sharedPage = a.evidenceIds.some(id => b.evidenceIds.includes(id));
    const work = sharedPage && subject === "数学" && !first.length && !second.length
      ? checkMathWork(q.question,a,b,q.answer) : "unknown";
    if (work === "verified") return {...b, questionId:q.id, parts:undefined, expectedAnswer:q.answer,
      mark:agreeOnMark(a,b), evidenceIds:[...new Set([...a.evidenceIds,...b.evidenceIds])]};
    const result = sharedPage ? reconcileReading(a, b, q.answer) : unresolved();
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
    const reading = reconcileReading(x, y, refs[i] ?? "", equivalentPart);
    if (!refs[i] && reading.verdict !== "blank") reading.explanation = "参考答案未能对应到这一处，请核对。";
    return { ...reading, ...target };
  });
  const extra = [...first, ...second].some(p => !targets.some(t => key(t) === key(p)));
  const verdict = extra || parts.some(p => p.verdict === "uncertain") ? "uncertain"
    : parts.some(p => p.verdict === "blank") ? "blank"
    : parts.some(p => p.verdict === "wrong") ? "wrong" : "correct";
  return {
    questionId: q.id, parts, verdict, mark: null, confidence: verdict === "uncertain" ? "low" : "high",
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
