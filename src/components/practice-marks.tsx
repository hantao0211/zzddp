"use client";
import {useState} from "react";
import type {PracticeView} from "@/domain/practice";
import type {RoomPaperView} from "@/domain/practice-room";
type MarkAnswer=RoomPaperView["answers"][number];
const labels={correct:"✓ 正确",wrong:"× 错误",uncertain:"? 待核对",blank:"○ 空题"};
export function PracticeMarks({item}:{item:PracticeView}){
  if(!item.result||item.status!=="graded"||!item.photos.length)return null;
  return <details className="xb-paper-marks"><summary>原卷批改 · {item.result.answers.length} 题</summary>
    <MarkedPaper id={item.id} photos={item.photos.map(p=>({id:p.id,src:"/assistant-api/learning/practice/photos/"+p.id}))}
      answers={item.result.answers} questionIds={item.paper?.questions.map(q=>q.id)}/>
  </details>;
}
export function MarkedPaper({id:sheetId,photos,answers,questionIds}:{
  id:string;photos:{id:string;src:string}[];answers:MarkAnswer[];questionIds?:string[]
}){
  const [marked,setMarked]=useState(true);
  const [note,setNote]=useState("");
  const rows=answers.map((a,i)=>({a,num:(questionIds?.indexOf(a.questionId)??i)+1}));
  const positioned=(a:MarkAnswer)=>a.mark&&photos.some(p=>p.id===a.mark!.photo)
    &&!rows.some(r=>r.a!==a&&r.a.mark?.photo===a.mark!.photo&&Math.abs(r.a.mark!.y-a.mark!.y)<28&&Math.abs(r.a.mark!.x-a.mark!.x)<50);
  const fallback=rows.filter(r=>!positioned(r.a));
  async function saveImage(id:string,index:number){
    try{
      const img=new Image();
      img.src=photos[index].src;
      await img.decode();
      const canvas=document.createElement("canvas");
      canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
      const ctx=canvas.getContext("2d")!;
      ctx.drawImage(img,0,0);
      const size=canvas.width*0.042;
      ctx.font="bold "+size+"px sans-serif";
      ctx.textBaseline="middle";ctx.textAlign="center";
      ctx.strokeStyle="#fff";ctx.lineWidth=Math.max(2,size/12);
      for(const {a} of rows){
        if(a.mark?.photo!==id||!positioned(a))continue;
        const x=Math.max(0.03,Math.min(.96,a.mark.x/1000-.03))*canvas.width;
        const y=Math.min(canvas.height-size/2,Math.max(size/2,a.mark.y/1000*canvas.height));
        ctx.fillStyle=["correct","wrong"].includes(a.verdict)?"#c22335":"#965000";
        ctx.strokeText(labels[a.verdict][0],x,y);ctx.fillText(labels[a.verdict][0],x,y);
      }
      const link=document.createElement("a");
      link.href=canvas.toDataURL("image/jpeg",.94);
      link.download="批改-"+sheetId.slice(0,8)+"-"+(index+1)+".jpg";link.click();setNote("");
    }catch{setNote("暂时无法保存批改图，请稍后重试。");}
  }
  return <div className="xb-paper-marks">
    {photos.map((p,i)=><div key={p.id}>
      <div className="xb-mark-actions">
        {i===0&&rows.length>0&&<button type="button" className="button secondary" onClick={()=>setMarked(!marked)}>{marked?"查看原图":"显示批改"}</button>}
        {marked&&rows.some(r=>r.a.mark?.photo===p.id&&positioned(r.a))&&
          <button type="button" className="button secondary xb-mark-save" onClick={()=>void saveImage(p.id,i)}>保存第 {i+1} 张批改图</button>}
      </div>
      <figure>
      <img loading="lazy" alt={"答卷第"+(i+1)+"张"} src={p.src} onError={()=>setNote("照片加载失败，请重新打开原卷。")}/>
      {marked&&rows.map(({a,num})=>a.mark?.photo===p.id&&positioned(a)&&
        <b key={a.questionId} data-verdict={a.verdict} aria-label={"第"+num+"题 "+labels[a.verdict]}
          style={{left:Math.max(3,Math.min(96,a.mark.x/10-3))+"%",top:a.mark.y/10+"%"}}>{labels[a.verdict][0]}</b>)}
      </figure>
    </div>)}
    {note&&<p role="alert">{note}</p>}
    {marked&&fallback.length>0&&<p>未能可靠定位，单独列出<br/>{fallback.map(({a,num})=>"第"+num+"题 "+labels[a.verdict]).join("　")}</p>}
  </div>;
}
