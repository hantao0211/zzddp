"use client";
import { HandwritingQuestion } from "./practice-handwriting";
import { handwritingCSS } from "@/domain/practice-handwriting";
import { BackLabel } from "./back-label";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Printer } from "lucide-react";
import { formatPracticeQuestionText } from "@/domain/practice-question-text";
import { accountRequest } from "./account-login";
import type { PracticePaper, PracticeView } from "@/domain/practice";

type SheetProps = Pick<PracticeView, "date" | "profileLabel"> & {
  paper: NonNullable<PracticeView["paper"]>;
};

function PracticePrintSheet({ paper, profileLabel, date, answers }: SheetProps & { answers?: PracticePaper }) {
  paper = answers ?? paper;
  const minutes = paper.questions.reduce((total, question) => total + question.estimatedMinutes, 0);
  return <section className="practice-document-sheet">
    <div className="practice-document-heading">
      <p>小步学习 · {profileLabel} · {paper.subject} · 课内</p>
      <h2>{paper.title}{answers && " · 参考答案"}</h2>
      <p>{date} · 预计{minutes}分钟{!answers && " · 姓名：____________　实际用时：________"}</p>
    </div>
    {paper.questions.map((question, index) => <article key={question.id} className={answers ? undefined : "xb-worksheet-question"}>
      <h3>{answers ? `${index + 1}. ${formatPracticeQuestionText(question.question)}` : <HandwritingQuestion text={`${index + 1}. ${question.question}`} subject={paper.subject} />}</h3>
      {answers ? <div className="practice-document-answer">
        <p><strong>参考答案</strong>{answers.questions[index].answer}</p>
        <p><strong>解题思路</strong>{answers.questions[index].explanation}</p>
      </div> : null}
    </article>)}
    {!answers && <p className="practice-document-footer">做完后回到这份小练习上传答卷。</p>}
  </section>;
}

export function PracticePdfDownload({itemId, answers = false, children}: {itemId: string; answers?: boolean; children: string}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<{url: string; name: string}>();
  const request = useRef<AbortController | null>(null);
  const blobUrl = useRef("");
  useEffect(() => () => {
    request.current?.abort();
    if (blobUrl.current) URL.revokeObjectURL(blobUrl.current);
  }, []);

  async function download() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const href = `/assistant-api/learning/practice/items/${encodeURIComponent(itemId)}/document?format=pdf${answers ? "&answers=1" : ""}`;
      const response = await fetch(href, {credentials: "same-origin", cache: "no-store", signal: controller.signal});
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(typeof result?.error === "string" ? result.error : "下载失败，请重试。");
      }
      const file = await response.blob();
      if (file.type.split(";")[0] !== "application/pdf" || await file.slice(0, 5).text() !== "%PDF-") {
        throw new Error("收到的文件格式有误，请重新下载。");
      }
      if (controller.signal.aborted) return;
      const encoded = /filename\*=UTF-8''([^;]+)/i.exec(response.headers.get("Content-Disposition") || "")?.[1];
      const name = encoded ? decodeURIComponent(encoded) : (answers ? "参考答案.pdf" : "练习题单.pdf");
      const url = URL.createObjectURL(file);
      blobUrl.current = url;
      setSaved({url, name});
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof TypeError ? "连接未成功，请重试。" : cause instanceof Error ? cause.message : "下载失败，请重试。");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      request.current = null;
    }
  }
  if (saved) return <a className="button secondary" href={saved.url} download={saved.name}><Download size={17} aria-hidden="true"/>再次保存 PDF</a>;
  return <><button type="button" className="button secondary" onClick={download} disabled={busy}><Download size={17} aria-hidden="true"/>{busy ? "正在生成 PDF…" : children}</button>
    {error && <span role="alert">{error}</span>}</>;
}
export function PracticePrintPreview({ close, itemId, answerItemId, ...sheet }: SheetProps & { close: () => void; itemId:string; answerItemId?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const [answers, setAnswers] = useState<PracticePaper>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!answerItemId) return;
    const controller = new AbortController();
    setAnswers(undefined);
    setError("");
    accountRequest(`learning/practice/items/${answerItemId}/document?answers=1&format=json`, undefined, "GET", controller.signal)
      .then(paper => { if (!controller.signal.aborted) setAnswers(paper); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "参考答案暂时无法打开。"); });
    return () => controller.abort();
  }, [answerItemId, attempt]);
  const ready = !answerItemId || !!answers;


  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    back.current?.focus({ preventScroll: true });
    return () => element?.close();
  }, []);

  function dismiss() {
    dialog.current?.close();
    close();
  }

  return createPortal(<div className="practice-print-host">
    <style>{handwritingCSS}</style>
    <dialog ref={dialog} className="reading-dialog practice-print-dialog" aria-label={answerItemId ? "参考答案预览" : "题单预览"} onCancel={event => {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    }}>
      <header>
        <button ref={back} type="button" className="button secondary" onClick={dismiss}>
          <BackLabel>返回练习</BackLabel>
        </button>
        {ready && <PracticePdfDownload key={answerItemId ?? itemId} itemId={itemId} answers={!!answerItemId}>下载 PDF</PracticePdfDownload>}
        <button type="button" className="button primary" disabled={!ready} onClick={() => window.print()}>
          <Printer size={18} aria-hidden="true" />打印
        </button>
      </header>
      <div className="practice-print-body" tabIndex={0} role="region" aria-label={answerItemId ? "参考答案" : "练习题单"}>
        {ready ? <PracticePrintSheet {...sheet} answers={answers} /> : error ? <div>
          <p role="alert">{error}</p><button className="button primary" onClick={() => setAttempt(n => n + 1)}>重新加载答案</button>
        </div> : <p role="status">正在读取参考答案…</p>}
      </div>
    </dialog>
    {ready && <div className="practice-print-output"><PracticePrintSheet {...sheet} answers={answers} /></div>}
  </div>, document.body);
}
