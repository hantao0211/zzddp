"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Camera, ImagePlus, Trash2 } from "lucide-react";

type Photo = { id: string; file: File };
function Preview({file,number}:{file:File;number:number}) {
  const [url,setUrl]=useState("");
  useEffect(()=>{const next=URL.createObjectURL(file);setUrl(next);return()=>URL.revokeObjectURL(next);},[file]);
  return url?<img src={url} alt={`第${number}页预览`}/>:null;
}
export function ExamUploadForm({busy,submit}:{busy:string;submit:(files:File[],scope:string,note:string)=>void}) {
  const [photos,setPhotos]=useState<Photo[]>([]),[scope,setScope]=useState(""),[note,setNote]=useState(""),[error,setError]=useState("");
  const picker=useRef<HTMLInputElement>(null),camera=useRef<HTMLInputElement>(null);
  function add(files:FileList|null){
    if(!files)return;const added=Array.from(files);setError("");
    if(photos.length+added.length>12){setError("每份试卷最多 12 张，请先移除不需要的照片。");return;}
    if(added.some(f=>!f.size||f.size>20*1024*1024||!["image/jpeg","image/png","image/webp"].includes(f.type))){setError("请选择每张 20 MB 以内的 JPG、PNG 或 WebP 照片。");return;}
    setPhotos(current=>[...current,...added.map(file=>({id:crypto.randomUUID(),file}))]);
  }
  function move(index:number,delta:number){setPhotos(current=>{const next=[...current];[next[index],next[index+delta]]=[next[index+delta],next[index]];return next;});}
  return <form className="exam-form" onSubmit={e=>{e.preventDefault();if(!photos.length){setError("请先添加试卷照片。");return;}submit(photos.map(p=>p.file),scope,note.trim());}}>
    <input hidden ref={picker} aria-label="添加试卷照片" type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={!!busy} onChange={e=>{add(e.target.files);e.target.value="";}}/>
    <input hidden ref={camera} aria-label="拍摄试卷照片" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={!!busy} onChange={e=>{add(e.target.files);e.target.value="";}}/>
    <div className="exam-tools"><button type="button" className="button secondary compact" disabled={!!busy} onClick={()=>picker.current?.click()}><ImagePlus size={17}/>添加照片</button><button type="button" className="text-button" disabled={!!busy} onClick={()=>camera.current?.click()}><Camera size={17}/>拍一张</button><span>已选 {photos.length} / 12 张</span></div>
    <small>可一次多选，也可分次添加。下面的顺序就是试卷页序。</small>
    <ol className="exam-upload-photos">{photos.map((photo,index)=><li key={photo.id}><Preview file={photo.file} number={index+1}/><div><strong>第 {index+1} 页</strong><small>{photo.file.name}</small><div className="exam-tools">
      <button type="button" className="icon-button" disabled={!!busy||index===0} aria-label={`第${index+1}页上移`} onClick={()=>move(index,-1)}><ArrowUp size={16}/></button>
      <button type="button" className="icon-button" disabled={!!busy||index===photos.length-1} aria-label={`第${index+1}页下移`} onClick={()=>move(index,1)}><ArrowDown size={16}/></button>
      <button type="button" className="text-button" disabled={!!busy} aria-label={`移除第${index+1}页照片`} onClick={()=>setPhotos(current=>current.filter(p=>p.id!==photo.id))}><Trash2 size={16}/>移除</button>
    </div></div></li>)}</ol>
    <label>给小步的本卷说明（选填）<textarea name="note" rows={3} maxLength={2000} value={note} disabled={!!busy} onChange={e=>setNote(e.target.value)} placeholder="例如：题号打叉的题已划去，不需要做；答案旁的红叉仍是老师判错。"/></label>
    <small>说明随本卷保存，识读和复查看原图时都会参考。</small>
    <label>试卷归属<select value={scope} disabled={!!busy} onChange={e=>setScope(e.target.value)}><option value="">自动判断</option><option value="curricular">课内</option><option value="extracurricular">课外</option></select></label>
    {error&&<p role="alert" className="form-error">{error}</p>}
    <button className="button primary" disabled={!!busy||!photos.length}>{busy||`上传 ${photos.length||""} 张并整理错题`}</button>
  </form>;
}
