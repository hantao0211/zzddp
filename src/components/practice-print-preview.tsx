"use client";
import {paperMark} from "@/domain/practice-code";
import {roomRoot,sheetCode,practiceRewardNote,printedPracticeOffer,practiceOfferText,type PracticeRates,type PracticeOffer} from "@/domain/practice-room";
import { HandwritingQuestion } from "./practice-handwriting";
import { practiceSheetCSS } from "@/domain/practice-sheet-layout";
import { handwritingCSS } from "@/domain/practice-handwriting";
import { BackLabel } from "./back-label";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Printer, Share2 } from "lucide-react";
import { formatPracticeQuestionText } from "@/domain/practice-question-text";
import { accountRequest } from "./account-login";
import type { PracticePaper, PracticeView } from "@/domain/practice";

type SheetProps = Pick<PracticeView, "date" | "profileLabel"> & {
  offer?:PracticeOffer; rewardRules?:PracticeRates; trial?:boolean;
  paper: NonNullable<PracticeView["paper"]>;
};

function PracticePrintSheet({ printed, offer, rewardRules, trial, paper, profileLabel, date, answers, itemId }: SheetProps & { printed?:boolean; answers?: PracticePaper; itemId:string }) {
  const mark=paperMark(itemId,!!answers);
  paper = answers ?? paper;
  const minutes = paper.questions.reduce((total, question) => total + question.estimatedMinutes, 0);
  return <section className="practice-document-sheet">
    <div className="practice-document-heading">
      <svg className="xb-paper-code" viewBox={`0 0 ${mark.n} ${mark.n}`} aria-label="题单二维码"><path fill="black" d={mark.d}/></svg>
      <p>小步学习 · {profileLabel} · {paper.subject} · 课内</p>
      <h2>{paper.title}{answers && " · 参考答案"}</h2>
      <div className="xb-paper-id">卷号 {itemId.toUpperCase()}</div>
      <p>{date} · 预计{minutes}分钟{!answers && " · 姓名：____________　实际用时：________"}</p>
      {!trial&&!answers&&offer&&<p><strong>{printed?printedPracticeOffer(offer):practiceOfferText(offer)}</strong></p>}
    </div>
    {paper.questions.map((question, index) => <article key={question.id} className={answers ? undefined : "xb-worksheet-question"}>
      <h3>{answers ? `${index + 1}. ${formatPracticeQuestionText(question.question)}` : <HandwritingQuestion text={`${index + 1}. ${question.question}`} subject={paper.subject} />}</h3>
      {answers ? <div className="practice-document-answer">
        <p><strong>参考答案</strong>{answers.questions[index].answer}</p>
        <p><strong>解题思路</strong>{answers.questions[index].explanation}</p>
      </div> : null}
    </article>)}
    {!answers && <p className="practice-document-footer">{trial?"测试卷仅供演示，不计入学习记录，不发小脚步。":practiceRewardNote(rewardRules)}</p>}
  </section>;
}

