"use client";
import {useState} from "react";
import {Image as ImageIcon, ScanLine} from "lucide-react";
import {roomRoot,type RoomPaperView,type RoomTrial} from "@/domain/practice-room";
import {useSolutions} from "./practice-solutions";
import {MarkedPaper} from "./practice-marks";
import {matchPracticePages} from "./practice-photos";

export function RoomOriginal({sheet,request,refresh,loadOriginal,canSeeAnswers}:{
  sheet:RoomTrial;canSeeAnswers:boolean;
  request:(path:string,body?:unknown)=>Promise<RoomPaperView>;
  refresh:()=>Promise<void>;
  loadOriginal:()=>Promise<RoomPaperView>;
}){
  const [paper,setPaper]=useState<RoomPaperView>();
  const solutions=useSolutions(canSeeAnswers&&paper?.answers.length?sheet.id:undefined,true);
  const [error,setError]=useState(""),[busy,setBusy]=useState("");
  const [files,setFiles]=useState<File[]>([]);
  const base="items/"+sheet.id+"/";
  async function view(){
    if(busy)return;
    if(paper){setPaper(undefined);setError("");return;}
    setBusy("正在打开原卷…");setError("");
    try{setPaper(await loadOriginal());}
    catch(e){setError((e as Error).message);}
    finally{setBusy("");}
  }
  async function restore(){
    if(busy||!files.length)return;
    setBusy("正在核对原照片…");setError("");
    try{
      const {photos}=await matchPracticePages(files,sheet.id);
      await request(base+"restore",{photos});
      await refresh();
    }catch(e){setError((e as Error).message);}
    finally{setBusy("");}
  }
  if(sheet.needsOriginal)return <div className="xb-scan-upload">
    <strong>这次测试只保留了批改结果</strong>
    <p>选回当时提交的照片，匹配成功就能查看原卷。不会重新批改或扣费。</p>
    <label className="xb-scan-picker">
      <ImageIcon size={20}/><span>{files.length?"已选 "+files.length+" 张 · 重新选择":"选择上次的答卷照片"}</span>
      <input type="file" multiple accept="image/*" disabled={!!busy} onChange={e=>{
        const chosen=Array.from(e.currentTarget.files??[]);
        if(chosen.length){setFiles(chosen);setError("");}
        e.currentTarget.value="";
      }}/>
    </label>
    {!!files.length&&<button type="button" className="button primary" disabled={!!busy} onClick={()=>void restore()}>{busy||"补回原卷照片"}</button>}
    {error&&<p role="alert">{error}</p>}
  </div>;
  if(!sheet.photoVersion)return null;
  const graded=sheet.state==="done"||sheet.state==="review";
  return <div className="xb-room-original">
    <button type="button" className="button secondary" disabled={!!busy} aria-expanded={!!paper} onClick={()=>void view()}>
      <ScanLine size={19}/>{busy||(paper?"收起原卷":graded?"查看原卷批改":"查看答卷原图")}
    </button>
    {error&&<p role="alert">{error}</p>}
    {paper&&<MarkedPaper id={sheet.id} solutions={solutions} photos={paper.photos.map(p=>p.image
      ? {id:p.id,src:"data:image/jpeg;base64,"+p.image}
      : {id:p.id,roomPage:p,src:roomRoot+base+"original?v="+sheet.photoVersion+"&photo="+encodeURIComponent(p.id)})} answers={paper.answers}/>}
  </div>;
}
