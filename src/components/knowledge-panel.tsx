import { useState } from "react";
import { learningMethods } from "@/domain/learning-methods";
import styles from "./knowledge-panel.module.css";
import { Brain, ClipboardCheck, History, PauseCircle, CircleCheck } from "lucide-react";
import { homeworkRuleLabels, isHomeworkRule, type KnowledgeCatalog } from "@/domain/memory";
export function KnowledgePanel({ knowledge, busy, revoke }: { knowledge: KnowledgeCatalog; busy: boolean; revoke: (id: string) => void }) {
  const { rules, corrections, history } = knowledge;
  const [section, setSection] = useState<"family" | "methods" | "notes" | "history">("family");
  const sections = [
    { id: "family", label: "家庭记忆", count: rules.length + (knowledge.photoChecks?.length ?? 0) },
    { id: "methods", label: "系统检查方法", count: learningMethods.reduce((sum, topic) => sum + topic.checks.length, 0) },
    { id: "notes", label: "近期作业说明", count: corrections.length },
    { id: "history", label: "历史记忆", count: history.length },
  ] as const;
  return <div className="knowledge-panel">
    <div className={styles.sections} role="group" aria-label="知识记忆分类">
      {sections.map(item => <button type="button" key={item.id} aria-pressed={section === item.id}
        onClick={() => setSection(item.id)}>{item.label}<strong>{item.count}</strong></button>)}
    </div>
    {section === "methods" && <section className="card">
      <h2><ClipboardCheck aria-hidden="true" />系统检查方法</h2>
      <p>小步在对应的作业、试卷和阅读场景中使用这些方法。展开可看具体怎么检查。</p>
      {learningMethods.map(topic => <details key={topic.topic} className={styles.topic}>
        <summary>{topic.topic}<small>{topic.checks.length} 项</small></summary>
        <ul>{topic.checks.map(check => <li key={check}>{check}</li>)}</ul>
      </details>)}
    </section>}
    {section === "family" && <>
    <section className="card"><h2><Brain aria-hidden="true" />家庭约定</h2><p>简称用于识别备忘录。家长确认的作业约定，会在相应科目的匹配、完成检查或批改中使用。</p>{rules.length ? rules.map(memory => <article className="admin-day" key={memory.id}><div><h3>{memory.trigger}</h3>{isHomeworkRule(memory.kind) && <small>{memory.subject || "各科"} · {homeworkRuleLabels[memory.kind]}</small>}<p>{memory.summary}</p><details><summary>查看依据</summary><p>{memory.sourceQuote}</p><small>{memory.sourceDate}</small></details></div><button className="button primary plum-action" disabled={busy} onClick={() => revoke(memory.id)}><PauseCircle aria-hidden="true" size={18} />停用这条知识</button></article>) : <p className="knowledge-empty">暂无已启用的家庭约定。</p>}</section>
    {!!knowledge.photoChecks?.length && <section className="card"><h2><Brain aria-hidden="true" />从照片复查中学到的经验</h2>
      {knowledge.photoChecks.map(check => <article className="admin-day" key={check.id}><div><h3>{check.subject} · {check.family}</h3><p>{check.description}</p>
        <details><summary>查看依据</summary><p>{check.date} · 原件第{check.page}页 · {check.excerpt}</p></details></div>
        <button className="button primary plum-action" disabled={busy} onClick={()=>revoke(check.id)}><PauseCircle size={18}/>停用这条经验</button></article>)}</section>}
    </>}
    {section === "notes" && <section className="card"><h2><ClipboardCheck aria-hidden="true" />已确认的作业说明</h2><p>这些说明已参与作业整理，后续识别也会参考最近的纠正案例。具体照片、页码和课号仅适用于对应作业。</p>{corrections.length ? corrections.map(note => <article className="knowledge-example" key={note.id}><div><CircleCheck aria-hidden="true" size={20} /><h3>{note.corrected.subject} · {note.corrected.title}</h3><span className="knowledge-scope">{note.sourceDate} 的作业</span></div><p>{note.corrected.requirement}</p><details><summary>查看原识别和说明依据</summary><p>原识别：{note.original.title} · {note.original.requirement}</p><p>说明原话：{note.explanation}</p><a href={`/?studyDate=${note.sourceDate}`}>打开这一天的作业</a></details></article>) : <p className="knowledge-empty">暂无当前有效的作业说明。</p>}<small>这里展示最近12项当前有效说明，完整记录可在对应日期的作业详情查看。</small></section>}
    {section === "history" && <section className="card"><h2><History aria-hidden="true" />历史记忆</h2><p>停用、更正或不适合跨作业复用的内容仍保留依据，不会继续作为长期规则调用。</p>{history.length ? history.map(memory => <article className="knowledge-example knowledge-history" key={memory.id}><div><PauseCircle aria-hidden="true" size={20} /><h3>{memory.trigger}</h3><span className="knowledge-scope">{memory.status === "revoked" ? "已停用" : memory.status === "superseded" ? "已更新为新版" : "不作长期规则"}</span></div><p>{memory.reason}</p><details><summary>查看历史内容与依据</summary><p>{memory.summary}</p><p>{memory.sourceQuote}</p><small>{memory.sourceDate}</small></details></article>) : <p className="knowledge-empty">暂无历史记忆。</p>}</section>}
  </div>;
}
