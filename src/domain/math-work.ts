// Read only the narrow arithmetic grammar used by written number sentences.
// Keep exact fractions during evaluation so that decimal rounding cannot decide a grade.
type Fraction = { n: bigint; d: bigint };
function decimal(text: string): Fraction | null {
  if (!/^-?\d{1,12}(?:\.\d{1,6})?$/u.test(text)) return null;
  return { n: BigInt(text.replace(".", "")), d: 10n ** BigInt(text.split(".")[1]?.length ?? 0) };
}

function equationValid(expression: string, result: string): boolean | undefined {
  const expected = decimal(result);
  const tokens = expression.match(/\d+(?:\.\d+)?|[()+×÷-]/gu) ?? [];
  if (!expected || !tokens.length || tokens.length > 48 || tokens.join("") !== expression) return;
  let i = 0;
  function parse(min: number): Fraction | null {
    if (i >= tokens.length) return null;
    const token = tokens[i++];
    let left: Fraction | null;
    if (token === "(") {
      left = parse(0);
      if (tokens[i++] !== ")") return null;
    } else {
      left = decimal(token);
    }
    if (!left) return null;
    while (i < tokens.length) {
      const op = tokens[i];
      const priority = op === "+" || op === "-" ? 1 : op === "×" || op === "÷" ? 2 : 0;
      if (priority <= min) break;
      i++;
      const right = parse(priority);
      if (!right) return null;
      const {n,d} = right;
      if (op === "×") left = {n:left.n*n, d:left.d*d};
      else if (op === "÷") left = {n:left.n*d, d:left.d*n};
      else left = {n:left.n*d + (op === "+" ? n : -n)*left.d, d:left.d*d};
    }
    return left;
  }
  const value = parse(0);
  if (!value || i !== tokens.length) return;
  return value.d !== 0n && value.n * expected.d === expected.n * value.d;
}

type Reading = { studentAnswer: string; expectedAnswer: string; verdict: string; confidence: string };
function compact(s: string) {
  return s.normalize("NFKC").replace(/[−﹣]/gu, "-").replace(/\*/gu,"×").replace(/\//gu,"÷").replace(/\s+/gu,"");
}
function quantity(text: string) {
  const match = /^(-?\d+(?:\.\d+)?)(?:\(([\p{Script=Han}]+)\)|([\p{Script=Han}]+))[。.]?$/u.exec(text);
  return match && {value:match[1], unit:match[2] ?? match[3]};
}

function parseWork(text: string) {
  const raw = text.normalize("NFKC").trim();
  if (/\d[ \t]+\d/u.test(raw)) return;
  const original = /^原答:\s*([\s\S]+?)\s*订正:\s*无[。.]?$/u.exec(raw)?.[1] ?? raw;
  const lines = original.replace(/(?<=[)）])\s*答:/gu,";答:").split(/[;,。\n]+/u).map(compact).filter(Boolean);
  if (lines.length < 2 || lines.length > 9) return;
  const answer = /^(?:答:)?([\p{Script=Han}]+)(-?\d+(?:\.\d+)?)([\p{Script=Han}]+)[。.]?$/u.exec(lines.pop()!);
  if (!answer) return;
  const steps: string[] = [];
  let invalid = false;
  let last;
  for (const line of lines) {
    const eq = /^([0-9.+×÷()-]+)=(-?\d+(?:\.\d+)?)(?:\(([\p{Script=Han}]+)\)|([\p{Script=Han}]+))?$/u.exec(line);
    if (!eq || !/[+×÷-]/u.test(eq[1])) return;
    const valid = equationValid(eq[1],eq[2]);
    if (valid === undefined) return;
    invalid ||= !valid;
    last = {value:eq[2],unit:eq[3] ?? eq[4] ?? ""};
    steps.push(eq[1]+"="+last.value+"("+last.unit+")");
  }
  if (!last?.unit) return;
  return {steps:steps.join(";"), phrase:answer[1], value:answer[2], unit:answer[3],
    invalid:invalid || last.value !== answer[2] || last.unit !== answer[3]};
}

function sameTarget(stem: string, a: string, b: string, unit: string) {
  const action = (s: string) => s.replace(/(至少|最多)要(?=[\p{Script=Han}])/gu,"$1");
  if (action(a) === action(b) && ["多少","几"].some(word => action(stem).includes(action(a)+word+unit))) return true;
  const object = (phrase: string) => /^(.+)(?:是|为)$/u.exec(phrase)?.[1];
  const x = object(a), y = object(b);
  if (!x || !y || ![x,y].some(subject=>stem.includes(subject))) return false;
  const noun = /的(?=(?:种植面积|占地面积|面积|体积|长度|宽度|高度|重量|质量|数量|总价|单价)$)/u;
  return x.replace(noun,"") === y.replace(noun,"");
}

// "unknown" leaves unrelated tasks on their original grading path. A concrete
// contradiction must not be overruled by identical verdicts or final numbers.
export function checkMathWork(stem: string, a: Reading, b: Reading, key?: string) {
  if ([a,b].some(r=>r.verdict !== "correct" || r.confidence !== "high")) return "unknown";
  const x = parseWork(a.studentAnswer), y = parseWork(b.studentAnswer);
  if (x?.invalid || y?.invalid) return "conflict";
  if (!x || !y) return "unknown";
  const references = [a.expectedAnswer,b.expectedAnswer,...(key === undefined ? [] : [key])];
  if (references.some(s=>/\d\s+\d/u.test(s))) return "unknown";
  const quantities = references.map(s=>quantity(compact(s)));
  if (quantities.some(q=>!q)) return "unknown";
  if (x.steps !== y.steps || quantities.some(q=>q!.unit !== x.unit || q!.value !== x.value)) return "conflict";
  if (!sameTarget(compact(stem),x.phrase,y.phrase,x.unit)) return x.phrase === y.phrase ? "unknown" : "conflict";
  return "verified";
}
