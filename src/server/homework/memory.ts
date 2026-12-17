import { examMethodText, examReread } from "../../domain/assessment";
import { columnLessonCatalog } from "./grading-lessons";
import { COPY_COLUMN_CHECK, isChineseCopying } from "../../domain/copy-column-check";
import { createHash, randomUUID } from "node:crypto";
import { isHomeworkRule, type HomeworkRuleKind, type HomeworkRule, MemoryCandidateSchema, type LearnedMemory, type MemoryCandidate, type KnowledgeCatalog, type ConfirmedKnowledgeExample } from "../../domain/memory";
import { ClarificationActionSchema } from "../../domain/clarifications";
import { HomeworkError, type HomeworkStore, type UploadRow } from "./store";
import { effectiveMemo, sourceHash, type NoteRow } from "./memo-context";
import type { ChatInput } from "../../domain/assistant";

type MemoryRow = { id: string; kind: MemoryCandidate["kind"]; trigger_text: string; trigger_key: string; subject: MemoryCandidate["subject"]; summary: string; source_quote: string; source_date: string; status: string; replaces_id: string | null; created_at: string };
const key = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[\s“”"'‘’＋+]/g, "");
const abbreviationKey = (text: string) => key(text.split(/[+＋\s（(<【\[]/u)[0].replace(/(?:N|数字|课号|页码|序号|[0-9零〇一二三四五六七八九十百]+)$/u, ""));
// A pointer to today's page is useful task context, not a general rule for future uploads.
export function isReusableMemoryEvidence(evidence: string) {
  const localPointer = /(?:这|那|今|当|本)(?:一|天|次)?(?:张|幅|份|页|次|天).{0,12}(?:图|照片|作业|预习|内容)|(?:图|照片).{0,8}(?:里|里面|上的|拍的|对应)/u.test(evidence);
  const explicitRule = /以后|今后|下次|每次|通常|一般|一直|习惯|简称|缩写|后面.{0,8}(?:数字|课号|页码)|(?:表示|代表).{0,20}(?:对应|数字|课号|页码)/u.test(evidence);
  return !localPointer || explicitRule;
}
const numeral = (text: string) => {
  if (/^\d+$/.test(text)) return Number(text);
  const digits: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  let total = 0, digit = 0;
  for (const character of text) {
    if (character in digits) digit = digits[character];
    else { total += (digit || 1) * ({ 十: 10, 百: 100, 千: 1000 }[character] || 0); digit = 0; }
  }
  return total + digit;
};
export function isReusableAbbreviationEvidence(evidence: string) {
  // A corrected reading teaches us about this instance, not a permanent replacement of digits.
  if (/(?:误识别|误读|误认|识别错|识别有误|看错|认错|漏识别|漏认|漏掉|写得?[^。！？]{0,8}潦草|被[^。！？]{0,12}(?:认|看|识别)成)/u.test(evidence)) return false;
  const numbers = "[0-9零〇一二两三四五六七八九十百千]+";
  const pairs = new RegExp(`(?:预|复|默|背|抄|读)\\s*[“‘\"']?(${numbers})[”’\"']?[^。！？\\n]{0,40}?第\\s*(${numbers})\\s*课`, "gu");
  return [...evidence.normalize("NFKC").matchAll(pairs)].every(pair => numeral(pair[1]) === numeral(pair[2]));
}
const reusable = (memory: { kind: MemoryCandidate["kind"]; sourceQuote: string; summary: string }) => isReusableMemoryEvidence(memory.sourceQuote) && (memory.kind !== "memo_abbreviation" || isReusableAbbreviationEvidence(memory.sourceQuote) && isReusableAbbreviationEvidence(memory.summary));
const view = (row: MemoryRow): LearnedMemory => ({ id: row.id, kind: row.kind, trigger: row.trigger_text, summary: row.summary, subject: row.subject, sourceQuote: row.source_quote, sourceDate: row.source_date, createdAt: row.created_at });
const tokens = (text: string) => {
  const result = new Set(text.toLowerCase().match(/[a-z]+|\d+/g) || []);
  const stop = new Set(["什么", "怎么", "这个", "那个", "我的", "我们", "你们", "可以", "一下", "小助", "助手", "系统"]);
  for (const part of text.match(/[\p{Script=Han}]+/gu) || []) for (let i = 0; i < part.length - 1; i++) if (!stop.has(part.slice(i, i + 2))) result.add(part.slice(i, i + 2));
  return [...result].slice(0, 100);
};

// Named conventions apply to the matching assignment; other subject-wide rules keep their scope.
export function gradingRuleApplies(trigger: string, context: string) {
  if (/家默|家庭默写/.test(trigger)) {
    const requirements=context.replace(/(?:不要求|不用|不必|无需|不需要)(?:按|对照|比对|核对)(?:指定|给定|原)?(?:词表|原词|拼音)/g,"");
    return /家默|家庭默写/.test(context) && !/(?:按|对照|比对|核对)(?:指定|给定|原)?(?:词表|原词|拼音)|看拼音写词/.test(requirements);
  }
  if (/抄写|誊写/.test(trigger)) return /抄写|誊写/.test(context);
  if (["单词默写","短语翻译","竖式计算","应用题"].includes(trigger)) return context.includes(trigger);
  return true;
}

export function reviewConvention(subject: string, title: string, quote: string) {
  if(!statesConvention(quote,quote) || !isReusableMemoryEvidence(quote) || /不要记|不用记|不必记|这道题|这个词|这张图|这次/.test(quote)) return;
  if(/以后|今后|每次|我们家|通常/.test(quote) && /检查|核对|区分|对照|辨认/.test(quote)) {
    const scopes = subject==="英语" ? ["单词默写","短语翻译"] : subject==="数学" ? ["竖式计算","应用题"] : [];
    const matched=scopes.filter(scope=>title.includes(scope) && quote.includes(scope));
    if(matched.length===1 && !/[“”「」]|第[一二三四五六七八九十\d]+[题项词]/.test(quote)) return matched[0];
  }
  if (subject !== "语文" ||
      !/错别字|字形|词语写法|字词写法/.test(quote) ||
      !/以后|今后|每次|我们家|这[种类]|主要[查看]|只(?:判定|判断|检查|查|核对)/.test(quote) ||
      /不要记|不必记|不用记|这个词|这道题|第[一二三四五六七八九十\d]+[题项词]/.test(quote)) return;
  const trigger = /家默|家庭默写/.test(title) && /家默|家庭默写/.test(quote) ? "家默" :
    /抄写|誊写/.test(title) && /抄写|誊写/.test(quote) ? "抄写" : undefined;
  return trigger && gradingRuleApplies(trigger,title) ? trigger : undefined;
}

// A model may quote just the affirmative words inside a question or a denial.
function statesConvention(message: string, quote: string) {
  const start = message.indexOf(quote);
  if (start < 0) return false;
  const prefix = message.slice(0, start).split(/[。！？!?；;\n]/u).pop() || "";
  const tail = /[。！？!?；;\n]$/u.test(quote) ? "" : message.slice(start + quote.length).match(/^[^。！？!?；;\n]*[。！？!?；;]?/u)?.[0] || "";
  // A follow-up asking why the system forgot a stated convention is a separate speech act.
  const asksAboutApplication = /^[，,]\s*(?:[^。！？?，,]{0,24}[，,]\s*)?为什么(?:系统|小步)/u.test(tail);
  const suffix = asksAboutApplication && !/假设|比如|举例|并非|不是说|没说过/u.test(tail) ? "" : tail;
  return !/[?？]|(?:并非|并不是|不是说|没说过|假设|假如|比如|举例|是不是|是否|能不能)/u.test(prefix + quote + suffix);
}

export function rememberCandidates(store: Pick<HomeworkStore, "db" | "transaction" | "now">, candidates: MemoryCandidate[], question: string, date: string, history: ChatInput["history"] = [], canTeachJudgment = false) {
  const saved: LearnedMemory[] = [], notices: string[] = [];
  if (/(不要|不用|别|无需|不必|不需要).{0,10}(记住|记忆|保存|记录)|(只是|仅仅|仅).{0,8}(例子|举例)/u.test(question)) return { saved, notices };
  store.transaction(() => {
    for (const input of candidates) {
      const parsed = MemoryCandidateSchema.safeParse(input);
      if (!parsed.success) { notices.push("有一条记忆缺少明确依据，未保存。"); continue; }
      const candidate = parsed.data;
      if (candidate.kind === "memo_abbreviation" && (!isReusableAbbreviationEvidence(candidate.evidenceQuote) || !isReusableAbbreviationEvidence(candidate.summary) || !isReusableAbbreviationEvidence(question))) { notices.push("这是本次识别的纠正，不会保存为把一个课号替换成另一个课号的简称规则；作业内容通过修改预览确认。"); continue; }
      if (!isReusableMemoryEvidence(candidate.evidenceQuote)) { notices.push("这次的作业对应关系只用于当前说明，不保存为长期简称规则。"); continue; }
      if (isHomeworkRule(candidate.kind)) {
        if (!canTeachJudgment) { notices.push("跨作业的判定约定由家长确认。"); continue; }
        const quote = candidate.evidenceQuote;
        if (/[?？]|是不是|能不能|是否|为什么|例如|比如|假设|假如|举例|可能是|好像/u.test(quote) ||
            !/^(?:(?:这类|这种|语文|词语)?抄写)(?:的要求)?.{0,25}(?:主要|只)(?:查|检查|核对)(?:错别字|字形|字词写法)|这(?:种|类)(?:语文)?(?:家默|家庭默写|听写|默写)[，,：:\s]*只(?:判定|判断|检查|查|核对)|(?:我们家(?:的)?|这[种类])(?:语文)?(?:家默|家庭默写|抄写).{0,12}(?:主要|只)(?:查|看|检查|核对)|以后|今后|每次|每逢|惯例|我们(?:家|班)(?:的)?.{0,16}(?:用|按|看)|通常|一般|一直|一律|平时|习惯|默认|表示|代表|约定|凡是|统一|只要|只用于|只记录|都用|总是|按.+为准/u.test(quote)) {
          notices.push("这段说明仅供本次讨论，尚未保存为跨作业的判定约定。"); continue;
        }
        // Only the confirmed convention itself can reach a later review.
        candidate.summary = quote;
      }
      const confirmation = candidate.confirmationQuote;
      const confirmed = !!confirmation && question.includes(confirmation) && /^(对|是的|没错|正确|就是|确认|记住|好的|好，|OK|ok|嗯|你说得对|理解对了)/u.test(confirmation);
      const earlier = history.slice(-8).filter((m) => m.role === "user").some((m) => m.content.includes(candidate.evidenceQuote)) || !!history.filter((m) => m.role === "assistant").at(-1)?.content.includes(candidate.evidenceQuote);
      if (isHomeworkRule(candidate.kind)) {
        const direct = statesConvention(question, candidate.evidenceQuote);
        const reply = /^(?:对|是的|没错|正确|就是这样|确认|记住|好的|好|嗯|OK|你说得对|理解对了)[。！!，,\s]*$/iu.test(question.trim());
        const previous = history.at(-1);
        if (!direct && !(reply && confirmed && previous && previous.content.includes(candidate.evidenceQuote))) {
          notices.push("尚未取得家长对这条跨作业约定的明确说明。"); continue;
        }
      }
      if (!question.includes(candidate.evidenceQuote) && !(confirmed && earlier)) { notices.push("有一条记忆尚未得到你的明确说明或确认，未保存。"); continue; }
      if (!confirmed && candidate.kind === "memo_abbreviation" && /是什么|是啥|什么意思|代表什么|是不是|是否|怎么|如何|能不能/u.test(candidate.evidenceQuote)) { notices.push("这次仍是在提问，尚未作为已确认知识保存。"); continue; }
      const value = parsed.data, triggerKey = value.kind === "memo_abbreviation" ? abbreviationKey(value.trigger) : key(value.trigger);
      if (!triggerKey) { notices.push("有一条记忆缺少明确的检索关键词，未保存。"); continue; }
      const matching = store.db.prepare("SELECT * FROM learned_memories WHERE status='active' AND kind=? AND trigger_key=? AND subject IS ? ORDER BY rowid DESC LIMIT 1").get(value.kind, triggerKey, value.subject) as MemoryRow | undefined;
      const existing = value.replacesMemoryId ? store.db.prepare("SELECT * FROM learned_memories WHERE id=? AND status='active'").get(value.replacesMemoryId) as MemoryRow | undefined : matching;
      if (existing && existing.subject === value.subject && existing.kind === value.kind && key(existing.summary) === key(value.summary)) continue;
      if ((existing && existing.id !== value.replacesMemoryId) || (!existing && value.replacesMemoryId) || (existing && (existing.kind !== value.kind || existing.subject !== value.subject)) || (matching && existing?.id !== matching.id)) { notices.push("这次说明与已有记忆的版本不一致，未自动替换。请指出需要更正的那条记忆。"); continue; }
      const count = store.db.prepare("SELECT COUNT(*) AS n FROM learned_memories WHERE status='active'").get() as { n: number };
      if (!existing && count.n >= 500) { notices.push("已积累较多记忆，请先整理不再适用的内容；已有记忆仍保留。"); continue; }
      const id = randomUUID(), time = new Date(store.now()).toISOString();
      if (existing) store.db.prepare("UPDATE learned_memories SET status='superseded',updated_at=? WHERE id=?").run(time, existing.id);
      const sourceQuote = question.includes(value.evidenceQuote) ? value.evidenceQuote : `${value.evidenceQuote}\n用户确认：${confirmation}`;
      store.db.prepare("INSERT INTO learned_memories(id,kind,trigger_text,trigger_key,subject,summary,source_quote,source_date,replaces_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(id, value.kind, value.trigger, triggerKey, value.subject, value.summary, sourceQuote, date, existing?.id || null, time, time);
      saved.push(view(store.db.prepare("SELECT * FROM learned_memories WHERE id=?").get(id) as MemoryRow));
    }
  });
  return { saved, notices: [...new Set(notices)] };
}

export class LearnedMemories {
  constructor(private store: HomeworkStore) {}
  list(): LearnedMemory[] { return (this.store.db.prepare("SELECT * FROM learned_memories WHERE status='active' ORDER BY rowid DESC LIMIT 500").all() as MemoryRow[]).map(view); }
  catalog(): KnowledgeCatalog {
    const active = this.store.db.prepare("SELECT * FROM learned_memories WHERE status='active' ORDER BY rowid DESC").all() as MemoryRow[];
    const archived = this.store.db.prepare("SELECT * FROM learned_memories WHERE status!='active' ORDER BY rowid DESC LIMIT 500").all() as MemoryRow[];

    const hasUses=this.store.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='exam_reading_uses'").get();
    const countUses=hasUses ? this.store.db.prepare(`SELECT count(DISTINCT p.exam_id) n FROM exam_reading_uses u
      JOIN exam_pages p ON u.page_id=p.id WHERE u.explanation_id=? AND u.method=?`) : null;
    const examChecks = this.hasExamFeedback() ? this.store.db.prepare(`
      SELECT f.id,f.learned_subject subject,f.note,f.result,p.number page
      FROM exam_explanations f JOIN exam_questions q ON q.id=f.question_id
      JOIN exam_pages p ON p.id=q.page_id WHERE f.learned_subject IS NOT NULL
      ORDER BY f.rowid DESC`).all().flatMap(row => {
        const parsed = examReread.safeParse(JSON.parse(String(row.result)));
        if (!parsed.success || !parsed.data.located || !parsed.data.check || !parsed.data.evidence) return [];
        const {check, evidence} = parsed.data;
        const method=examMethodText(check,evidence,parsed.data.proposedMethod);
        return [{id:String(row.id), subject:String(row.subject), page:Number(row.page), subsequentExams:Number(countUses?.get(row.id,method)?.n ?? 0), note:String(row.note),
          method, evidence}];
      }) : [];
    const uses = this.gradingUses();
    const origins=new Map(this.store.db.prepare("SELECT memory_id,run_id,question_id FROM grading_rule_origins").all().map(row=>[String(row.memory_id),{runId:String(row.run_id),questionId:String(row.question_id)}]));
    const photoChecks = [...this.store.feedback.lessons.catalog(),...columnLessonCatalog(this.store.db)];
    return {
      ...(examChecks.length ? {examChecks} : {}),
      ...(photoChecks.length ? {photoChecks} : {}),
      rules: active.map(view).filter(reusable).map(rule => {
        if(rule.kind !== "homework_grading") return rule;
        const days=new Map<string,{date:string;title:string;runId:string}>();
        for(const use of uses) if(use.id===rule.id && use.date>rule.sourceDate)
          days.set(JSON.stringify([use.date,use.title]),{date:use.date,title:use.title,runId:use.runId});
        return {...rule,gradingOrigin:origins.get(rule.id),gradingUses:[...days.values()]};
      }),
      corrections: this.corrections(),
      history: [...active.filter(r => !reusable(view(r))), ...archived].map(r => {
        const memory = view(r);
        const status = r.status === "active" ? "excluded" as const : r.status === "superseded" ? "superseded" as const : "revoked" as const;
        const reason = !isReusableMemoryEvidence(memory.sourceQuote) ? "这条只说明当次照片或作业的对应关系，不作为跨作业的长期规则。" : memory.kind === "memo_abbreviation" && (!isReusableAbbreviationEvidence(memory.sourceQuote) || !isReusableAbbreviationEvidence(memory.summary)) ? "识字或课号纠正只适用于当次记录，不能作为替换课号的简称规则。" : status === "superseded" ? "已有较新的解释，不再调用这一版。" : "已停用，不再用于后续识别和问答。";
        return { ...memory, status, reason };
      }),
    };
  }
  recall(question: string) {
    const terms = tokens(question), normalized = key(question);
    return this.list().filter(reusable).map((memory, order) => {
      const text = `${memory.trigger} ${memory.summary}`.toLowerCase();
      const trigger = memory.kind === "memo_abbreviation" ? abbreviationKey(memory.trigger) : key(memory.trigger);
      const score = (trigger && normalized.includes(trigger) ? 10 : 0) + terms.filter((t) => text.includes(t)).length + (memory.kind === "learning_preference" || memory.kind === "usage_preference" ? 1 : 0);
      return { memory, score, order };
    }).filter((r) => r.score > 0).sort((a, b) => b.score - a.score || a.order - b.order).slice(0, 8).map((r) => r.memory);
  }
  remember(candidates: MemoryCandidate[], question: string, date: string, history: ChatInput["history"] = [], canTeachJudgment = false) {
    return rememberCandidates(this.store, candidates, question, date, history, canTeachJudgment);
  }
  private hasExamFeedback() {
    return !!this.store.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='exam_explanations'").get();
  }
  revoke(id: string) {
    const memory = this.store.db.prepare("SELECT id FROM learned_memories WHERE id=?").get(id);
    if (!memory && this.hasExamFeedback() && this.store.db.prepare("UPDATE exam_explanations SET learned_subject=NULL WHERE id=? AND learned_subject IS NOT NULL").run(id).changes) return {revoked:true};
    if (!memory && this.store.db.prepare("UPDATE grading_column_lessons SET disabled=1 WHERE id=? AND disabled=0").run(id).changes) return {revoked:true};
    if (!memory && this.store.feedback.lessons.revoke(id)) return {revoked:true};
    if (!memory) throw new HomeworkError(404, "没有找到这条记忆。");
    this.store.db.prepare("UPDATE learned_memories SET status='revoked',updated_at=? WHERE id=?").run(new Date(this.store.now()).toISOString(), id);
    return { revoked: true };
  }
  private corrections(): ConfirmedKnowledgeExample[] {
    const notes = this.store.db.prepare(`SELECT c.* FROM clarifications c JOIN uploads u ON u.id=c.memo_id
      WHERE c.undone_at IS NULL AND u.kind='memo' AND u.result IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM clarifications newer WHERE newer.memo_id=c.memo_id AND newer.entry_index=c.entry_index AND newer.undone_at IS NULL AND newer.rowid>c.rowid)
      ORDER BY c.rowid DESC LIMIT 12`).all() as NoteRow[];
    return notes.flatMap((note) => {
      try {
        const memo = this.store.upload(note.memo_id) as UploadRow, data = effectiveMemo(this.store, memo);
        const original = data.original.assignments[note.entry_index];
        if (!original || sourceHash(original) !== note.source_hash) return [];
        const current = data.result.assignments[note.entry_index], action = ClarificationActionSchema.parse(JSON.parse(note.payload));
        const small = (a: typeof original) => ({ subject: a.subject, title: a.title, requirement: a.requirement.slice(0, 500), format: a.format });
        return [{ id: note.id, sourceDate: memo.date, original: small(original), corrected: small(current), explanation: action.userQuote }];
      } catch { return []; }
    });
  }
  forJudgment(kind: HomeworkRuleKind, subjects: readonly string[], context = ""): HomeworkRule[] {
    const rows = this.store.db.prepare("SELECT * FROM learned_memories WHERE status='active' AND kind=? ORDER BY rowid DESC").all(kind) as MemoryRow[];
    const text = key(context);
    const rules = rows.filter(row => (row.subject === null || subjects.includes(row.subject)) && reusable(view(row)) && (kind !== "homework_grading" || gradingRuleApplies(row.trigger_text,context)))
      .map(row => ({ row, relevance: text.includes(row.trigger_key) ? 2 : tokens(row.trigger_text).some(token => text.includes(token)) ? 1 : 0 }))
      .sort((a, b) => b.relevance - a.relevance)
      .slice(0, 20)
      .map(({row}) => ({ subject: row.subject, convention: row.summary }));
    if (kind === "homework_grading" && subjects.some(subject => isChineseCopying(subject, context)) &&
        this.store.db.prepare("SELECT 1 FROM grading_column_lessons WHERE subject='语文' AND disabled=0").get()) {
      rules.push({subject:"语文",convention:COPY_COLUMN_CHECK});
    }
    return rules;
  }
  // Resolve frozen text against the version active when the run was created.
  gradingUses(runId?:string) {
    const rows = this.store.db.prepare(`SELECT DISTINCT m.id,m.source_quote quote,m.trigger_text trigger,m.source_date sourceDate,
      r.id runId,r.date,json_extract(r.source,'$.title') title,
      json_extract(r.source,'$.requirements') requirements
      FROM grading_runs r JOIN json_each(r.source,'$.familyRules') f
      JOIN learned_memories m ON m.kind='homework_grading' AND m.summary=json_extract(f.value,'$.convention')
      AND m.subject IS json_extract(f.value,'$.subject') AND (m.subject IS NULL OR m.subject=json_extract(r.source,'$.subject'))
      AND m.created_at<=r.created_at AND (m.status='active' OR r.created_at<m.updated_at)
      WHERE r.active=1 AND r.status='done' AND r.result IS NOT NULL
      AND json_array_length(r.result,'$.questions')>0 ${runId ? 'AND r.id=?' : ''}
      ORDER BY r.date DESC,r.rowid DESC`).all(...runId ? [runId] : []) as {
        id:string; quote:string;trigger:string;sourceDate:string;runId:string;date:string;title:string;requirements:string|null
      }[];
    const scoped=rows.filter(r=>gradingRuleApplies(r.trigger,[r.title,...JSON.parse(r.requirements || "[]")].join(" ")));
    const matches=new Map<string,number>();
    const identity=(row:typeof rows[number])=>JSON.stringify([row.runId,row.quote]);
    for (const row of scoped) matches.set(identity(row),(matches.get(identity(row)) ?? 0)+1);
    return scoped.filter(row=>matches.get(identity(row))===1);
  }

  reviseGradingRule(id:string, quote:string) {
    if(!isReusableMemoryEvidence(quote)) throw new HomeworkError(400,"这段说明指向当次作业，请写明以后适用的检查方法。");
    return this.store.transaction(() => {
      const row=this.store.db.prepare("SELECT * FROM learned_memories WHERE id=? AND status='active' AND kind='homework_grading'").get(id) as MemoryRow|undefined;
      if(!row) throw new HomeworkError(409,"约定已更新，请刷新后再编辑。");
      if(key(row.summary)===key(quote)) return {saved:true};
      const now=new Date(this.store.now());
      const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai"}).format(now);
      this.store.db.prepare("UPDATE learned_memories SET status='superseded',updated_at=? WHERE id=?").run(now.toISOString(),id);
      this.store.db.prepare(`INSERT INTO learned_memories(id,kind,trigger_text,trigger_key,subject,summary,source_quote,source_date,replaces_id,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(randomUUID(),row.kind,row.trigger_text,row.trigger_key,row.subject,quote,quote,date,id,now.toISOString(),now.toISOString());
      return {saved:true};
    });
  }
  forRecognition() {
    const rules = this.list().filter((m) => m.kind === "memo_abbreviation" && reusable(m)).slice(0, 20), corrections = this.corrections();
    const revision = createHash("sha256").update(JSON.stringify({ rules, corrections })).digest("hex").slice(0, 20);
    return { rules, corrections, revision, boundary: "这些是这个孩子的已提炼知识和确认过的纠正案例。规则只在当前图片与科目上下文相符时适用；识字纠正案例中original是旧识别，不一定是孩子原文，corrected才是用户确认的当次含义。漏字、漏数字不构成简称规则，不能把一个课号永久替换成另一个，不能把历史课号固定套用于本次数字。当前清晰图片和新的明确说明优先；有矛盾就保留不确定。证据ID必须来自本次页面，不能引用记忆或旧案例ID作为本次图片证据。" };
  }
}
