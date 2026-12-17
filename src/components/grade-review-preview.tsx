"use client";
import { Check, ChevronDown, ClipboardCheck, ScanEye, X } from "lucide-react";
import styles from "./grade-review.module.css";
import {useEffect,useImperativeHandle,useRef,useState,type Ref} from "react";
import {gradingReadingTitle,type GradingReading } from "@/domain/grading";
import type { GradePreview } from "@/domain/grade-review";
import { homeworkPost } from "@/services/homework-gateway";

export function GradeReviewPreview({preview, canConfirm, onSaved, onBusyChange}: {preview: GradePreview; canConfirm: boolean; onSaved?:(value:GradePreview)=>void; onBusyChange?:(busy:boolean)=>void}) {
  const [saved, setSaved] = useState(false);
  const [notice,setNotice]=useState(preview.memoryNotice);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const applied = saved || preview.applied;
  async function confirm() {
    setBusy(true); onBusyChange?.(true); setError("");
    try {
      const receipt = await homeworkPost<GradePreview>("/grading/confirm",{id:preview.id});
      setNotice(receipt.memoryNotice);setSaved(receipt.applied); onSaved?.(receipt);
      window.dispatchEvent(new Event("xiaobu:homework-updated"));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "暂未保存，请重试。"); }
    finally { setBusy(false); onBusyChange?.(false); }
  }
  const outcome = preview.verdict === "record" ? "签名记录" : preview.verdict === "wrong" ? "原答错误" : preview.verdict === "blank" ? "未作答" : preview.verdict === "feedback" ? "主观题点评" : "原答正确";
  const facts = [
    [preview.verdict === "record" ? "签名及日期" : "原答", preview.original],
    ["参考答案", preview.expected],
    ["卷面订正", preview.correction],
    ["核对依据", preview.evidence],
  ];
  return <section className={styles.panel} aria-label="本题更正">
    <header className={styles.heading}>
      <ClipboardCheck size={18} aria-hidden="true" />
      <strong>{preview.label}</strong>
      <span className={styles.status}>{applied ? (preview.adoptedStage ? "已采用" : "已更正") : "待家长确认"}</span>
    </header>
    <p className={styles.outcome}>{preview.verdict === "record" ? (applied ? "签名记录已更新。" : "确认后更新签名记录。") : <>{outcome}，{applied ? "正式结果及错题本已同步。" : "确认后同步正式结果与错题本。"}</>}</p>
    <dl className={styles.facts}>
      {facts.filter(([, value]) => value).map(([label, value]) =>
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
    {preview.familyRuleTrigger && <p className={styles.help}>{applied ? notice : `确认时也会核对你写下的「${preview.familyRuleTrigger}」长期约定。`}</p>}
    {!applied && (canConfirm ? <div className={styles.actions}><button type="button" className="button primary compact" disabled={busy} onClick={() => void confirm()}>{busy ? "正在保存…" : preview.adoptedStage ? "确认采用为正式结果" : preview.verdict === "record" ? "确认更正签名" : "确认更正这道题"}</button></div> : <p className={styles.help}>建议已保存，家长可以在这道题上确认。</p>)}
    {error && <p role="alert" className="form-error">{error}</p>}
  </section>;
}

export type FamilyGradeReviewHandle={fillFromReading:(reading:GradingReading)=>void};
export function FamilyGradeReview({runId,questionId,version,initial,initiallyOpen=false,signature=false,decisionReadings,editorRef,questionLabel,onImportReading}: {decisionReadings?:GradingReading[];signature?:boolean;initiallyOpen?:boolean;runId:string;questionId:string;version:string;initial:{original:string;expected:string;correction:string};editorRef?:Ref<FamilyGradeReviewHandle>;questionLabel?:string;onImportReading?:()=>void}) {
  const decision=decisionReadings!==undefined&&!signature;
  const [open,setOpen]=useState(initiallyOpen),[chosen,setChosen]=useState<"correct"|"wrong">();
  const [reason,setReason]=useState(""),[parentWroteReason,setParentWroteReason]=useState(false);
  const [fields,setFields]=useState(initial),[source,setSource]=useState<GradingReading>();
  const [error,setError]=useState(""),[busy,setBusy]=useState(false),[preview,setPreview]=useState<GradePreview>();
  const [importRevision,setImportRevision]=useState(0);
  const dirty=useRef(false),form=useRef<HTMLFormElement>(null);
  function fillFromReading(reading:GradingReading){
    if(busy)return;
    if(dirty.current&&!window.confirm("将用这一轮内容替换尚未保存的填写内容，是否继续？"))return;
    onImportReading?.();
    setSource(reading);setFields({original:reading.studentAnswer.slice(0,600),expected:reading.expectedAnswer.slice(0,600),correction:initial.correction});
    setReason((`参考${gradingReadingTitle(reading)}：`+(reading.explanation||"本轮未填写依据，请对照原图补充。")).slice(0,600));
    setChosen(reading.verdict==="correct"||reading.verdict==="wrong"?reading.verdict:undefined);
    setParentWroteReason(false);dirty.current=false;setError("");setPreview(undefined);setOpen(true);setImportRevision(n=>n+1);
  }
  useImperativeHandle(editorRef,()=>({fillFromReading}));
  useEffect(()=>{if(importRevision)form.current?.scrollIntoView({block:"nearest"});},[importRevision]);
  function choose(verdict:"correct"|"wrong"){
    setChosen(verdict);
    if(!parentWroteReason&&!source){const reading=decisionReadings?.find(r=>r.verdict===verdict&&r.studentAnswer.trim()===fields.original.trim()&&r.explanation?.trim());setReason(reading?.explanation?.slice(0,600)??"");}
  }
  if(preview)return <GradeReviewPreview key={preview.id} preview={preview} canConfirm/>;
  if(!open)return <button type="button" className="text-button" onClick={()=>setOpen(true)}>{decision?"家长判定这题":"家长核对这题"}</button>;
  return <form ref={form} className={styles.panel} aria-label="家长核对" onInput={event=>{if(!(event.target instanceof HTMLSelectElement))dirty.current=true;}} onSubmit={async event=>{
    event.preventDefault();const data=new FormData(event.currentTarget);
    if(!String(data.get("evidence")||"").trim()&&decision)data.set("evidence","家长已核对本题原答。");
    setBusy(true);setError("");try{setPreview(await homeworkPost<GradePreview>("/grading/review",{runId,questionId,base:version,parentWroteReason,review:Object.fromEntries(data)}));}
    catch(cause){setError(cause instanceof Error?cause.message:"未生成预览，请重试。");}finally{setBusy(false);}
  }}>
    <header className={styles.heading}><ClipboardCheck size={18} aria-hidden="true"/><strong>{decision?"家长判定":"家长核对"}</strong></header>
    {questionLabel&&<p className={styles.help}>当前小问：{questionLabel}</p>}
    {!signature&&!!decisionReadings?.length&&<label className={styles.field}>填写参考<select disabled={busy} value={source?.stage??""} onChange={e=>{const reading=decisionReadings.find(r=>r.stage===e.target.value);if(reading)fillFromReading(reading);}}><option value="" disabled>选择一轮带入，不会直接保存判定</option>{decisionReadings.map(r=><option key={r.stage} value={r.stage}>{gradingReadingTitle(r)} · {r.verdict==="correct"?"正确":r.verdict==="wrong"?"错误":r.verdict==="uncertain"?"无法判定":"其他结果"}</option>)}</select></label>}
    {source&&<p className={styles.help} role="status">已带入{gradingReadingTitle(source)}的内容，尚未保存。{source.verdict==="uncertain"?"本轮无法判定，请核对后选择对错。":"请核对后预览并确认。"}若本轮内容包含其他小问，请只保留当前小问的答案。</p>}
    {signature?<><input type="hidden" name="verdict" value="record"/><input type="hidden" name="expected" value=""/><input type="hidden" name="correction" value=""/><label className={styles.field}>卷面签名及日期<input name="original" value={fields.original} onChange={e=>setFields({...fields,original:e.target.value})} maxLength={600}/></label></>:<fieldset className={styles.verdict}><legend>孩子的原答</legend><div className={styles.choices}>
      <label><input type="radio" name="verdict" value="correct" checked={chosen==="correct"} onChange={()=>choose("correct")} required/><span><Check size={16} aria-hidden="true"/>正确</span></label>
      <label><input type="radio" name="verdict" value="wrong" checked={chosen==="wrong"} onChange={()=>choose("wrong")} required/><span><X size={16} aria-hidden="true"/>错误</span></label>
    </div></fieldset>}
    {(!decision||chosen||source)&&<><label className={styles.field}>{decision?"判定依据（可编辑）":"核对依据"}<textarea name="evidence" value={reason} onChange={e=>{setReason(e.target.value);setParentWroteReason(true);}} required={!decision} rows={2} maxLength={600} placeholder={signature?"例如：页末可以看到签名和日期。":"例如：原答旁有红叉，下方另写了订正。"}/></label>
    {!signature&&<details className={styles.extra} open={source?true:undefined}><summary>补充答案与订正<span>选填</span><ChevronDown size={16} aria-hidden="true"/></summary><div className={styles.fields}>
      <label className={styles.field}>原答<textarea rows={2} name="original" value={fields.original} onChange={e=>setFields({...fields,original:e.target.value})} maxLength={600}/></label>
      <label className={styles.field}>参考答案<textarea rows={2} name="expected" value={fields.expected} onChange={e=>setFields({...fields,expected:e.target.value})} maxLength={600}/></label>
      <label className={styles.field}>卷面订正<textarea rows={2} name="correction" value={fields.correction} onChange={e=>setFields({...fields,correction:e.target.value})} maxLength={600}/></label>
    </div></details>}
    <div className={styles.actions}><button type="button" className="text-button" disabled={busy} onClick={()=>{setChosen(undefined);setReason("");setSource(undefined);setFields(initial);dirty.current=false;setParentWroteReason(false);setOpen(false);}}>取消</button><button type="submit" className="button primary compact" disabled={busy}><ScanEye size={16} aria-hidden="true"/>{busy?"正在生成…":decision?"预览判定":"预览更正"}</button></div></>}
    {error&&<p role="alert" className="form-error">{error}</p>}
  </form>;
}
