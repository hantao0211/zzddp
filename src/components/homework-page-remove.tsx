"use client";
import { useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { homeworkPost } from "@/services/homework-gateway";

export function HomeworkPageRemove({pageId,date,label,saved}: {pageId:string;date:string;label:string;saved:()=>Promise<void>}) {
  const [confirming,setConfirming] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const lock = useRef(false);
  async function remove() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await homeworkPost(`/pages/${encodeURIComponent(pageId)}/withdraw`, {date});
      await saved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "删除失败，请重试。");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  if (!confirming) return <button type="button" className="text-button" aria-label={`删除${label}`} onClick={()=>setConfirming(true)}><Trash2 size={15} aria-hidden="true"/>删除这张</button>;
  return <div className="hw-photo-confirm" role="group" aria-label={`确认删除${label}`}>
    <p>从当天作业中删除这张照片？引用它的作业会重新整理。</p>
    <button type="button" className="text-button" disabled={busy} onClick={()=>{setConfirming(false);setError("");}}>取消</button>
    <button type="button" className="button primary compact" disabled={busy} onClick={remove}>{busy ? "正在删除…" : "确认删除"}</button>
    {error && <p role="alert">{error}</p>}
  </div>;
}
