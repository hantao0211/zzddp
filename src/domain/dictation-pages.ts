type DictationPage = { fileId: string; subject?: string | null; printedPage?: string | null; content?: string; dictationRole?: "wordList" | "answers" | "mixed" | "unknown" };
type DictationTask = { subject: string; title: string; evidence: {fileId:string}[] };

function dictationSection(text: string) {
  // Older OCR can describe handwriting in the preceding, unrelated exercise.
  return text.split(/(?:^|[。；\s])[一二三四五六七八九十]+[、．.]\s*(?:单词)?(?:默写|听写)[：:\s]/u).at(-1) ?? text;
}

function sectionRole(page: DictationPage) {
  if (page.dictationRole && page.dictationRole !== "unknown") return page.dictationRole;
  const text = page.content ?? "";
  const section = dictationSection(text);
  if (/印刷(?:对照表|词表|单词表)|(?:印刷|原词).{0,12}词表|印有.{0,16}英汉对照表/u.test(section)
    && /(?:未见|没有|无)(?:明显)?(?:学生)?手写(?:填写|作答|答案|痕迹)/u.test(section)
    && !/填空|横线|待填|答题格|留空填写/u.test(section)) return "wordList";
  if (/白板手写|手写(?:的)?(?:英语|英文)?(?:单词|词组)|学生默写作答/u.test(text) && !/未见手写|没有手写/u.test(text)) return "answers";
  return "unknown";
}

// Cross-assignment references are candidates for checking words against the photo.
// A page retrieved this way must never become an additional student answer.
export function dictationPagePairs(task: DictationTask, pages: DictationPage[]) {
  const links = new Map<string, Set<string>>();
  if (!/家默|默写|听写/.test(task.title) || /翻译|填空|抄写|问答|阅读理解/.test(task.title)) return links;
  const sameSubject = pages.filter(p => !p.subject || p.subject === task.subject);
  const linked = sameSubject.filter(p => task.evidence.some(e => e.fileId === p.fileId));
  if (task.subject === "语文") {
    for (const answer of linked) {
      const text = answer.content ?? "";
      if (!/手写|默写本/.test(text)) continue;
      const words = [...new Set(Array.from(text.matchAll(/(?:^|[、，；：:;\s])(?:第)?\d{1,2}[.．、）)项词\s]*([\u4e00-\u9fff]{2,4})(?=[、，；。：:;\s）)]|$)/gu), m => m[1]))];
      if (words.length < 4) continue;
      const candidates = sameSubject.filter(p => p.fileId !== answer.fileId && /印刷|教材|识字加油站/.test(p.content ?? "") && !/学生手写词语默写/.test(p.content ?? ""));
      const hits = (p: DictationPage) => words.filter(word => p.content?.includes(word));
      const main = candidates.filter(p => hits(p).length >= Math.max(4, Math.ceil(words.length / 2)));
      if (main.length !== 1) continue;
      const matched = new Set(hits(main[0]));
      const refs = new Set([main[0].fileId]);
      for (const p of candidates) {
        if (/^\d+$/.test(p.printedPage ?? "") && /^\d+$/.test(main[0].printedPage ?? "") &&
          Math.abs(Number(p.printedPage) - Number(main[0].printedPage)) === 1 && hits(p).filter(w => !matched.has(w)).length >= 2) refs.add(p.fileId);
      }
      links.set(answer.fileId, refs);
    }
    return links;
  }
  if (task.subject !== "英语") return links;
  const words = (text:string) => [...new Set(text.toLowerCase().match(/\b[a-z]{2,}\b/g) ?? [])];
  for (const answer of linked.filter(p => ["answers","mixed"].includes(sectionRole(p)))) {
    const written = words(answer.content ?? "");
    const refs = sameSubject.filter(ref => {
      if (sectionRole(ref) !== "wordList" || ref.fileId === answer.fileId) return false;
      const printed = words(dictationSection(ref.content ?? ""));
      const common = written.filter(w => printed.includes(w));
      const anchors = common.filter(w => !["in","the","on","of","for","to","at","an","and"].includes(w));
      if (common.length < 3 || common.length < Math.min(printed.length, written.length)/2) return false;
      if (linked.includes(ref)) return true;
      let last=-1, ordered=0;
      for(const word of anchors){
        const position=printed.indexOf(word);
        if(position>last){last=position;ordered++;}
      }
      return ref.subject === task.subject && common.length >= 4 && common.length >= written.length/2 &&
        ordered >= Math.max(3,Math.ceil(anchors.length*0.75));
    });
    const local = refs.filter(ref => linked.includes(ref));
    if (local.length || refs.length === 1) links.set(answer.fileId, new Set((local.length ? local : refs).map(p=>p.fileId)));
  }
  return links;
}