export function PracticePdfDownload({ itemId, room=false, answers = false, print = false, children, label }: {
  itemId: string; room?:boolean; answers?: boolean; print?: boolean; children: string; label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<{ url: string; file: File; canShare: boolean; written: boolean; forPrint:boolean }>();
  const trigger = useRef<HTMLButtonElement>(null);
  const [sharing, setSharing] = useState(false);
  const request = useRef<AbortController | null>(null);
  const blobUrl = useRef("");
  useEffect(() => () => {
    request.current?.abort();
    if (blobUrl.current) URL.revokeObjectURL(blobUrl.current);
  }, []);

  async function preparePdf(forPrint=print) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const fallback = (room ? sheetCode(itemId)+"-" : "")+(answers ? "参考答案.pdf" : "练习题单.pdf");
      // Open the native save dialog on the original click, before rendering the PDF.
      const picker = (window as Window & {showSaveFilePicker?:(options:{suggestedName:string;types:{description:string;accept:Record<string,string[]>}[]})=>Promise<FileSystemFileHandle>}).showSaveFilePicker;
      let handle:FileSystemFileHandle|undefined;
      if (room && !forPrint && picker && !window.matchMedia("(pointer: coarse)").matches) {
        try {
          handle=await picker.call(window,{suggestedName:fallback,types:[{description:"PDF",accept:{"application/pdf":[".pdf"]}}]});
        } catch (err) {
          if ((err as Error).name==="AbortError") return;
          // Embedded browsers may expose the picker but disallow opening it.
        }
      }
      if (controller.signal.aborted) return;
      const href = `${room ? roomRoot : "/assistant-api/learning/practice/"}items/${encodeURIComponent(itemId)}/document?format=pdf${answers ? "&answers=1" : ""}`;
      const response = await fetch(href, {credentials: "same-origin", cache: "no-store", signal: controller.signal,
        headers:room?{"X-Practice-Room":location.hash.slice(1).split(".")[0]}:undefined});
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
      const name = encoded ? decodeURIComponent(encoded) : fallback;
      // A PDF blob loses the server's attachment header and may open an inline viewer.
      const url = URL.createObjectURL(file.slice(0,file.size,"application/octet-stream"));
      blobUrl.current = url;
      const pdf = new File([file], name, { type: "application/pdf" });
      let canShare=false;
      try{canShare=typeof navigator.share === "function" && navigator.canShare?.({files:[pdf]})===true;}catch{}
      if(handle){
        try{
          const writer=await handle.createWritable();
          try{await writer.write(pdf);await writer.close();}
          catch(err){await writer.abort().catch(()=>{});throw err;}
          setSaved({url,file:pdf,canShare,forPrint,written:true});
          return;
        }catch{setError("未能写入所选位置，请点「保存 PDF」重新下载。");}
      }
      setSaved({ url, file: pdf, canShare,forPrint, written:false });
      if (forPrint || handle || (canShare && /iPhone|iPad|iPod|Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints>0)) return;

      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      (trigger.current?.closest("dialog")??document.body).append(link);
      link.click();
      link.remove();
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof TypeError ? "连接未成功，请重试。" : cause instanceof Error ? cause.message : "下载失败，请重试。");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      request.current = null;
    }
  }
  async function sharePdf(file: File) {
    setSharing(true);
    setError("");
    try {
      // Keep the share request on the click that opens it, after the PDF is ready.
      const sharingRequest = navigator.share({ files: [file] });
      if (!sharingRequest) throw new Error("系统菜单未打开");
      await sharingRequest;
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError")) {
        setError("系统菜单未打开。请点「保存 PDF」下载。");
      }
    } finally {
      setSharing(false);
    }
  }

  if (saved) return <>
    {saved.canShare && <button type="button" className="button primary" disabled={sharing} onClick={() => void sharePdf(saved.file)}>
      {saved.forPrint?<><Printer size={18} aria-hidden="true" />打开打印选项</>:<><Share2 size={17}/>存到文件</>}
    </button>}
    <a className="button secondary" href={saved.url} download={saved.file.name}>
      <Download size={17} aria-hidden="true" />{saved.written ? "再次下载" : "保存 PDF"}
    </a>
    <span role={error ? "alert" : "status"} className="practice-print-status">{error || (saved.written?"PDF 已保存到所选位置。":saved.forPrint
      ? saved.canShare?"PDF 已准备好。打开打印选项后，选择「打印」或「存储到文件」。":"保存 PDF，在「文件」中打开，点「共享」再选「打印」。"
      : saved.canShare?"点「存到文件」，在系统菜单中选择保存位置。":"请查看浏览器下载列表，未下载可点「保存 PDF」。")}</span>
  </>;

  const Icon = print ? Printer : Download;
  return <>
    {print&&<button type="button" className="button secondary" disabled={busy} onClick={()=>void preparePdf(false)}>
      <Download size={17} aria-hidden="true" />下载 PDF
    </button>}
    <button ref={trigger} type="button" aria-label={busy ? undefined : label} className={print ? "button primary" : "button secondary"} onClick={() => void preparePdf()} disabled={busy}>
      <Icon size={17} aria-hidden="true" />{busy ? "正在生成 PDF…" : children}
    </button>
    {error && <span role="alert" className={print ? "practice-print-status" : undefined}>{error}</span>}
  </>;
}

export function PracticePrintPreview({ close, itemId, answerItemId, room=false, ...sheet }: SheetProps & { close: () => void; itemId:string; room?:boolean; answerItemId?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const [answers, setAnswers] = useState<PracticePaper>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [mobileStandalone, setMobileStandalone] = useState(false);
  const [printRequested, setPrintRequested] = useState(false);
  useEffect(() => {
    if (!answerItemId) return;
    const controller = new AbortController();
    setAnswers(undefined);
    setError("");
    accountRequest(`learning/${room?"room":"practice"}/items/${answerItemId}/document?answers=1&format=json`, undefined, "GET", controller.signal)
      .then(paper => { if (!controller.signal.aborted) setAnswers(paper); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "参考答案暂时无法打开。"); });
    return () => controller.abort();
  }, [answerItemId, attempt, room]);
  const ready = !answerItemId || !!answers;

  useEffect(() => {
    const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const media = window.matchMedia("(display-mode: standalone)");
    const standalone = media.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setMobileStandalone(ios && standalone);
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
    <style>{practiceSheetCSS + handwritingCSS}</style>
    <dialog ref={dialog} data-room={room||undefined} className="reading-dialog practice-print-dialog" aria-label={answerItemId ? "参考答案预览" : "题单预览"} onCancel={event => {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    }}>
      <header>
        <button ref={back} type="button" className="button secondary" onClick={dismiss}>
          <BackLabel>返回练习</BackLabel>
        </button>
        {mobileStandalone ? ready && <PracticePdfDownload room={room} key={answerItemId ?? itemId} itemId={itemId} answers={!!answerItemId} print>打印</PracticePdfDownload>
          : <>
            {ready && <PracticePdfDownload room={room} key={answerItemId ?? itemId} itemId={itemId} answers={!!answerItemId}>下载 PDF</PracticePdfDownload>}
            <button type="button" className="button primary" disabled={!ready} onClick={() => {
              setPrintRequested(true);
              window.print();
            }}>
              <Printer size={18} aria-hidden="true" />打印
            </button>
            {printRequested && <span role="status" className="practice-print-status">如果系统打印面板没有弹出，可下载 PDF 后打印。</span>}
          </>}
      </header>
      <div className="practice-print-body" tabIndex={0} role="region" aria-label={answerItemId ? "参考答案" : "练习题单"}>
        {ready ? <PracticePrintSheet itemId={itemId} {...sheet} answers={answers} /> : error ? <div>
          <p role="alert">{error}</p><button className="button primary" onClick={() => setAttempt(n => n + 1)}>重新加载答案</button>
        </div> : <p role="status">正在读取参考答案…</p>}
      </div>
    </dialog>
    {ready && <div className="practice-print-output"><PracticePrintSheet printed itemId={itemId} {...sheet} answers={answers} /></div>}
  </div>, document.body);
}
