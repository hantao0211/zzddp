"use client";

import {createContext, useContext, useEffect, useRef, useState} from "react";
import {createPortal} from "react-dom";
import {ChevronRight, X} from "lucide-react";
import type {PracticeView} from "@/domain/practice";
import {QuestionText} from "./question-layout";
import {PhotoPreviewButton} from "./photo-preview";

type Source = PracticeView["sources"][number];
// Only the family sheet provides these snapshots. The room cannot open family records.
export const PracticeSourceContext = createContext<Pick<PracticeView,"paper"|"sources"> | null>(null);

export function SourceContent({source}:{source:Source}) {
  return <>
    <strong>{source.title}</strong>
    <QuestionText text={source.question}/>
    {!!source.knowledgePoints.length && <p>知识点：{source.knowledgePoints.join("、")}</p>}
    {source.photoUrl && <PhotoPreviewButton src={source.photoUrl} alt={source.title+"的来源照片"}>查看来源原图</PhotoPreviewButton>}
  </>;
}

function SourceDialog({source,close}:{source:Source;close:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  return createPortal(<dialog ref={ref} className="reading-dialog practice-source-dialog" aria-label="来源错题"
    onCancel={e=>{e.preventDefault();e.stopPropagation();close();}}>
    <header><h2>来源错题</h2>
      <button type="button" className="icon-button" aria-label="关闭来源错题" onClick={close}><X size={20}/></button>
    </header>
    <div className="reading-dialog-body"><SourceContent source={source}/></div>
  </dialog>,document.body);
}

export function PracticeSourceLinks({questionId}:{questionId:string}) {
  const sheet=useContext(PracticeSourceContext);
  const [selected,setSelected]=useState<string>();
  const trigger=useRef<HTMLButtonElement|null>(null);
  const question=sheet?.paper?.questions.find(q=>q.id===questionId);
  if (!sheet || !question?.sourceMistakeIds?.length) return null;
  const sources=[...new Set(question.sourceMistakeIds)].flatMap(id=>{
    const source=sheet.sources.find(s=>s.id===id);
    return source?[source]:[];
  });
  if (!sources.length) return null;
  const current=sources.find(s=>s.id===selected);
  return <div className="practice-source-links">
    {sources.map((source,index)=><button key={source.id} type="button" aria-haspopup="dialog"
      onClick={event=>{trigger.current=event.currentTarget;setSelected(source.id);}}>
      <span>来源错题{sources.length>1 && " "+(index+1)}</span>
      <span>{source.title}{source.title && source.question && " · "}{source.question||(!source.title && "查看原题")}</span>
      <ChevronRight aria-hidden="true" size={16}/>
    </button>)}
    {current && <SourceDialog source={current} close={()=>{
      setSelected(undefined);
      trigger.current?.focus({preventScroll:true});
    }}/>}
  </div>;
}
