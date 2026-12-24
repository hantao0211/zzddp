"use client";
import {useEffect,useRef,useState} from "react";
import {Lightbulb} from "lucide-react";
import {methodLines,type LessonResult,type LessonTarget} from "@/domain/solution-lesson";
import {QuestionInline} from "./question-layout";

type Step={text:string;title?:string};
export function LessonBox({start,steps}:{start?:string;steps:Step[]}){
  return <section className="practice-explanation question-note grade-lesson" aria-label="解题思路">
    <strong><Lightbulb size={16} aria-hidden="true"/>解题思路</strong>
    {start&&<p>{start}</p>}
    <ol>{steps.map(({title,text},i)=><li key={i}>{title&&<b>{title}</b>}<p><QuestionInline text={text}/></p></li>)}</ol>
  </section>;
}

export function SolutionLesson({method,target,revision="",defer=false}:{
  method?:string;target?:LessonTarget;revision?:string;defer?:boolean
}){
  if(method)return <LessonBox steps={methodLines(method).map(text=>({text}))}/>;
  if(!target)return null;
  const room=target.source==="room";
  const url=room?"/assistant-api/learning/room/items/"+target.sheet+"/lesson":"/assistant-api/learning/practice/lesson";
  const body=JSON.stringify(room?{id:target.id}:target);
  return <Supplement key={url+body+revision} url={url} body={body} defer={defer}/>;
}

function Supplement({url,body,defer}:{url:string;body:string;defer:boolean}){
  const [result,setResult]=useState<LessonResult|"error">();
  const [attempt,request]=useState(defer?0:1);
  const ref=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(!attempt)return;
    const controller=new AbortController();
    const load=()=>{
      fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body,
        credentials:"same-origin",cache:"no-store",signal:controller.signal})
        .then(async res=>{if(!res.ok)throw Error();return res.json();})
        .then(value=>{if(!controller.signal.aborted)setResult(value);})
        .catch(()=>{if(!controller.signal.aborted)setResult("error");});
    };
    // Scrolling a long paper or opening a list must not enqueue every explanation.
    let observer:IntersectionObserver|undefined;
    if(attempt===1 && !defer && ref.current && typeof IntersectionObserver!=="undefined"){
      observer=new IntersectionObserver(entries=>{
        if(entries.some(e=>e.isIntersecting)){observer?.disconnect();load();}
      });
      observer.observe(ref.current);
    }else load();
    return ()=>{observer?.disconnect();controller.abort();};
  },[attempt,body,url,defer]);
  if(result && result!=="error" && "steps" in result)
    return <LessonBox steps={result.steps.map(text=>({text}))}/>;
  return <section ref={ref} className="practice-explanation question-note grade-lesson" aria-live="polite">
    <strong><Lightbulb size={16} aria-hidden="true"/>解题思路</strong>
    {!attempt||result==="error"?<p>{result==="error"&&"暂时没能加载讲解。"}
      <button type="button" className="text-button" onClick={()=>{setResult(undefined);request(n=>n+1);}}>
        {attempt?"重试":"查看分步讲解"}</button></p>:
      result?<p>还缺{result.missing}，请对照原题补充后再看讲解。</p>:<p>正在整理这道题的步骤…</p>}
  </section>;
}
