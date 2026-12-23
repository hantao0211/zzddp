import type { DailyReport, ExtractedHomework } from "./homework";

type Assignment = { title: string; requirement: string; format: string };
const compact = (s: string) => s.normalize("NFKC").replace(/[\s《》〈〉«»「」『』“”"]/gu, "")
  .replace(/(复习[卷单]?|练习[卷单]?|预习单)([1-9]\d{0,2})(?=$|[。.;,、])/gu, "$1($2)");

// A bare “复习第几单元” is a study activity. Require both a written action
// and a named, numbered sheet before overriding a stale reading classification.
export function worksheetTitle(task: Pick<Assignment,"title"|"requirement"> & {format?:string}) {
  const instructions = task.requirement.replace(/第[0-9一二三四五六七八九十、至—-]+题(?:不做|不写|不用做|不用写)/gu,"");
  if (/口头|背诵|朗读|只读|只看|只需复习|无需书面|不.{0,4}(?:写|做|书面|提交|作答)|无额外书面/u.test(instructions)) return null;
  const title = compact(task.title);
  // A shorthand by itself cannot turn reading into a written assignment.
  const normalized = task.format === "written" ? expandShortTitle(title) : title;
  const match = normalized.match(/^(?:完成|做完|做|写完)(?:数学|英语|语文)?(?:第[一二三四五六七八九十0-9]+单元)?(复习[卷单]?|练习[卷单]?|预习单)\(([1-9]\d{0,2})\)[。.]?$/u);
  return match && { name: match[1], number: match[2], key: match[0] };
}

function expandShortTitle(title: string) {
  return title.replace(/^(?:完全)?(?=(?:复习[卷单]?|练习[卷单]?|预习单)\()/u,"完成");
}

function pageHeading(content: string) {
  const heading = compact(content.slice(0,100).split("\n")[0]);
  return heading.match(/^(?:(?:页眉|标题|卷名|题头)[:：]?|练习(?:\d+|\(\d+\))[;、,]?|第[一二三四五六七八九十0-9]+单元)*(复习[卷单]?|练习[卷单]?|预习单)\((\d{1,3})\)/u);
}

// Only the pages submitted for this exact memo entry can disambiguate a short
// title. Preserve the user's wording and let written inspection decide coverage.
export function resolveTargetedWorksheet<T extends Assignment & {subject:string|null}>(
  task:T, pages:()=>ExtractedHomework["pages"],
):T {
  const explicit = resolveWorksheet(task);
  if (!task.subject || !["reading","other"].includes(explicit.format)) return explicit;
  const title = compact(task.title);
  if (expandShortTitle(title) === title) return task;
  const candidate = {...task,format:"written"};
  const sheet = worksheetTitle(candidate);
  if (!sheet) return task;
  let matched = false;
  for (const page of pages()) {
    if (!page.readable || page.subject !== task.subject) continue;
    const heading = pageHeading(page.content);
    if (!heading) continue;
    if (heading[1] !== sheet.name || heading[2] !== sheet.number) return task;
    matched = true;
  }
  return matched ? resolveWorksheet(candidate) : task;
}

export function resolveWorksheet<T extends Assignment>(task: T): T {
  if (task.format === "oral" || task.format === "receipt" || !worksheetTitle(task)) return task;
  // Keep explicit page ranges, exceptions, signatures, etc. Only discard a
  // standalone OCR doubt about the number now specified in the title.
  const clauses = task.requirement.split(/[；;。]/u);
  const keep = clauses.filter(clause =>
    !/^(?:原文|备忘录|清单).{0,24}(?:数字|编号|序号)(?:及其对应范围|和范围|及范围)?(?:需确认|待确认|不清|不明确)$/u.test(clause.trim()) ||
    /页|题|签|订正|除|不做|\d/u.test(clause)
  );
  const updated = keep.length === clauses.length ? task.requirement
    : [task.title, ...keep.filter(s => s.trim() && !/^进行(?:数学|语文|英语)?复习$/u.test(s.trim()))].join("；");
  return {...task, format:"written", requirement:updated};
}

export const WORKSHEET_POLICY = "完成带编号的复习、练习等可能指具体书面题单。核对清单标题、页眉、单元、编号和跨页题号。有无书名号、空格、编号括号都不改变卷号。结合已指定的照片页眉识别简写，不能把卷号当成页码或题量。页眉相符且题号连续的无标题续页一起检查，逐小题核对作答。不能只凭标题或有笔迹就判写完。出现不同卷号、题号断档、漏拍或空题时说明具体位置。";

type Task = DailyReport["tasks"][number];
export function checkWorksheetHeading(task: Task, pages: ExtractedHomework["pages"]): Task {
  const sheet = worksheetTitle(task);
  if (!sheet || task.format !== "written" || !task.evidence.length) return task;
  const ids = new Set(task.evidence.map(e => e.fileId));
  for (const page of pages) {
    if (!ids.has(page.fileId) || !page.readable || page.subject !== task.subject) continue;
    const found = pageHeading(page.content);
    if (!found || found[1] !== sheet.name || found[2] === sheet.number) continue;
    const reason = "照片标题与作业编号不符。要求是" + sheet.name + "（" + sheet.number + "），照片上是" + sheet.name + "（" + found[2] + "）。";
    return {...task, coverage:"uncertain", missing:[...new Set([...task.missing, reason])], inferredScope:undefined,
      writtenCompletion:task.writtenCompletion ? {...task.writtenCompletion,status:"unclear",reason} : null};
  }
  return task;
}
