"use client";
import {useEffect,useRef,useState} from "react";
import {PracticeSourceLinks} from "./practice-sources";
import {SolutionStatus,SolutionText,type Solutions} from "./practice-solutions";
import {CorrectionNote,practiceCorrections} from "./shared-correction";
import {QuestionText} from "./question-layout";
import {formatPracticeQuestionText} from "@/domain/practice-question-text";
import {PhotoPreviewButton,StudyImage} from "./photo-preview";
import {previewSources} from "@/services/photo-source";
import {practiceTargets} from "@/domain/practice-parts";
import type {PracticeView,PracticePart} from "@/domain/practice";
import type {RoomPaperView} from "@/domain/practice-room";
import {ink, paperKey, paperMarks} from "@/domain/practice-mark-layout";
type Reading=Partial<Pick<PracticePart,"studentAnswer"|"expectedAnswer"|"explanation"|"confidence">>;
type MarkAnswer=Omit<RoomPaperView["answers"][number],"parts"> & Reading & {
  parts?:(Pick<PracticePart,"sub"|"blank"|"verdict"|"mark"> & Reading)[]
};
export function PracticeMarks({item,solutions}:{item:PracticeView;solutions:Solutions}){
  if(!item.result||item.status!=="graded"||!item.photos.length)return null;
  const wholeOnly = item.result.answers.some(a => !a.parts?.length &&
    practiceTargets(item.paper?.questions.find(q => q.id === a.questionId)?.question ?? "").length > 1);
  return <details className="xb-paper-marks"><summary>原卷批改 · {item.result.answers.length} 题</summary>
    {wholeOnly && <p>这次有多空题只保留了整题结论，整题标记不代表每一空都错。重新提交答卷后可逐空查看。</p>}
    <MarkedPaper id={item.id} solutions={solutions} photos={item.photos.map(p=>({id:p.id,src:"/assistant-api/learning/practice/photos/"+p.id}))}
      answers={item.result.answers} questionIds={item.paper?.questions.map(q=>q.id)}/>
  </details>;
}
type RoomPage = RoomPaperView["photos"][number];
type MarkPhoto = {id:string;src:string;roomPage?:RoomPage};

// Reuse the loaded image only while its authorized page descriptor is in RoomPaperCache.
// The OSS response is no-store and cannot be fetched into a canvas across origins.
const roomPreviews = new WeakMap<RoomPage,HTMLImageElement>();
function RoomPreview({page,src,alt}:{
  page:RoomPage;src:string;alt:string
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
      else image.dataset.failed="true";
    };
    image.onload=()=>{image.dataset.loaded="true";roomPreviews.set(page,image);};
    if(!cached)image.src=local+"&delivery=study";
    slot.current!.appendChild(image);
    return ()=>{image.onload=null;image.onerror=null;image.remove();};
  },[page,src,alt]);
  return <div ref={slot}/>;
}

