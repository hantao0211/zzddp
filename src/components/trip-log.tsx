import {useEffect,useRef,useState} from "react";
import {ChevronLeft,ChevronRight,NotebookPen,PenLine,Trash2} from "lucide-react";
import type {TravelEntry} from "@/domain/season-travel";
import {PhotoPreviewButton} from "./photo-preview";
import {TripDialog} from "./trip-dialog";
import {TripShare} from "./trip-share";
import css from "./trip-reader.module.css";

export const travelPhoto=(id:string,size?:"thumb"|"screen")=>id.startsWith("blob:")?id:"/assistant-api/learning/practice/season-photo/"+id+(size?"?size="+size:"");

// Keep original downloads, sharing and local drafts on their existing paths.
export function TravelPreview({id,size,alt,daily=false}:{daily?:boolean;id:string;size:"thumb"|"screen";alt:string}){
 const local=travelPhoto(id,size);
 const [failed,setFailed]=useState("");
 const image=useRef<HTMLImageElement>(null);
 const remote=!daily&&!id.startsWith("blob:")&&failed!==local;
 useEffect(()=>{
   if(!remote||size!=="screen")return;
   const timeout=setTimeout(()=>{if(!image.current?.complete)setFailed(local)},6000);
   return ()=>clearTimeout(timeout);
 },[local,remote,size]);
 return <img ref={image} alt={alt} loading={size==="thumb"?"lazy":"eager"} decoding="async" referrerPolicy="no-referrer"
   src={remote?local.replace("?size=","?delivery=trip&size="):local}
   onError={remote?()=>setFailed(local):undefined}/>;
}

function TravelPhotos({ids,daily}:{ids:string[];daily:boolean}){
 const track=useRef<HTMLDivElement>(null);
 const [index,setIndex]=useState(0);
 function move(step:number){
  const el=track.current!;
  el.scrollTo({left:(index+step)*el.clientWidth,behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
 }
 return <div className={css.gallery}>
  <div ref={track} className={css.slides} onScroll={event=>{
   const el=event.currentTarget;
   if(el.clientWidth)setIndex(Math.max(0,Math.min(ids.length-1,Math.round(el.scrollLeft/el.clientWidth))));
  }}>
   {ids.map((id,i)=><PhotoPreviewButton key={id} className={css.slide} src={travelPhoto(id)} alt={"日志照片 "+(i+1)} label={"放大第"+(i+1)+"张照片"}>
    <TravelPreview daily={daily} id={id} size="screen" alt={"日志照片 "+(i+1)}/>
   </PhotoPreviewButton>)}
  </div>
  {ids.length>1&&<>
   <span className={css.position} aria-live="polite">{index+1} / {ids.length}</span>
   <button type="button" aria-label="上一张照片" disabled={!index} onClick={()=>move(-1)}><ChevronLeft/></button>
   <button type="button" aria-label="下一张照片" disabled={index===ids.length-1} onClick={()=>move(1)}><ChevronRight/></button>
  </>}
 </div>
}

// Derive a display title only. Never split or rewrite the saved text of older logs.
function logCopy(entry:TravelEntry,number:number,daily:boolean){
 if(entry.title)return {heading:entry.title,body:entry.text};
 const [first,...rest]=entry.text.split("\n");
 if(first&&first.length<=40)return {heading:first,body:rest.join("\n").trimStart()};
 return {heading:(daily?(entry.text?"日常随记":"日志照片"):(entry.text?"沿途随记":"旅行照片"))+" "+number,body:entry.text};
}

export function TripLog({entry,number,place,date,time,edit,remove,daily=false}:{daily?:boolean;entry:TravelEntry;number:number;place:string;date:string;time:{list:string;detail:string};edit?:()=>void;remove?:()=>void}){
 const [open,setOpen]=useState(false);
 const article=useRef<HTMLElement>(null);
 const {heading,body}=logCopy(entry,number,daily);
 const label=daily?"日常手记":"沿途日志";
 const cover=entry.photos[0];
 return <>
  <button type="button" className={css.preview} aria-haspopup="dialog" onClick={()=>setOpen(true)}>
   {cover?<TravelPreview daily={daily} id={cover} size="thumb" alt=""/>:<span className={css.noPhoto}><NotebookPen size={21}/></span>}
   <span className={css.previewCopy}>
    <strong>{entry.title||entry.text.split("\n")[0]||heading}</strong>
    <small><time dateTime={entry.createdAt}>{time.list}</time>{entry.location&&<span>{entry.location}</span>}</small>
   </span>
   <ChevronRight size={17}/>
  </button>
  {open&&<TripDialog full label={label} close={()=>setOpen(false)}>
   <header className={css.toolbar}>
    <button type="button" onClick={()=>setOpen(false)} aria-label={"返回"+label}><ChevronLeft size={24}/></button>
    <div><span>{place} · {date}</span></div>
    <div className={css.logActions}>
     {edit&&<button type="button" aria-label="编辑日志" onClick={()=>{setOpen(false);edit()}}><PenLine size={16}/>编辑</button>}
     {remove&&<button type="button" aria-label="删除日志" onClick={()=>{
      if(!confirm("删除 "+date+" 的「"+heading+"」？\n仅删除这条日志和它独有的照片，其他日志会保留。删除后无法恢复。"))return;
      setOpen(false);remove();
     }}><Trash2 size={16}/>删除</button>}
    </div>
   </header>
   <article ref={article} className={css.story}>
    {!!entry.photos.length&&<TravelPhotos daily={daily} ids={entry.photos}/>}
    <div className={css.copy}>
     <h2>{heading}</h2>
     {body&&<p>{body}</p>}
     <footer className={css.logMeta}>
      <time dateTime={entry.createdAt}>{time.detail}</time>
      {entry.location&&<span>{entry.location}</span>}
     </footer>
    </div>
   </article>
   <TripShare key={JSON.stringify(entry.photos)} article={article} entry={entry}/>
  </TripDialog>}
 </>
}
