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
function normalizeUnits(text: string) {
  // Convert before NFKC flattens superscripts. Never turn cm² or a bare m2 into 平方米.
  return text.replace(/(?<![a-zA-Z])(?:m²|㎡)(?![a-zA-Z0-9])/gu,"平方米").normalize("NFKC");
}
function compact(s: string) {
  return normalizeUnits(s).replace(/[−﹣]/gu, "-").replace(/\*/gu,"×").replace(/\//gu,"÷").replace(/\s+/gu,"");
}
function quantity(text: string) {
  const match = /^(-?\d+(?:\.\d+)?)(?:\(([\p{Script=Han}]+)\)|([\p{Script=Han}]+))[。.]?$/u.exec(text);
  return match && {value:match[1], unit:match[2] ?? match[3]};
}

function parseWork(text: string, stem: string) {
  const raw = normalizeUnits(text).trim();
  if (/\d[ \t]+\d/u.test(raw)) return;
  const original = /^原答:\s*([\s\S]+?)\s*订正:\s*无[。.]?$/u.exec(raw)?.[1] ?? raw;
  const parts = original.replace(/(?<=[)）])\s*答:/gu,";答:").split(/[;。\n]+/u).map(compact).filter(Boolean);
  const lines = parts.flatMap(line=>line.startsWith("竖式") ? [line] : line.split(",")).filter(Boolean);
  if (lines.length < 2 || lines.length > 9) return;
  const answer = /^(?:答:)?([\p{Script=Han}]+)(-?\d.+)$/u.exec(lines.pop()!);
  const final = answer && quantity(answer[2]);
  if (!answer || !final) return;
  let vertical = "";
  const steps: string[] = [];
  let invalid = false;
  let last;
  for (const line of lines) {
    // A two-digit multiplier has two unshifted partial products. Check both,
    // retaining their operands and order even when the side work is transcribed first.
    if (line.startsWith("竖式")) {
      if (vertical) return;
      const v = /^竖式:?(\d{1,6})×([1-9]\d)(?:,部分积(?:依次)?为|:)(\d{1,7})、(\d{1,7})(?:,(?:积|结果)为|、)(\d{1,8})$/u.exec(line);
      if (!v) return;
      const [n,m,ones,tens,total] = v.slice(1).map(Number);
      invalid ||= n*(m%10)!==ones || n*Math.floor(m/10)!==tens || n*m!==total;
      vertical = v.slice(1).join(":");
      continue;
    }
    const eq = /^([0-9.+×÷()-]+)=(-?\d+(?:\.\d+)?)(?:\(([\p{Script=Han}]+)\)|([\p{Script=Han}]+))?$/u.exec(line);
    if (!eq || !/[+×÷-]/u.test(eq[1])) return;
    const valid = equationValid(eq[1],eq[2]);
    if (valid === undefined) return;
    invalid ||= !valid;
    last = {value:eq[2],unit:eq[3] ?? eq[4] ?? ""};
    const expression = eq[1].replace(/^\((\d+×\d+)\)(?=[+-])/u,"$1");
    steps.push(expression+"="+last.value+"("+last.unit+")");
  }
  if (!last?.unit) return;
  if (vertical && !vertical.endsWith(":"+last.value)) return;
  const unit = last.unit === "本" && /(?:多少|几)本(?:图)?书/u.test(stem) && /^本(?:图)?书$/u.test(final.unit) ? "本" : final.unit;
  return {steps:steps.join(";"), vertical, phrase:answer[1], value:final.value, unit,
    invalid:invalid || last.value !== final.value || last.unit !== unit};
}

function sameTarget(stem: string, a: string, b: string, unit: string) {
  const action = (s: string) => s.replace(/还需要$/u,"还要").replace(/还需要(?=多少|几)/gu,"还要").replace(/(至少|最多)要(?=[\p{Script=Han}])/gu,"$1");
  if (action(a) === action(b) && ["多少","几"].some(word => action(stem).includes(action(a)+word+unit))) return true;
  if (unit === "本" && [a,b].every(s=>/^(?:一)?共有$/u.test(s)) && /共有(?:多少|几)本(?:图)?书/u.test(stem)) return true;
  const object = (phrase: string) => /^(.+)(?:是|为)$/u.exec(phrase)?.[1];
  const x = object(a), y = object(b);
  if (!x || !y || ![x,y].some(subject=>stem.includes(subject))) return false;
  const noun = /的(?=(?:种植面积|占地面积|面积|体积|长度|宽度|高度|重量|质量|数量|总价|单价)$)/u;
  return x.replace(noun,"") === y.replace(noun,"");
}

// "unknown" leaves unrelated tasks on their original grading path. A concrete
// contradiction must not be overruled by identical verdicts or final numbers.
export function checkMathWork(stem: string, a: Reading, b: Reading, key?: string, minimum:"high"|"medium"="high") {
  if ([a,b].some(r=>r.verdict !== "correct" ||
    (r.confidence !== "high" && !(minimum==="medium" && r.confidence==="medium")))) return "unknown";
  const x = parseWork(a.studentAnswer, stem), y = parseWork(b.studentAnswer, stem);
  if (x?.invalid || y?.invalid) return "conflict";
  if (!x || !y) return "unknown";
  const references = [a.expectedAnswer,b.expectedAnswer,...(key === undefined ? [] : [key])];
  if (references.some(s=>/\d\s+\d/u.test(s))) return "unknown";
  const quantities = references.map(s=>quantity(compact(s)));
  if (quantities.some(q=>!q)) return "unknown";
  if (x.vertical !== y.vertical || x.steps !== y.steps || quantities.some(q=>q!.unit !== x.unit || q!.value !== x.value)) return "conflict";
  if (!sameTarget(compact(stem),x.phrase,y.phrase,x.unit)) return x.phrase === y.phrase ? "unknown" : "conflict";
  return "verified";
}
