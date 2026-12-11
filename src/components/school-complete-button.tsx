"use client";
import {useState} from "react";
import {Pencil,LoaderCircle,Undo2} from "lucide-react";
import {homeworkPost} from "@/services/homework-gateway";
import type {HomeworkSummaryRow} from "@/domain/homework-summary";
export function SchoolCompleteButton({row,date,saved,disabled}:{row:HomeworkSummaryRow;date:string;saved:()=>Promise<void>;disabled:boolean}) {
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 async function submit(){setBusy(true);setError("");try{await homeworkPost("/school-completion",{date,taskId:row.id,token:row.schoolCompletionToken,completed:!row.schoolCompleted});await saved();setOpen(false);window.dispatchEvent(new Event("xiaobu:growth-updated"));}catch(e){setError(e instanceof Error?e.message:"暂未保存，请重试。");}finally{setBusy(false);}}
 const control = <div className="task-confirm-control">
 {!open?<button type="button" className="text-button" disabled={disabled||busy} onClick={()=>setOpen(true)}>{row.schoolCompleted?<Undo2 size={16} aria-hidden="true"/>:<Pencil size={17} aria-hidden="true"/>}{row.schoolCompleted?"撤销校内完成":"标记为校内完成并上交"}</button>:<div>
 <p>{row.schoolCompleted?"撤销后恢复原来的照片与完成检查状态。":"确认这项作业已在学校完成并上交。无需补传照片，计入当天完成进度；不代表答案全部正确。"}</p>
 <div className="dialog-footer"><button type="button" className="text-button" disabled={busy} onClick={()=>{setOpen(false);setError("");}}>取消</button><button type="button" className="button primary" disabled={disabled||busy} onClick={()=>void submit()}>{busy?<LoaderCircle size={16} className="spin" aria-hidden="true"/>:null}{busy?"保存中…":row.schoolCompleted?"确认撤销":"确认已完成并上交"}</button></div></div>}
 {error&&<small role="alert">{error}</small>}
 </div>;
 return row.schoolCompleted ? control : <details className="task-status-requirement"><summary>其他完成方式</summary>{control}</details>;
}
