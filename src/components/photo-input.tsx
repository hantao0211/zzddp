"use client";
import { useRef, type Ref } from "react";
import { Camera, Upload } from "lucide-react";

export const homeworkFormats = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif,application/pdf";

export function PhotoInput({picker, label, accept="image/*", camera=false, disabled, add}:{
  picker:Ref<HTMLInputElement>;label:string;accept?:string;camera?:boolean;disabled?:boolean;add:(files:File[])=>void;
}){
  return <input className="visually-hidden" ref={picker} type="file" multiple={!camera}
    accept={accept} capture={camera?"environment":undefined} aria-label={label} disabled={disabled}
    onChange={e=>{
      const files=Array.from(e.currentTarget.files??[]);
      e.currentTarget.value="";
      if(files.length)add(files);
    }}/>;
}

export function PhotoActions({count,disabled,add,homework=false,travel=false,daily=false}:{
  count:number;disabled:boolean;add:(files:File[])=>void;homework?:boolean;travel?:boolean;daily?:boolean;
}){
  const gallery=useRef<HTMLInputElement>(null),camera=useRef<HTMLInputElement>(null);
  return <>
    <PhotoInput picker={gallery} label={daily?"选择日志照片":travel?"选择旅行照片":homework?"继续选择照片或扫描件":"继续选择答卷照片"}
      accept={homework?homeworkFormats:"image/*"} disabled={disabled} add={add}/>
    <PhotoInput picker={camera} camera label={daily?"拍摄日志照片":travel?"拍摄旅行照片":homework?"拍摄作业照片":"拍摄答卷照片"} disabled={disabled} add={add}/>
    <div className="hw-add-files">
      <button type="button" className="text-button" disabled={disabled} onClick={()=>gallery.current?.click()}>
        <Upload size={17}/>{count?"继续添加":"选择照片"}
      </button>
      <button type="button" className="text-button" disabled={disabled} onClick={()=>camera.current?.click()}>
        <Camera size={17}/>{count?"再拍一张":"拍照"}
      </button>
    </div>
  </>;
}
