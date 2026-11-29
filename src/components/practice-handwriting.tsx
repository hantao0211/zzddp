import type { CSSProperties } from "react";
import { Fragment } from "react";
import { handwritingLayout } from "@/domain/practice-handwriting";

export function HandwritingQuestion({ text, subject }: { text: string; subject: string }) {
  const groups = handwritingLayout(text, subject);
  return groups.map(({ segments, space }, index) =>
    <span key={index} className="xb-writing-group" style={{ "--work-space": space + "mm" } as CSSProperties}>
      {segments.map((part, i) => part.width === undefined ? part.text :
        <Fragment key={i}>{part.parentheses && part.text[0]}<span className="xb-writing-blank" style={{ width: part.width + "mm" }}>{part.parentheses ? "" : part.text}</span>{part.parentheses && part.text.slice(-1)}</Fragment>)}
      {index < groups.length - 1 && "\n"}
    </span>);
}
