"use client";
import { SubjectBadge } from "@/components/subject-badge";
import { useRef, useState } from "react";
import { PhotoActions, PhotoInput } from "./photo-input";
import { X, Camera, CheckCircle2, CircleAlert, Images, LoaderCircle, Upload } from "lucide-react";
import { preparePracticePhoto, matchPracticePages } from "./practice-photos";
import { sheetCode, type RoomSheet } from "@/domain/practice-room";
import type { PracticeView } from "@/domain/practice";

type Target=Pick<RoomSheet,"date"|"subject"|"id">;
type Photo=Awaited<ReturnType<typeof preparePracticePhoto>>;
type Phase="idle"|"reading"|"chosen"|"uploading"|"received";

export function UploadReceipt({sheet,count,trial=false}:{sheet:RoomSheet;count?:number;trial?:boolean}){
  const failed=sheet.state==="failed"||sheet.state==="gradingFailed";
  const pending=sheet.state==="submitted";
  const Icon=failed?CircleAlert:pending?LoaderCircle:CheckCircle2;
  return <div className={"xb-upload-receipt"+(failed?" is-failed":"")} role={failed?"alert":"status"}>
    <Icon size={21} aria-hidden="true" className={pending?"xb-scan-spin":undefined}/>
    <div>
      <strong>{failed?"已上传 · 批改未完成":pending?"上传成功 · 批改中":sheet.firstBlank?(sheet.hasUncertain?"已批改 · 有未答题和待核对项":"已批改 · 有未答题"):sheet.hasUncertain?"已批改 · 待核对":"批改完成"}</strong>
      <small>{trial?"测试练习 · 仅供演示":sheet.subject} · 卷号 {sheetCode(sheet.id)}{count?" · "+count+" 张照片":""}</small>
      {(failed||pending||sheet.firstBlank||sheet.hasUncertain)&&<small>{failed
        ?trial?"请重新上传测试答卷。":"答卷已保存，请家长在小练习里重试。"
        :pending?"结果会自动更新，请勿重复上传。":
        sheet.firstBlank?sheet.firstBlank+" · 未答题"+(sheet.hasUncertain?"，"+(sheet.firstReview||"另有作答")+"待核对":"") : (sheet.firstReview||"作答")+"待核对，请家长在小练习里查看原卷。"}</small>}
    </div>
  </div>;
}

