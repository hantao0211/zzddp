"use client";

import {useRef,useState} from "react";
import {Camera,Upload,X} from "lucide-react";
import type {PracticeView} from "@/domain/practice";
import {sheetCode} from "@/domain/practice-room";
import {PhotoActions} from "./photo-input";
import {StudyImage} from "./photo-preview";
import {matchPracticePages} from "./practice-photos";

type Photo = Awaited<ReturnType<typeof matchPracticePages>>["photos"][number];
type Submission = {photos:Photo[];previous:string[];keep:string[]};

export function PracticeAnswerUpload({item,busy,setBusy,submit}:{
  item:PracticeView;busy:boolean;setBusy:(busy:boolean)=>void;
  submit:(data:Submission)=>Promise<void>;
}) {
  const [editing,setEditing]=useState(false);
  const [added,setAdded]=useState<Photo[]>([]);
  const [removed,setRemoved]=useState<string[]>([]);
  const [phase,setPhase]=useState<"reading"|"submitting">();
  const [error,setError]=useState("");
  const lock=useRef(false);
  const previous=item.photos.map(p=>p.id);
  const kept=item.photos.filter(p=>!removed.includes(p.id));
  const total=kept.length+added.length;
  const complete=item.status==="graded"&&item.result?.scopeComplete&&item.result.answers.every(a=>!["blank","uncertain"].includes(a.verdict));
  const waiting=item.status==="queued"||item.status==="grading";
  const supplement=previous.length>0;
  const disabled=busy||!!phase;

  async function add(files:File[]) {
    if(lock.current||disabled||!files.length)return;
    if(files.length+total>3){setError("一份答卷最多 3 张，已选照片已保留。");return;}
    lock.current=true;setBusy(true);setPhase("reading");setError("");
    try {
      const batch=await matchPracticePages(files,item.id);
      if(new Set([...added,...batch.photos].map(p=>p.image)).size!==added.length+files.length)
        throw Error("这张照片已经选过了，请选择其他页面。");
      if(!batch.id&&!window.confirm("没有识别到二维码，请确认是 "+item.subject+" "+sheetCode(item.id)+" 的答卷。"))return;
      setAdded([...added,...batch.photos]);
    } catch(e) {
      setError(e instanceof Error?e.message:"照片读取失败，请重新选择。");
    } finally {lock.current=false;setBusy(false);setPhase(undefined);}
  }

  async function send(){
    if(lock.current||disabled||waiting||!added.length||total>3)return;
    if(supplement&&!window.confirm("确认补交这 "+total+" 张答卷？将重新批改，结果可能改变，已结算的小脚步不会重复发放。"))return;
    lock.current=true;setBusy(true);setPhase("submitting");setError("");
    try {
      await submit({photos:added,previous,keep:kept.map(p=>p.id)});
      setAdded([]);setRemoved([]);setEditing(false);
    } catch(e) {
      setError(e instanceof Error?e.message:"交卷失败，照片已保留，请重试。");
    } finally {lock.current=false;setBusy(false);setPhase(undefined);}
  }

  if(complete&&!editing&&!added.length&&!phase&&!removed.length)return <button type="button"
    className="text-button practice-reopen" disabled={busy} onClick={()=>setEditing(true)}>
    <Camera size={17}/>补交答卷
  </button>;

  return <section className="practice-upload" aria-label="交这份练习的答卷">
    <h3><Camera size={19}/>{supplement?"补交答卷":"交这份练习的答卷"}<small>{total} / 3 张</small></h3>
    <p className="reading-muted" role="status">
      {waiting?"已收到 "+previous.length+" 张，正在批改。可以先补拍，批改结束后再提交漏页。":
       supplement?"已交的照片默认保留。漏页直接补拍，重拍时先移除旧页。":
       "一次最多交 3 张。可以连续拍照，也可以从相册多选，拍全后一起交卷。"}
    </p>
    {complete&&<p className="reading-muted">补交会重新批改，已结算的小脚步不会重复发放。</p>}
    {total>0&&<div className="practice-photo-grid">
      {kept.map((photo,i)=><div key={photo.id}>
        <StudyImage src={"/assistant-api/learning/practice/photos/"+photo.id+"?size=thumb"} alt={"已交第"+(i+1)+"张"}/>
        <button type="button" className="text-button" disabled={disabled} aria-label={"移除已交第"+(i+1)+"张"}
          onClick={()=>{setRemoved([...removed,photo.id]);setError("");}}><X size={14}/>移除旧页</button>
      </div>)}
      {added.map((photo,i)=><div key={i}>
        <img src={"data:image/jpeg;base64,"+photo.image} alt={"待提交答卷第"+(i+1)+"张"}/>
        <button type="button" className="text-button" disabled={disabled} aria-label={"移除新选第"+(i+1)+"张"}
          onClick={()=>{setAdded(added.filter((_,n)=>n!==i));setError("");}}><X size={14}/>移除</button>
      </div>)}
    </div>}
    {removed.length>0&&<div className="reading-muted">移除的旧页不参与本次批改，历史记录保留。
      <button type="button" className="text-button" disabled={disabled||previous.length+added.length>3}
        onClick={()=>{setRemoved([]);setError("");}}>恢复旧页</button></div>}
    {total<3&&<PhotoActions count={total} disabled={disabled} add={add}/>}
    {phase==="reading"&&<p role="status">正在检查照片和卷号…</p>}
    {error&&<p role="alert" className="form-error">{error}</p>}
    {added.length>0&&<button type="button" className="button primary" disabled={disabled||waiting||total>3}
      aria-label={supplement?"确认补交并批改":"上传并批改这份练习"} onClick={()=>void send()}><Upload size={17}/>
      {phase==="submitting"?"正在交卷…":waiting?"等待本轮批改结束":(supplement?"确认补交":"上传并批改")+" · 共 "+total+" 张"}
    </button>}
    {complete&&<button type="button" disabled={disabled} className="text-button" onClick={()=>{setAdded([]);setRemoved([]);setError("");setEditing(false);}}>取消补交</button>}
  </section>;
}
