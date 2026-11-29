import type { CSSProperties } from "react";
import { Fragment } from "react";
import { handwritingCSS, handwritingLayout } from "@/domain/practice-handwriting";

export function HandwritingQuestion({ text, subject }: { text: string; subject: string }) {
  const groups = handwritingLayout(text, subject);
  return groups.map(({ segments, space }, index) =>
    <span key={index} className="xb-writing-group" style={{ "--work-space": space + "mm" } as CSSProperties}>
      {segments.map((part, i) => part.width === undefined ? part.text :
        <Fragment key={i}>{part.parentheses && part.text[0]}<span className="xb-writing-blank" style={{ width: part.width + "mm" }}>{part.parentheses ? "" : part.text}</span>{part.parentheses && part.text.slice(-1)}</Fragment>)}
      {index < groups.length - 1 && "\n"}
    </span>);
}

// Keep the authorized download's title, instructions and print styles; lay out its questions like the preview.
export function prepareHandwritingDownload(html: string, subject: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const style = doc.createElement("style");
  style.textContent = handwritingCSS + "article h2 {margin-bottom:0; overflow-wrap:anywhere} article .space {height:0}";
  doc.head.append(style);
  for (const heading of doc.querySelectorAll("article h2")) {
    const groups = handwritingLayout(heading.textContent ?? "", subject);
    heading.replaceChildren();
    for (const { segments, space } of groups) {
      const line = doc.createElement("span");
      line.className = "xb-writing-group";
      line.style.setProperty("--work-space", space + "mm");
      for (const part of segments) {
        if (part.width === undefined) { line.append(part.text); continue; }
        const blank = doc.createElement("span");
        blank.className = "xb-writing-blank";
        blank.style.width = part.width + "mm";
        if (part.parentheses) line.append(part.text[0], blank, part.text.slice(-1));
        else { blank.textContent = part.text; line.append(blank); }
      }
      if (heading.childNodes.length) heading.append("\n");
      heading.append(line);
    }
  }
  return "<!doctype html>\n" + doc.documentElement.outerHTML;
}