export function MarkedPaper({id:sheetId,photos,answers,questionIds,solutions}:{
  solutions:Solutions;
  id:string;photos:MarkPhoto[];answers:MarkAnswer[];questionIds?:string[]
}){
  const [marked,setMarked]=useState(true);
  const [note,setNote]=useState("");
  // The on-screen overlay and saved JPEG must use exactly the same marks.
  const ids=questionIds??solutions.paper?.questions.map(q=>q.id);
  const rows = paperMarks(answers, ids);
  const [selected,select]=useState<string>();
  const guide=useRef<HTMLDivElement>(null);
  const current=rows.find(row=>row.label===selected)??rows.find(row=>row.verdict==="wrong"||row.verdict==="blank")??rows[0];
  const questionId=ids?.[current?.num-1];
  const graded=answers.find(a=>a.questionId===questionId);
  const reading=current?.detail?graded?.parts?.find(p=>p.sub===current.sub&&p.blank===current.blank):graded;
  const solution=graded&&solutions.paper?.questions.find(q=>q.id===questionId);
  const shared=solution && graded?.parts && graded.verdict==="wrong" && current?.detail && current.verdict==="wrong"
    ? practiceCorrections(formatPracticeQuestionText(solution.question),graded.parts,current.sub).find(n=>n.blanks.includes(current.blank))
    : undefined;
  function reveal(label:string){
    select(label);
    requestAnimationFrame(()=>{
      guide.current?.focus({preventScroll:true});
      guide.current?.scrollIntoView({block:"start"});
    });
  }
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
        {i===0&&rows.length>0&&<button type="button" className="button secondary xb-mark-toggle"
          onClick={()=>{setNote("");setMarked(value=>!value);}}>{marked?"隐藏批改":"显示批改"}</button>}
        {marked&&rows.length>0
          ? <button type="button" className="button secondary xb-mark-save" onClick={()=>void saveImage(i)}>保存第 {i+1} 张批改图</button>
          : <PhotoPreviewButton original className="button secondary xb-mark-original" src={p.src}
              alt={"答卷第"+(i+1)+"张原图"} label={"查看第"+(i+1)+"张高清原图"}>查看高清原图</PhotoPreviewButton>}
      </div>
      <figure>
        <div className="xb-mark-photo">
          {/* Keep the decoded page mounted. Only explicit zoom or export needs the original. */}
          {p.roomPage
            ? <RoomPreview page={p.roomPage} src={p.src} alt={"答卷第"+(i+1)+"张"}/>
            : <StudyImage key={p.src} loading="lazy" onLoad={e=>{e.currentTarget.dataset.loaded="true";}} alt={"答卷第"+(i+1)+"张"} src={previewSources(p.src).src}
                onError={e=>{e.currentTarget.dataset.failed="true";}}/>}
          <span className="xb-page-loading" role="status">正在加载第 {i+1} 张答卷…</span>
          <span className="xb-page-error" role="alert">照片加载失败，请重新打开原卷。</span>
          {marked&&rows.map(({mark,label,detail,verdict})=>mark?.photo===p.id&&
            <b key={label} data-part={detail || undefined} data-verdict={verdict} aria-label={label+" "+ink[verdict].name}
              style={{left:mark.x/10+"%",top:mark.y/10+"%",color:ink[verdict].color}}>{ink[verdict].symbol}
              {solutions.enabled&&<button type="button" aria-label={"查看"+label+"的答案和思路"} onClick={()=>reveal(label)}/>}
            </b>)}
        </div>
        {marked&&rows.length>0&&<svg className="xb-paper-key" role="img" aria-label={"全卷批改，"+description}
          viewBox={"0 0 "+key.width+" "+key.height} style={{background}}>
          {key.text.map(({value,x,y,size,color,verdict},j)=>
            <text key={j} x={x} y={y} fontSize={size} fill={color} data-verdict={verdict} dominantBaseline="central">{value}</text>)}
        </svg>}
      </figure>
    </div>)}
    {marked&&current&&solutions.enabled&&<div className="xb-mark-guide" ref={guide} tabIndex={-1}>
      <div className="xb-guide-heading">答案与解题思路</div>
      <div className="xb-guide-list" role="group" aria-label="按题查看答案">
        {rows.map(row=><button type="button" key={row.label} aria-pressed={current.label===row.label}
          data-verdict={row.verdict} onClick={()=>select(row.label)}>
          {row.label} <span aria-label={ink[row.verdict].name}>{ink[row.verdict].symbol}</span>
        </button>)}
      </div>
      <div aria-live="polite">
        <SolutionStatus data={solutions}/>
        {solution?<><strong>{current.label} · {ink[current.verdict].name}</strong>
          <QuestionText text={formatPracticeQuestionText(solution.question)} activeSub={current.sub}/>
          {reading?.studentAnswer&&current.verdict!=="blank"&&<p className="xb-guide-answer">我的作答　{reading.studentAnswer}</p>}
          {current.detail&&reading?.expectedAnswer&&current.verdict!=="uncertain"&&<div className="question-key"><b>本空应填</b>{reading.expectedAnswer}</div>}
          {shared&&<CorrectionNote note={shared}/>}
          <SolutionText solution={solution} target={solutions.sheet&&current.verdict==="wrong"?
            {source:solutions.room?"room":"practice",sheet:solutions.sheet,id:solution.id}:undefined}/>
          <PracticeSourceLinks questionId={solution.id}/>
        </>:solutions.paper&&<p>这道题未匹配到参考答案。</p>}
      </div>
    </div>}
    {note&&<p role="alert">{note}</p>}
  </div>;
}
