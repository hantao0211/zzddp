"use client";
import {usableMethod,type LessonTarget} from "@/domain/solution-lesson";
import {SolutionLesson} from "./solution-lesson";
import {practiceExplanation} from "@/domain/practice-explanation";
import {useEffect,useState} from "react";
import type {PracticePaper} from "@/domain/practice";
import {accountRequest} from "./account-login";
import {QuestionInline,QuestionNote} from "./question-layout";

export type Solution=PracticePaper["questions"][number];

// Fetch only through the existing permission-checked document endpoint. Never
// attach an answer key to a photo, saved image, shared cache or worksheet.
export function useSolutions(id?:string,room=false,revision=""){
  const [attempt,retry]=useState(0);
  const path=id?`learning/${room?"room":"practice"}/items/${id}/document?answers=1&format=json`:"";
  const key=path+"#"+revision+"#"+attempt;
  const [result,setResult]=useState<{key:string;paper?:PracticePaper;error?:string}>();
  useEffect(()=>{
    if(!path){setResult(undefined);return;}
    const controller=new AbortController();
    accountRequest(path,undefined,"GET",controller.signal).then((paper:PracticePaper)=>{
      if(!paper?.questions?.length)throw Error("暂无参考答案。");
      if(!controller.signal.aborted)setResult({key,paper:{...paper,questions:paper.questions.map(q=>({
        ...q,explanation:practiceExplanation(q.explanation,q.sourceMistakeIds)
      }))}});
    }).catch(e=>{
      if(!controller.signal.aborted)setResult({key,error:e instanceof Error?e.message:"暂时无法读取参考答案。"});
    });
    return ()=>controller.abort();
  },[path,key]);
  const current=result?.key===key?result:undefined;
  return {sheet:id,room,enabled:!!path,paper:current?.paper,error:current?.error,retry:()=>retry(n=>n+1)};
}

export type Solutions=ReturnType<typeof useSolutions>;
export function SolutionStatus({data}:{data:Solutions}){
  if(!data.enabled||data.paper)return null;
  return data.error?<div role="alert">{data.error} <button type="button" className="text-button" onClick={data.retry}>重新加载答案</button></div>
    :<p role="status">正在读取参考答案…</p>;
}

export function SolutionText({solution,target,omitAnswer=false,omitReason=false}:{
  target?:LessonTarget;solution:Solution;omitAnswer?:boolean;omitReason?:boolean
}){
  return <>
    {!omitAnswer&&solution.answer&&<div className="question-key"><b>参考答案</b><span><QuestionInline text={solution.answer}/></span></div>}
    {!omitReason&&(target?<SolutionLesson target={target} revision={solution.answer}
      method={usableMethod(solution.explanation,solution.answer)}/>:
      solution.explanation&&<QuestionNote label="解题思路" text={solution.explanation}/>)}
  </>;
}
