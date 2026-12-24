import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isCorrectionAssignment } from "../../domain/grading-verification";

// Bundle only reviewed, generic guidance. Never load the incident log or family notes.
declare const __GRADING_GUIDANCE__: string;
const markdown = typeof __GRADING_GUIDANCE__ === "string"
  ? __GRADING_GUIDANCE__ : readFileSync("docs/grading-guidance.md", "utf8");
const sections = new Map<string, string>();
for (const section of markdown.split(/^## /m).slice(1)) {
  const [id, ...body] = section.trim().split(/\r?\n/);
  const text = body.join("\n").trim();
  if (!text || text.length > 400 || sections.has(id)) throw new Error("无效的批改经验条目 " + id);
  sections.set(id, text);
}
function lesson(id: string) {
  const guidance = sections.get(id);
  if (!guidance) throw new Error("缺少批改经验 " + id);
  return { id, version: createHash("sha256").update(guidance).digest("hex").slice(0, 16), guidance };
}
const rewrite = lesson("chinese-word-rewrite");
const dictation = lesson("chinese-dictation");
const enumeration = lesson("math-enumeration");
if (sections.size !== 3) throw new Error("有未登记的批改经验");

// Use only assignment metadata available to the blind reader, never OCR or prior answers.
export function selectGradingLessons({subject, title, requirements}: {subject:string; title:string; requirements:string[]}) {
  const context = [title, ...requirements].join(" ").normalize("NFKC").replace(/\s+/gu, "");
  if (subject === "数学") return [enumeration];
  if (subject !== "语文") return [];
  const selected = [];
  if (isCorrectionAssignment(title.replace(/\s+/gu, ""), requirements.map(r => r.replace(/\s+/gu, "")))) selected.push(rewrite);
  if (/家默|默写|听写/.test(context)) selected.push(dictation);
  return selected;
}
