"use client";
import {useEffect,useState,type RefObject} from "react";
import {Copy,Download,Images,Share2,X} from "lucide-react";
import type {TravelEntry} from "@/domain/season-travel";
import {travelCaption,travelShareData} from "@/domain/travel-share";
import {tripPoster} from "./trip-poster";
import {TripDialog} from "./trip-dialog";
import css from "./trip-reader.module.css";

// Reuse the reader's decoded photos. A fresh JPEG has no source EXIF, GPS or private filename.
async function photoFile(image:HTMLImageElement,index:number){
 await image.decode();
 const canvas=document.createElement("canvas");
 const scale=Math.min(1,2048/Math.max(image.naturalWidth,image.naturalHeight));
 canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
 canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
 try{
  const ctx=canvas.getContext("2d");
  if(!ctx)throw Error();
  ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",.93));
  if(!blob)throw Error();
  return new File([blob],"travel-"+(index+1)+".jpg",{type:"image/jpeg",lastModified:0});
 }finally{canvas.width=canvas.height=0}
}

function SavePhoto({file}:{file:File}){
 const [url,setUrl]=useState("");
 useEffect(()=>{
  const src=URL.createObjectURL(file);
  setUrl(src);return ()=>URL.revokeObjectURL(src);
 },[file]);
 if(!url)return null;
 return <div className={css.exportPhoto}>
  <img src={url} alt="待保存的日志照片"/>
  <a href={url} download={file.name}><Download size={16}/>下载这张照片</a>
 </div>;
}

function supported(data:ShareData){
 if(typeof navigator.share!=="function")return false;
 try{return navigator.canShare?navigator.canShare(data):!data.files}catch{return false}
}

type ShareProps={article:RefObject<HTMLElement|null>;entry:TravelEntry};

function Moments({article,entry,close}:ShareProps&{close:()=>void}){
 const text=travelCaption(entry);
 const [poster,setPoster]=useState<{file:File;url:string}>();
 const [notice,report]=useState(""),[manual,setManual]=useState(false),[busy,setBusy]=useState(false);
 useEffect(()=>{
  let stopped=false,url="";
  const photos=Array.from(article.current!.querySelectorAll("img"));
  tripPoster(photos,entry.title?.trim()||"",entry.text.trim()).then(file=>{
   if(stopped)return;
   url=URL.createObjectURL(file);
   setPoster({file,url});
  }).catch(()=>{if(!stopped)report("合成失败，请返回保存照片并复制文案。")});
  return ()=>{stopped=true;if(url)URL.revokeObjectURL(url)};
 },[article,entry.title,entry.text]);
 const payload=poster?{files:[poster.file]}:undefined;
 const canSend=payload&&supported(payload);
 async function send(){
  if(!payload||busy)return;
  setBusy(true);
  try{await navigator.share(payload)}
  catch(error){
   if((error as Error)?.name!=="AbortError")report("无法打开分享菜单，请长按保存图片，再到朋友圈选图。");
  }finally{setBusy(false)}
 }
 async function copyCaption(){
  try{await navigator.clipboard.writeText(text);report("文案已复制，可在朋友圈文字框粘贴。")}
  catch{setManual(true)}
 }
 return <TripDialog label="朋友圈分享图" close={close}>
  <header className={css.toolbar}>
   <h2>朋友圈分享图</h2>
   <button type="button" aria-label="关闭" onClick={close}><X size={20}/></button>
  </header>
  {poster&&<div className={css.poster}>
   <img src={poster.url} alt="朋友圈单图预览"/>
  </div>}
  <div className={css.sharing}>
   {poster&&<div className={css.shareActions}>
    {text&&<button type="button" onClick={copyCaption}><Copy size={16}/>复制文案</button>}
    <a href={poster.url} download={poster.file.name}><Download size={16}/>下载</a>
    {canSend&&<button type="button" className={css.send} disabled={busy} onClick={send}><Share2 size={16}/>分享单图</button>}
   </div>}
   {manual&&<textarea aria-label="长按复制文案" readOnly rows={3} value={text} onFocus={e=>e.target.select()}/>}
   <small role="status">{notice||(!poster?"正在生成分享图…":canSend?"点「分享单图」，选微信 → 分享到朋友圈。":"可长按保存图片，再到朋友圈选图。")}</small>
   {poster&&text&&!notice&&<small>文案已排进图里，朋友圈文字框需复制后粘贴。</small>}
  </div>
 </TripDialog>
}

