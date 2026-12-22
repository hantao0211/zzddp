"use client";
import {useEffect,useRef,useState} from "react";
import {StudyImage} from "./photo-preview";
import {previewSources} from "@/services/photo-source";
import {answerPartLabel} from "@/domain/practice-issues";
import {partLabel, practiceTargets} from "@/domain/practice-parts";
import type {PracticeView,PracticePart} from "@/domain/practice";
import type {RoomPaperView} from "@/domain/practice-room";
import {ink, paperKey, paperMarks} from "@/domain/practice-mark-layout";
type MarkAnswer=RoomPaperView["answers"][number];
const labels={correct:"✓ 正确",wrong:"× 错误",uncertain:"? 待核对",blank:"○ 未答题"};
export function PartResults({parts}:{parts:PracticePart[]}) {
  return <ul className="practice-parts">{parts.map(part => (
    <li key={partLabel(part)} data-verdict={part.verdict}>
      <strong>{answerPartLabel(parts,part)}</strong>
      <span>{part.verdict === "blank"
        ? part.expectedAnswer && <>参考答案 <b>{part.expectedAnswer}</b></>
        : <>{part.studentAnswer || "未辨清"}{part.verdict === "wrong" && <> · 应填 <b>{part.expectedAnswer}</b></>}</>}
      </span>
      <strong>{labels[part.verdict]}</strong>
      {part.verdict !== "correct" && part.explanation && <small>{part.explanation}</small>}
    </li>
  ))}</ul>;
}

export function PracticeMarks({item}:{item:PracticeView}){
  if(!item.result||item.status!=="graded"||!item.photos.length)return null;
  const wholeOnly = item.result.answers.some(a => !a.parts?.length &&
    practiceTargets(item.paper?.questions.find(q => q.id === a.questionId)?.question ?? "").length > 1);
  return <details className="xb-paper-marks"><summary>原卷批改 · {item.result.answers.length} 题</summary>
    {wholeOnly && <p>这次有多空题只保留了整题结论，整题标记不代表每一空都错。重新提交答卷后可逐空查看。</p>}
    <MarkedPaper id={item.id} photos={item.photos.map(p=>({id:p.id,src:"/assistant-api/learning/practice/photos/"+p.id}))}
      answers={item.result.answers} questionIds={item.paper?.questions.map(q=>q.id)}/>
  </details>;
}
type RoomPage = RoomPaperView["photos"][number];
type MarkPhoto = {id:string;src:string;roomPage?:RoomPage};

// Reuse the loaded image only while its authorized page descriptor is in RoomPaperCache.
// The OSS response is no-store and cannot be fetched into a canvas across origins.
const roomPreviews = new WeakMap<RoomPage,HTMLImageElement>();
function RoomPreview({page,src,alt,onFailure}:{
  page:RoomPage;src:string;alt:string;onFailure:(message:string)=>void
}){
  const slot=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const local=src+"&size=screen";
    const cached=roomPreviews.get(page);
    const image=cached??new Image();
    image.alt=alt;
    image.loading="lazy";
    image.referrerPolicy="no-referrer";
    image.onerror=()=>{
      roomPreviews.delete(page);
      if(image.getAttribute("src")!==local)image.src=local;
      else onFailure("照片加载失败，请重新打开原卷。");
    };
    image.onload=()=>{image.dataset.loaded="true";roomPreviews.set(page,image);};
    if(!cached)image.src=local+"&delivery=study";
    slot.current!.appendChild(image);
    return ()=>{image.onload=null;image.onerror=null;image.remove();};
  },[page,src,alt,onFailure]);
  return <div ref={slot}/>;
}

