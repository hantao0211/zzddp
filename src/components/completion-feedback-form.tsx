"use client";
import {useState} from "react";
import {MessageSquareText} from "lucide-react";
import {feedbackReasons, type FeedbackReason, type CompletionFeedback} from "@/domain/completion-feedback";
import {homeworkPost} from "@/services/homework-gateway";

export function CompletionFeedbackForm({date,taskId,feedback,finding,checks,canManage,pending,saved,needsCompletion=false,correctionOnly=false,recheck}:{
  date:string; taskId:string; feedback:CompletionFeedback; finding?:string; checks?:string[]; canManage:boolean; pending:boolean; saved:()=>Promise<void>; needsCompletion?:boolean; correctionOnly?:boolean; recheck?:()=>void|Promise<void>;
}) {
  const latest = feedback.latest;
  const [open,setOpen] = useState(false);
  const [reason,setReason] = useState<FeedbackReason | "">(latest?.reason || "");
  const [note,setNote] = useState(latest?.note || "");
  const [busy,setBusy] = useState(false), [error,setError] = useState("");
  const [confirmOpen,setConfirmOpen] = useState(false), [checked,setChecked] = useState(false);
  const [rule,setRule] = useState(""), [trigger,setTrigger] = useState(""), [message,setMessage] = useState("");
  async function teach() {
    setError(""); setMessage(""); setBusy(true);
    try {
      await homeworkPost("/completion-feedback/convention",{date,taskId,token:feedback.token,quote:rule,trigger});
      setMessage("已记住，可在家长管理的「知识记忆」里查看或停用。"); setRule(""); setTrigger("");
    } catch(e) { setError(e instanceof Error ? e.message : "约定未保存。"); }
    finally { setBusy(false); }
  }
  async function submit(confirm:boolean) {
    setError(""); setBusy(true);
    try {
      await homeworkPost("/completion-feedback",{date,taskId,token:feedback.token,previousId:latest?.id ?? null,reason:confirm ? (!reason || reason==="other" && !note.trim() ? "writing" : reason) : reason,note,confirm});
      await saved(); setOpen(false); setConfirmOpen(false); setChecked(false);
      window.dispatchEvent(new Event("xiaobu:growth-updated"));
    } catch(e) { setError(e instanceof Error ? e.message : "反馈未保存，请重试。"); }
    finally { setBusy(false); }
  }
  const label = latest?.status === "confirmed" ? "家长已确认写完" : latest?.status === "pending" ? "小步正在重看原图" : latest?.status === "reviewed" ? "已按反馈复查" : "复查未完成";
  return <section className="task-feedback">
    {needsCompletion && latest?.status!=="confirmed" && <>
      <div className="study-status-actions task-completion-actions">
        {canManage && <button type="button" className="button primary compact" disabled={pending||busy} aria-expanded={confirmOpen} onClick={()=>{setConfirmOpen(!confirmOpen);setOpen(false);setError("");setChecked(false);}}>{correctionOnly?"我已核对，确认订正完成":"我已核对，确认写完"}</button>}
        <button type="button" className="button secondary compact" disabled={pending||busy} aria-expanded={open} onClick={async()=>{setError("");if(recheck){setBusy(true);try{await recheck();}catch(e){setError(e instanceof Error?e.message:"重新核对未能启动，请重试。");}finally{setBusy(false);}return;}setOpen(!open);setConfirmOpen(false);}}>{recheck?"按订正要求重新核对":"让小步重新核对"}</button>
      </div>
      {!canManage && <p>如果已经全部写完，可以请家长在这里核对并确认。</p>}
      {pending && <p role="status">正在处理资料，完成后会更新；现在不用重复提交。</p>}
      {confirmOpen && <div className="hw-upload-form task-confirm-review" role="group" aria-label={correctionOnly?"确认本次订正完成":"确认整项作业写完"}>
        <strong>{correctionOnly?"确认本次要求的订正已完成":"确认的是这整项作业已写完"}</strong><p>{correctionOnly?"请核对要求订正的题及相关补写；不额外要求重抄已答对或已取消的题，答案正确性仍单独批改。":"请核对要求的全部页面和作答处。答案可以有错，批改结果仍会保留；这次确认不代表全部答对。"}</p>
        <label className="task-confirm-check"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>{correctionOnly?"我已核对，要求订正的题均已处理":"我已核对全部要求，没有漏页或漏做"}</label>
        <label>补充说明（选填）<textarea maxLength={240} value={note} onChange={e=>setNote(e.target.value)} placeholder="例如：续页没有拍到页码，已核对内容相连"/></label>
        <div className="study-status-actions"><button type="button" className="button primary compact" disabled={!checked||pending||busy} onClick={()=>void submit(true)}>{busy?"保存中…":correctionOnly?"确认订正完成":"确认这项已写完"}</button><button type="button" className="text-button" disabled={busy} onClick={()=>setConfirmOpen(false)}>取消</button></div>
      </div>}
    </>}
    {!!checks?.length && <details><summary>这次检查参考了哪些经验</summary><ul>{checks.map(check=><li key={check}>{check}</li>)}</ul></details>}
    {latest && <div role="status"><strong>{label}</strong><p>{feedbackReasons[latest.reason]}{latest.note && " · " + latest.note}</p>
      {latest.status === "reviewed" && finding && <p>{finding}</p>}
      {!!latest.learned?.length && <div><strong>小步学到了</strong><ul>{latest.learned.map(check=><li key={check}>{check}</li>)}</ul></div>}
      {latest.status === "interrupted" && <p>反馈已保存，可以重新复查。</p>}</div>}
    {!needsCompletion && <button type="button" className="button secondary compact" aria-expanded={open} onClick={()=>setOpen(!open)}><MessageSquareText size={16}/>{open ? "收起反馈" : latest ? "补充或更正" : "反馈完成情况"}</button>}
    {open && <div className="hw-upload-form"><label>哪里看错了？<select value={reason} onChange={e=>setReason(e.target.value as FeedbackReason)}>
      <option value="">选一个原因</option>{Object.entries(feedbackReasons).map(([key,value])=><option key={key} value={key}>{value}</option>)}</select></label>
      <label>{reason === "other" ? "说说哪处要再看看" : "补充一句（选填）"}<input value={note} maxLength={240} onChange={e=>setNote(e.target.value)} placeholder="例如：最后一行是改错后又写了两遍"/></label>
      <small>小步会核对照片，记住下次遇到同类作业时该看哪里。</small>
      <div className="study-status-actions"><button type="button" className="button primary compact" disabled={pending || busy || !reason || (reason==="other" && !note.trim())} onClick={()=>void submit(false)}>请小步重看原图</button>
      {canManage && !needsCompletion && <button type="button" className="button secondary compact" disabled={pending || busy || !reason || (reason==="other" && !note.trim())} onClick={()=>void submit(true)}>我已核对，确认写完</button>}</div>
      {canManage && <details><summary>让小步记住今后的约定</summary><label>适用场景<input value={trigger} maxLength={80} onChange={e=>setTrigger(e.target.value)} placeholder="例如：听写订正"/></label>
        <label>这门课今后怎么判断？<textarea value={rule} maxLength={240} onChange={e=>setRule(e.target.value)} placeholder="例如：我们家听写订正通常写在本页最后一行。"/></label>
        <button type="button" className="button secondary compact" disabled={busy || !trigger.trim() || rule.trim().length<8} onClick={()=>void teach()}>保存家庭约定</button>
        {message && <p role="status">{message}</p>}</details>}
      {pending && <small>照片正在整理，整理好就能提交。</small>}
      </div>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