export function ScanUpload({items,submit,lookup,selected,trialId,sheets,onResult,launchLabel,concealed,onStart}:{
  trialId?:string;sheets?:RoomSheet[];onResult?:()=>void;
  items:Target[];selected?:Target;
  launchLabel?:string;concealed?:boolean;onStart?:()=>void;
  lookup?:(id:string)=>Promise<PracticeView>;
  submit:(id:string,photos:Photo[])=>Promise<void>
}){
  const picker=useRef<HTMLInputElement>(null);
  const [files,setFiles]=useState<File[]>([]);
  const [collapsed,setCollapsed]=useState(false);
  const [photos,setPhotos]=useState<Photo[]>([]);
  const [target,setTarget]=useState<Target>();
  const [phase,setPhase]=useState<Phase>("idle");
  const [count,setCount]=useState(0),[page,setPage]=useState(1);
  const [error,setError]=useState("");
  const [missing,setMissing]=useState(false);
  const lock=useRef(false);
  const busy=phase==="reading"||phase==="uploading";
  const current=target&&sheets?.find(s=>s.id===target.id);
  const received=phase==="received"&&target;
  function clear(){
    setFiles([]);setPhotos([]);setTarget(undefined);setMissing(false);setPhase("idle");setError("");setCount(0);
  }
  async function choose(files:File[]){
    if(!files.length||lock.current)return;
    lock.current=true;
    onStart?.();setCollapsed(false);setError("");setPhase("reading");setCount(files.length);setPage(1);
    try{
      const batch=await matchPracticePages(files,selected?.id,setPage);
      let item=selected??items.find(s=>s.id===batch.id);
      if(!item&&batch.id&&lookup)item=await lookup(batch.id);
      if(batch.id&&!item){
        const same=sheets?.find(s=>s.id===batch.id);
        if(same?.state==="expired")throw Error("这份小练习已过期，请使用新题单。");
        if(same&&["submitted","gradingFailed","review","done"].includes(same.state)){
          setPhotos([]);setFiles([]);setTarget(same);setCount(0);setPhase("received");return;
        }
        throw Error("当前授权中没有这份题单，请联系家长。");
      }
      setFiles(files);
      setMissing(!batch.id);
      setTarget(item??(missing?target:undefined));
      setPhotos(batch.photos);setPhase("chosen");
    }catch(e){
      // A rejected addition must not discard the pages already checked.
      setError((e as Error).message);
      setCount(photos.length);setPhase(photos.length?"chosen":"idle");
    }
    finally{lock.current=false;}
  }
  async function send(){
    if(lock.current||!target||phase!=="chosen")return;
    lock.current=true;setPhase("uploading");setError("");
    try{
      await submit(target.id,photos);
      setFiles([]);setPhotos([]);setPhase("received");
    }catch(e){setError((e as Error).message);setPhase("chosen");}
    finally{lock.current=false;}
  }
  const hasPanel=phase!=="idle"||!!error;
  const open=hasPanel&&!collapsed&&!concealed;
  const launcher=launchLabel&&<>
    <button type="button" className={selected?"button secondary":"button primary"} disabled={busy}
      aria-expanded={open} onClick={()=>{
        if(!hasPanel){picker.current?.click();return;}
        if(!open)onStart?.();
        setCollapsed(open);
      }}>
      <Camera size={18} aria-hidden="true"/>{open?"收起交卷":hasPanel&&!received?"继续交卷":received?"查看回执":launchLabel}
    </button>
    <PhotoInput picker={picker} label="选择答卷照片" disabled={busy} add={choose}/>
  </>;
  if(launchLabel&&!open)return launcher;
  if(received)return <>{launcher}<div className="xb-scan-upload">
    {sheets?<UploadReceipt sheet={current&&current.state!=="ready"?current:{...received,title:"",state:"submitted"}} count={count} trial={received.id===trialId}/>
      :<div role="status" className="xb-upload-receipt"><CheckCircle2 size={21}/><div><strong>已上传 {count} 张照片</strong><small>卷号 {sheetCode(received.id)} · 在题单中查看批改进度</small></div></div>}
    {received.id===trialId&&current?.state==="done"&&onResult&&<button type="button" className="button primary" onClick={onResult}>查看测试结果</button>}
    {items.length>0&&<button type="button" className="button secondary" onClick={()=>{clear();if(launchLabel)picker.current?.click();}}>继续交卷</button>}
  </div></>;
  return <>{launcher}<div className="xb-scan-upload">
    {launchLabel||photos.length>0?<div role="status" aria-live="polite">
      {busy&&<LoaderCircle className="xb-scan-spin" size={17}/>}
      {phase==="reading"?"已选 "+count+" 张 · 正在识别 "+page+"/"+count:
       phase==="uploading"?"正在上传 "+count+" 张照片…":
       photos.length?"已选 "+photos.length+" / 3 张 · 待上传":"可拍照或从相册选择 1–3 张答卷"}
    </div>:
    <label className={"xb-scan-picker"+(phase==="idle"?"":" has-selection")}>
      {busy?<LoaderCircle className="xb-scan-spin" size={22}/>:phase==="chosen"?<Images size={22}/>:<Camera size={22}/>}
      <span role="status" aria-live="polite">
        <strong>{phase==="reading"?"已选 "+count+" 张 · 正在识别 "+page+"/"+count:
          phase==="uploading"?"正在上传 "+count+" 张照片…":
          phase==="chosen"?"已选 "+count+" 张照片 · 待上传":"选择答卷照片"}</strong>
        <small>{busy?"请稍候，无需重复点击。":"可连续拍照或多选 1–3 张，拍全卷号和作答页。"}</small>
      </span>
      <input aria-label="选择答卷照片" disabled={busy} type="file" accept="image/*" multiple
        onChange={e=>{
          const input=e.currentTarget;
          const files=Array.from(input.files??[]);
          if(files.length)void choose(files).finally(()=>{input.value="";});
        }}/>
    </label>}
    {error&&<div className="xb-upload-error" role="alert">{error}</div>}
    {photos.length>0&&<>
      {missing&&<p role="alert">没有读到二维码，请核对卷号后再提交。</p>}
      {!target&&<label>选择对应题单<select value="" onChange={e=>setTarget(items.find(s=>s.id===e.target.value))}>
        <option value="">请选择</option>{items.map(s=><option key={s.id} value={s.id}>{s.id===trialId?"测试练习（仅供演示） · ":""}{s.date} · {s.subject} · {sheetCode(s.id)}</option>)}
      </select></label>}
      {target&&<b>{target.id===trialId?"测试练习 · ":""}<SubjectBadge subject={target.subject} /> {target.date} · 卷号 {sheetCode(target.id)}</b>}
      {target&&target.id===trialId&&<p>测试卷将调用 AI 真实批改，按现有预算计费。只保留本次结果，不发奖励。</p>}
      <div className="practice-photo-grid">{photos.map((p,i)=><div key={i}>
        <img src={"data:image/jpeg;base64,"+p.image} alt={"第"+(i+1)+"张答卷"}/>
        <button type="button" disabled={busy} className="text-button" aria-label={"移除第"+(i+1)+"张"}
          onClick={()=>photos.length===1?clear():void choose(files.filter((_,n)=>n!==i))}><X size={14}/>移除</button>
      </div>)}</div>
    </>}
    {(launchLabel||files.length>0)&&files.length<3&&<PhotoActions count={files.length} disabled={busy} add={more=>void choose([...files,...more])}/>}
    {photos.length>0&&<button type="button" className="button primary" disabled={!target||busy} onClick={()=>void send()}>
        <Upload size={17}/>{busy?"正在上传…":"确认上传并批改"}
      </button>}
    {(photos.length>0||launchLabel&&error)&&<button type="button" className="button secondary" disabled={busy} onClick={clear}>取消</button>}
  </div></>;
}
