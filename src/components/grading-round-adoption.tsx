"use client";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { canAdoptGradingReading, gradingReadingTitle, type GradingReading } from "@/domain/grading";
import type { GradePreview } from "@/domain/grade-review";
import { homeworkPost } from "@/services/homework-gateway";
import { GradeReviewPreview } from "./grade-review-preview";
import styles from "./grade-review.module.css";

export function GradingRoundAdoption({runId,questionId,version,reading,adoptedStage,onUseForReview,questionLabel}: {
  runId:string;questionId:string;version:string;reading:GradingReading;adoptedStage?:GradingReading["stage"];onUseForReview?:(reading:GradingReading)=>void;questionLabel?:string;
}) {
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const [preview,setPreview]=useState<GradePreview>();
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    if(!open)return;
    const element=dialog.current;element?.showModal();return ()=>element?.close();
  },[open]);
  const selected=adoptedStage===reading.stage;
  if(selected)return <p className={styles.help}>家长已采用本轮</p>;
  if(!canAdoptGradingReading(reading))return <><p className={styles.help}>本轮尚无明确判定，可带入内容后由家长核对。</p>{onUseForReview&&<button type="button" className="button secondary compact" onClick={()=>onUseForReview(reading)}>带入家长判定</button>}</>;
  async function load(){
    setOpen(true);setPreview(undefined);setError("");setBusy(true);
    try{setPreview(await homeworkPost<GradePreview>("/grading/adopt-reading",{runId,questionId,base:version,stage:reading.stage}));}
    catch(cause){setError(cause instanceof Error?cause.message:"本轮结果暂未读取成功，请重试。");}
    finally{setBusy(false);}
  }
  return <>
    {onUseForReview&&<button type="button" className="text-button" onClick={()=>onUseForReview(reading)}>带入家长判定</button>}
    <button type="button" className="button secondary compact" aria-haspopup="dialog" onClick={()=>void load()}>采用本次结果</button>
    {open&&<dialog ref={dialog} className={`dialog ${styles.adoptionDialog}`} aria-label="采用批改结果" onCancel={event=>{event.preventDefault();if(!busy)setOpen(false);}}>
      <header className={styles.adoptionHeading}><h3>采用{gradingReadingTitle(reading)}的结果</h3><button type="button" className="icon-button" aria-label="取消采用" disabled={busy} onClick={()=>setOpen(false)}><X size={22}/></button></header>
      <div className={styles.adoptionBody}>
        {questionLabel&&<p className={styles.help}>当前小问：{questionLabel}</p>}<p className={styles.help}>核对下方内容后，将这一轮设为本题正式结果。其他轮次仍会保留。</p>
        {busy&&<p role="status">正在读取本轮结果…</p>}
        {error&&<><p className="form-error" role="alert">{error}</p><button type="button" className="text-button" onClick={()=>void load()}>重新读取</button></>}
        {preview&&<GradeReviewPreview key={preview.id} preview={preview} canConfirm onBusyChange={setBusy} onSaved={()=>setOpen(false)}/>}
      </div>
    </dialog>}
  </>;
}
