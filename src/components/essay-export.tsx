"use client";
import { useEffect,useRef,useState } from "react";
import { Check,Copy,Download,LoaderCircle,Pencil,ScanText } from "lucide-react";
import type { DailyReport } from "@/domain/homework";
import { essayPlainText,isEssayTask,type EssayView } from "@/domain/essay";
import { homeworkPost,homeworkRequest } from "@/services/homework-gateway";
function EssayExportContents({date,task,canManage}:{date:string;task:DailyReport["tasks"][number];canManage:boolean}){
 const [essay,setEssay]=useState<EssayView|null>(null),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(""),[version,refresh]=useState(0);
 const [editing,setEditing]=useState(false),[title,setTitle]=useState(""),[body,setBody]=useState(""),[manualCopy,setManualCopy]=useState("");
 const [pdf,setPdf]=useState<{url:string;name:string}|null>(null),urlRef=useRef(""),pdfRequest=useRef<AbortController|null>(null),copyArea=useRef<HTMLTextAreaElement>(null);
 const key=date+":"+task.id,owner=useRef(key);owner.current=key;
 const query=`date=${encodeURIComponent(date)}&taskId=${encodeURIComponent(task.id)}`;
 useEffect(()=>{
  const c=new AbortController();let timer:ReturnType<typeof setTimeout>;
  async function load(){try{const data=await homeworkRequest<EssayView>("/essay?"+query,{signal:c.signal});if(c.signal.aborted)return;setEssay(data);setError("");if(["queued","running"].includes(data.status))timer=setTimeout(load,2500);}catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"暂时无法读取作文全文。");}}
  setEssay(null);void load();return()=>{c.abort();clearTimeout(timer);};
 },[query,version]);
 useEffect(()=>{pdfRequest.current?.abort();if(urlRef.current)URL.revokeObjectURL(urlRef.current);urlRef.current="";setPdf(null);setManualCopy("");return()=>{pdfRequest.current?.abort();if(urlRef.current)URL.revokeObjectURL(urlRef.current);};},[essay?.textVersion]);
 useEffect(()=>{if(manualCopy){copyArea.current?.focus();copyArea.current?.select();}},[manualCopy]);
 async function prepare(){if(!essay||busy)return;setBusy("prepare");setError("");setNotice("");try{const data=await homeworkPost<EssayView>("/essay/prepare",{date,taskId:task.id,token:essay.token,requestId:crypto.randomUUID()});if(owner.current!==key)return;setEssay(data);refresh(n=>n+1);}catch(e){if(owner.current===key)setError(e instanceof Error?e.message:"暂未开始整理。");}finally{if(owner.current===key)setBusy("");}}
 async function save(){if(!essay||busy)return;setBusy("save");setError("");try{const data=await homeworkRequest<EssayView>("/essay",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({date,taskId:task.id,token:essay.token,textVersion:essay.textVersion,title:title.trim(),body:body.trim()})});if(owner.current!==key)return;setEssay(data);setEditing(false);setNotice("核对后的全文已保存，复制和 PDF 都使用这份文字。");}catch(e){if(owner.current===key)setError(e instanceof Error?e.message:"核对稿未保存。");}finally{if(owner.current===key)setBusy("");}}
 async function copy(){if(!essay?.complete)return;const text=essayPlainText(essay);setError("");setNotice("");setManualCopy("");try{if(!navigator.clipboard?.writeText)throw Error();await navigator.clipboard.writeText(text);setNotice("已复制作文全文（含标题）。");}catch{setManualCopy(text);setNotice("浏览器未允许自动复制，可在下面全选复制。");}}
 function download(value:{url:string;name:string}){const a=document.createElement("a");a.href=value.url;a.download=value.name;document.body.append(a);a.click();a.remove();}
 async function exportPdf(){if(!essay?.complete||busy)return;if(pdf){download(pdf);return;}const c=new AbortController();pdfRequest.current=c;setBusy("pdf");setError("");setNotice("");try{
  const response=await fetch(`/assistant-api/learning/essay/pdf?${query}&version=${essay.textVersion}`,{credentials:"same-origin",cache:"no-store",signal:c.signal});
  if(!response.ok){const result=await response.json().catch(()=>null);throw Error(result?.error||"PDF 暂未生成，请重试。");}
  const file=await response.blob();if(file.type.split(";")[0]!=="application/pdf"||await file.slice(0,5).text()!=="%PDF-")throw Error("收到的文件格式有误，请重新导出。");
  if(c.signal.aborted||owner.current!==key)return;const value={url:URL.createObjectURL(file),name:essay.title.replace(/[\\/\r\n]/g,"_").slice(0,100)+".pdf"};urlRef.current=value.url;setPdf(value);download(value);setNotice("PDF 已生成，可保存后打印。");
 }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"PDF 暂未生成，请重试。");}finally{if(!c.signal.aborted)setBusy("");pdfRequest.current=null;}}
 const waiting=essay&&["queued","running"].includes(essay.status),ready=!!essay?.complete&&!!essay.body.trim(),disabled=!ready||editing||!!busy||!!waiting;
 return <section className="essay-export" aria-label="作文全文"><h4>作文全文</h4>
  <div className="essay-export-actions"><button type="button" className="button secondary compact" disabled={disabled} onClick={()=>void exportPdf()}>{busy==="pdf"?<LoaderCircle size={16} className="spin"/>:<Download size={16}/>}导出 PDF</button><button type="button" className="button secondary compact" disabled={disabled} onClick={()=>void copy()}><Copy size={16}/>复制全文</button></div>
  {!essay&&!error&&<p role="status">正在读取作文文字…</p>}
  {essay&&<><p className="hw-secondary">{waiting?`正在从原图整理全文 · 已读 ${essay.done}/${essay.pages} 页`:essay.confirmed?"家长核对稿":ready?"原图识读稿，可展开对照原图核对。":"全文尚未准备好。"}</p>
   {!essay.complete&&!waiting&&<><p className="hw-secondary">{essay.notes.join(" ")}</p>{essay.canPrepare&&<button type="button" className="text-button" disabled={!!busy} onClick={()=>void prepare()}><ScanText size={16}/>{essay.status==="missing"?"从原图整理全文":essay.status==="failed"?"继续整理全文":"重读未辨清的页"}</button>}</>}
   {!!essay.body&&!editing&&<details><summary>查看全文{!essay.complete&&"（尚不完整）"}</summary><h5>{essay.title}</h5><div className="essay-export-body">{essay.body}</div>{essay.notes.map((n,i)=><p className="hw-secondary" key={i}>{n}</p>)}</details>}
   {canManage&&!editing&&essay.pages>0&&<button type="button" className="text-button" disabled={!!busy||!!waiting} onClick={()=>{setTitle(essay.title);setBody(essay.body);setEditing(true);setNotice("");}}><Pencil size={16}/>核对或补全原文</button>}
   {editing&&<div className="essay-export-editor"><p className="hw-secondary">请对照原图修正识读文字。保存只更新文字稿，作业原图和批改记录保留。</p><label>作文标题<input value={title} maxLength={200} disabled={!!busy} onChange={e=>setTitle(e.target.value)}/></label><label>作文正文<textarea value={body} rows={12} maxLength={60000} disabled={!!busy} onChange={e=>setBody(e.target.value)}/></label><div className="essay-export-actions"><button type="button" className="text-button" disabled={!!busy} onClick={()=>setEditing(false)}>取消核对</button><button type="button" className="button primary compact" disabled={!!busy||!title.trim()||!body.trim()} onClick={()=>void save()}><Check size={16}/>保存核对后的全文</button></div></div>}
  </>}
  {notice&&<p role="status" className="hw-secondary">{notice}</p>}{pdf&&<a href={pdf.url} download={pdf.name} className="text-button">PDF 已生成，点此保存</a>}
  {!!manualCopy&&<label>作文全文（可全选复制）<textarea ref={copyArea} readOnly rows={10} value={manualCopy}/></label>}
  {error&&<p role="alert" className="form-error">{error}<button type="button" className="text-button" disabled={!!busy} onClick={()=>refresh(n=>n+1)}>重新读取</button></p>}
 </section>;
}

export function EssayExport(props:{date:string;task:DailyReport["tasks"][number];canManage:boolean}){return isEssayTask(props.task)?<EssayExportContents {...props}/>:null;}
