type DictationPage = { fileId: string; content?: string; dictationRole?: "wordList" | "answers" | "mixed" | "unknown" };
type DictationTask = { subject: string; title: string; evidence: {fileId:string}[] };

function dictationSection(text: string) {
  // Older OCR can describe handwriting in the preceding, unrelated exercise.
  return text.split(/(?:^|[。；\s])[一二三四五六七八九十]+[、．.]\s*(?:单词)?(?:默写|听写)[：:\s]/u).at(-1) ?? text;
}

function sectionRole(page: DictationPage) {
  if (page.dictationRole) return page.dictationRole;
  const text = page.content ?? "";
  const section = dictationSection(text);
  if (/印刷(?:对照表|词表|单词表)|(?:印刷|原词).{0,12}词表/u.test(section)
    && /(?:未见|没有|无)(?:明显)?(?:学生)?手写(?:作答|答案|痕迹)/u.test(section)
    && !/填空|横线|待填|答题格|留空填写/u.test(section)) return "wordList";
  if (/白板手写|手写(?:英语|英文)?单词|学生默写作答/u.test(text) && !/未见手写|没有手写/u.test(text)) return "answers";
  return "unknown";
}

/** A reference is local to one assignment. The same sheet may contain work for another task. */
export function dictationPagePairs(task: DictationTask, pages: DictationPage[]) {
  const links = new Map<string, Set<string>>();
  if (task.subject !== "英语" || !/默写|听写/.test(task.title) || /翻译|填空|抄写|问答|阅读理解/.test(task.title)) return links;
  const linked = pages.filter(p=>task.evidence.some(e=>e.fileId===p.fileId));
  const words = (text:string) => new Set(text.toLowerCase().match(/\b[a-z]{2,}\b/g) ?? []);
  const answers = linked.filter(p=>sectionRole(p)==="answers" || sectionRole(p)==="mixed");
  for (const ref of linked.filter(p=>sectionRole(p)==="wordList")) {
    const printed = words(dictationSection(ref.content ?? ""));
    for (const answer of answers) {
      const written = words(answer.content ?? "");
      const common = [...written].filter(w=>printed.has(w)).length;
      if (common < 3 || common < Math.min(printed.size,written.size)/2) continue;
      const refs = links.get(answer.fileId) ?? new Set<string>();
      refs.add(ref.fileId); links.set(answer.fileId, refs);
    }
  }
  return links;
}
