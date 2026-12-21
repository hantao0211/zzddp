import { equivalentAnswer } from "../../domain/grading";
import type { PracticePaper, PracticeGrade, PracticeAnswer, PracticePart } from "../../domain/practice";
import { practiceLayout, type PartPosition } from "../../domain/practice-parts";

type Reading = Omit<PracticeAnswer, "questionId" | "parts">;
const normalize = (v: string) => v.normalize("NFKC").toLowerCase().replace(/[\s，,。.;；：:]/g, "");
const same = (a: string, b: string) => normalize(a) === normalize(b) || equivalentAnswer(a, b);

export function agreeOnMark(a: Reading, b: Reading) {
  const x = a.mark, y = b.mark;
  if (!x || !y || x.photo !== y.photo || !a.evidenceIds.includes(x.photo) || !b.evidenceIds.includes(x.photo) ||
      Math.abs(x.x - y.x) > 35 || Math.abs(x.y - y.y) > 20) return null;
  return { photo: x.photo, x: (x.x + y.x) / 2, y: (x.y + y.y) / 2 };
}

function reconcileReading(a: Reading, b: Reading, reference: string, equal = same): Reading {
  // Only normalize explicit blank labels. Illegible handwriting stays uncertain.
  const emptyLabel = (v: Reading) => v.verdict === "blank" && /^(?:空白|未作答|未填写)$/u.test(v.studentAnswer.trim());
  if (emptyLabel(a)) a = { ...a, studentAnswer: "" };
  if (emptyLabel(b)) b = { ...b, studentAnswer: "" };
  const consistent = a.verdict === "correct" ? equal(a.studentAnswer, reference)
    : a.verdict === "wrong" ? !!a.studentAnswer.trim() && !equal(a.studentAnswer, reference)
    : a.verdict === "blank" && !a.studentAnswer.trim();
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
      if (values.length === n && values.every(Boolean)) return values;
    }
    return [];
  };
  const groups = [...text.matchAll(/[（(](\d{1,2})[）)]/gu)];
  if (groups.length && targets[0].sub && groups.length === new Set(targets.map(t => t.sub)).size) {
    const values = new Map<number, string[]>();
    for (const [i, m] of groups.entries()) {
      const sub = Number(m[1]);
      if (values.has(sub)) return [];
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

function reconcileQuestion(q: PracticePaper["questions"][number], a: PracticeAnswer, b: PracticeAnswer): PracticeAnswer {
  const first = a.parts ?? [], second = b.parts ?? [];
  const layout = practiceLayout(q.question);
  let targets = layout.targets;
  if (layout.singleResponse || (!targets.length && Math.max(first.length, second.length) < 2)) {
    const sharedPage = a.evidenceIds.some(id => b.evidenceIds.includes(id));
    const result = reconcileReading(a, b, layout.singleResponse && !sharedPage ? "" : q.answer);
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
    if (!refs[i]) reading.explanation = "参考答案未能对应到这一处，请核对。";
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
  return {
    scopeComplete: one.scopeComplete && two.scopeComplete,
    note: [...new Set([one.note, two.note].filter(Boolean))].join("；"),
    answers: paper.questions.map(q => reconcileQuestion(q, one.answers.find(a => a.questionId === q.id)!,
      two.answers.find(a => a.questionId === q.id)!)),
  };
}
