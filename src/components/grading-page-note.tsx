import { ChevronDown } from "lucide-react";
import { gradingPageNote } from "@/domain/grading-page-note";

export function GradingPageNote({note, page}: {note:string; page:boolean}) {
  const {observations,groups}=gradingPageNote(note);
  if (!groups.length && !observations.length) return null;
  const context = observations.length > 0 && <div className="grade-observations">
    {observations.map((text,i)=><p key={i}>{text}</p>)}
  </div>;
  const contents = <>
    {!!groups.length && <section className="grade-unread" aria-label="未完整识别的内容">
      <h4>未完整识别的内容</h4>
      <p>这些地方还没核对清楚，不代表写错了。</p>
      {groups.map(({location,entries})=><details key={location}>
        <summary>
          <strong>{location}</strong>
          <span>{entries[0].text}</span>
          <small>{entries.length} 条</small>
          <ChevronDown size={16} aria-hidden="true"/>
        </summary>
        <ul>{entries.map(({label,text},i)=><li key={i}>
          {label && <span>{label}</span>}<div>{text}</div>
        </li>)}</ul>
      </details>)}
    </section>}
    {context && groups.length ? <details className="grade-observation-toggle">
      <summary>查看批改依据</summary>{context}
    </details> : context}
  </>;
  if (page && groups.length) return <div className="grade-batch-note">{contents}</div>;
  return <details className="grade-batch-note"><summary>查看这页的批改说明</summary>{contents}</details>;
}