export function TripShare({article,entry}:ShareProps){
 const count=entry.photos.length,text=travelCaption(entry);
 const [files,ready]=useState<File[]>();
 const [retry,again]=useState(0),[busy,pending]=useState(false);
 const [note,report]=useState(""),[panel,show]=useState<"photos"|"copy"|"moments">();
 useEffect(()=>{
  let stopped=false;
  const images=Array.from(article.current!.querySelectorAll("img"));
  async function prepare(){
   const results:File[]=[];
   for(const image of images){
    if(stopped)return;
    try{results.push(await photoFile(image,results.length))}catch{break}
   }
   if(!stopped)ready(results);
  }
  void prepare();
  return ()=>{stopped=true};
 },[article,count,retry]);
 const failed=!!files&&files.length!==count;
 const data=files&&!failed?travelShareData(text,files,supported):undefined;
 const onlyPhotos=!!data&&!!text&&!data.text;
 const help=failed?"照片未加载完整，请重试。":!files?"正在准备照片…":!data?
  (count?"请保存照片"+(text?"、复制文案":"")+"，再到小红书或朋友圈发布。":"请复制文案，再到小红书或朋友圈发布。"):
  onlyPhotos?"本机仅支持分享图片，请先复制文案。":count?"发朋友圈可合成一张图，分张发请先保存图片。":"请在系统菜单选择分享应用。";
 async function share(payload:ShareData|undefined){
  if(!payload||busy)return;
  pending(true);report("");
  try{
   // Keep the user gesture. All image processing must finish before this click.
   await navigator.share(payload);
   if(panel==="photos")show(undefined);
   report(text&&count?"如文案没有带过去，可复制后粘贴。":"请在目标应用确认发布。");
  }catch(error){
   if((error as Error)?.name!=="AbortError"){
    show(undefined);
    report("分享未完成，请"+(count?"保存图片":"")+(text&&count?"、":"")+(text?"复制文案":"")+"后手动发布。");
   }
  }finally{pending(false)}
 }
 async function copy(){
  try{await navigator.clipboard.writeText(text);report("文案已复制，可到小红书或朋友圈粘贴。")}
  catch{show("copy")}
 }
 return <section className={css.sharing} aria-label="分享到小红书或朋友圈">
  <div className={css.shareActions+" "+css.shareMain}>
   {count>0&&<button type="button" className={css.send} disabled={!files||failed||busy} onClick={()=>show("moments")}><Images size={17}/>朋友圈</button>}
   {text&&<button type="button" onClick={copy}><Copy size={16}/>复制文案</button>}
   {count>0&&<button type="button" disabled={!files||failed} onClick={()=>show("photos")}><Download size={16}/>保存图片</button>}
   {failed?<button type="button" className={css.send} onClick={()=>{
    article.current?.querySelectorAll("img").forEach(img=>{if(!img.naturalWidth)img.src=img.src});
    report("");ready(undefined);again(n=>n+1);
   }}>重试加载</button>:data&&<button type="button" className={count?undefined:css.send} onClick={()=>share(data)} disabled={busy}>
    <Share2 size={16}/>{!count?"分享文字":!text||onlyPhotos?"分享图片":"分享图文"}
   </button>}
  </div>
  <small role="status">{note||help}</small>
  {panel==="moments"?<Moments article={article} entry={entry} close={()=>show(undefined)}/>:panel&&<TripDialog label={panel==="photos"?"保存图片":"复制文案"} close={()=>show(undefined)}>
   <header className={css.toolbar}>
    <h2>{panel==="photos"?"保存图片":"复制文案"}</h2>
    <button type="button" aria-label="关闭" onClick={()=>show(undefined)}><X size={20}/></button>
   </header>
   <div className={css.exportBody}>
    {panel==="photos"?<>
     {files&&supported({files})&&<div className={css.shareActions}>
      <button type="button" className={css.send} disabled={busy} onClick={()=>share({files})}>
       <Share2 size={16}/>分享或存储 {files.length} 张图片
      </button>
     </div>}
     <small>长按图片存入相册，再从微信朋友圈选择多张照片。{text&&"文案可返回日志复制。"}</small>
     {files?.map(file=><SavePhoto file={file} key={file.name}/>)}
    </>:<>
     <small>请长按下方文字，选择全选并复制。</small>
     <textarea aria-label="日志文案" readOnly rows={6} value={text} onFocus={e=>e.target.select()}/>
    </>}
   </div>
  </TripDialog>}
 </section>
}