export function MarkedPaper({id:sheetId,photos,answers,questionIds}:{
  id:string;photos:MarkPhoto[];answers:MarkAnswer[];questionIds?:string[]
}){
  const [marked,setMarked]=useState(true);
  const [note,setNote]=useState("");
  // The on-screen overlay and saved JPEG must use exactly the same marks.
  const rows = paperMarks(answers, questionIds);
  const key = paperKey(rows);
  const description = rows.map(row => row.label+" "+ink[row.verdict].name).join("，");
  const background = "#faf4e9";
  async function saveImage(index:number){
    try{
      const img=new Image();
      img.src=photos[index].src;
      await img.decode();
      const canvas=document.createElement("canvas");
      canvas.width=img.naturalWidth;
      const scale=canvas.width/key.width;
      canvas.height=img.naturalHeight+Math.ceil(key.height*scale);
      const ctx=canvas.getContext("2d")!;
      ctx.drawImage(img,0,0);

      ctx.textBaseline="middle";ctx.textAlign="center";
      for(const {mark,detail,verdict} of rows){
        if(mark?.photo!==photos[index].id)continue;
        const size=canvas.width*(detail ? 0.046 : 0.055);
        ctx.font="bold "+size+"px sans-serif";
        const x=mark.x/1000*canvas.width;
        const y=mark.y/1000*img.naturalHeight;
        ctx.fillStyle=ink[verdict].color;
        ctx.strokeStyle="#fff";
        ctx.lineWidth=size/9;
        ctx.strokeText(ink[verdict].symbol,x,y);
        ctx.strokeStyle=ink[verdict].color;
        ctx.lineWidth=size/28;
        ctx.strokeText(ink[verdict].symbol,x,y);
        ctx.fillText(ink[verdict].symbol,x,y);
      }
      ctx.translate(0,img.naturalHeight);
      ctx.scale(scale,scale);
      ctx.fillStyle=background;
      ctx.fillRect(0,0,key.width,key.height+1);
      ctx.textAlign="left";
      for(const {value,x,y,color,size} of key.text){
        ctx.fillStyle=color;
        ctx.font="bold "+size+"px sans-serif";
        ctx.fillText(value,x,y);
      }
      const link=document.createElement("a");
      link.href=canvas.toDataURL("image/jpeg",.94);
      link.download="批改-"+sheetId.slice(0,8)+"-"+(index+1)+".jpg";link.click();setNote("");
    }catch{setNote("暂时无法保存批改图，请稍后重试。");}
  }
  return <div className="xb-paper-marks">
    {photos.map((p,i)=><div key={p.id}>
      <div className="xb-mark-actions">
        {i===0&&<button type="button" className="button secondary" onClick={()=>{setNote("");setMarked(!marked);}}>{marked?"查看原图":rows.length?"显示批改":"返回预览"}</button>}
        {marked&&rows.length>0&&
          <button type="button" className="button secondary xb-mark-save" onClick={()=>void saveImage(i)}>保存第 {i+1} 张批改图</button>}
      </div>
      <figure>
        <div className="xb-mark-photo">
          {marked&&p.roomPage
            ? <RoomPreview page={p.roomPage} src={p.src} alt={"答卷第"+(i+1)+"张"} onFailure={setNote}/>
            : <StudyImage key={marked?"preview":"full"} loading="lazy" onLoad={e=>{e.currentTarget.dataset.loaded="true";}} alt={"答卷第"+(i+1)+"张"} src={marked?previewSources(p.src).src:p.src}
                onError={()=>setNote("照片加载失败，请重新打开原卷。")}/>}
          {marked&&rows.map(({mark,label,detail,verdict})=>mark?.photo===p.id&&
            <b key={label} data-part={detail || undefined} data-verdict={verdict} aria-label={label+" "+ink[verdict].name}
              style={{left:mark.x/10+"%",top:mark.y/10+"%",color:ink[verdict].color}}>{ink[verdict].symbol}</b>)}
        </div>
        {marked&&rows.length>0&&<svg className="xb-paper-key" role="img" aria-label={"全卷批改，"+description}
          viewBox={"0 0 "+key.width+" "+key.height} style={{background}}>
          {key.text.map(({value,x,y,size,color,verdict},j)=>
            <text key={j} x={x} y={y} fontSize={size} fill={color} data-verdict={verdict} dominantBaseline="central">{value}</text>)}
        </svg>}
      </figure>
    </div>)}
    {note&&<p role="alert">{note}</p>}
  </div>;
}
