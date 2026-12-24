"use client";
import {wrongGuide} from "@/domain/help-guide";
import {capacityGuide} from "@/domain/grading-guide";
import {LessonBox,SolutionLesson} from "./solution-lesson";
import { SubjectBadge } from "@/components/subject-badge";
import {QuestionText, QuestionAnswers, QuestionNote} from "./question-layout";
import {useEffect,useRef,useState} from "react";
import {createPortal,flushSync} from "react-dom";
import {CheckCircle2,Undo2,ArrowLeft,BookOpen,ChevronRight,Eye,EyeOff,Image,Lightbulb,MessageCircle,Printer} from "lucide-react";
import type {MistakeView} from "@/domain/grading";
import {buildReviewBooks,changedSpan,type ReviewBook} from "@/domain/mistake-review";
import {homeworkPost} from "@/services/homework-gateway";
import {pagePhotoUrl} from "@/services/homework-photo";
import {PhotoPreviewButton} from "./photo-preview";
import css from "./mistake-review.module.css";

function Word({value,other}:{value:string;other:string}){
  const [start,change,end]=changedSpan(value,other);
  return <>{start}{change&&<mark>{change}</mark>}{end}</>;
}

function Explanation({item}:{item:MistakeView}){
  const q=item.question;
  const lesson=wrongGuide(q,capacityGuide(q)?.method);
  const answer=lesson?.answer||q.expectedAnswer.trim();
  const original=q.studentAnswer.trim();
  const correction=q.familyReview?.correction||q.dictationCorrection;
  const notes=[...new Set([q.explanation,q.causeExplanation,q.nextStep].map(t=>t?.trim()).filter(t=>t&&t!==answer&&t!=="原因待确认"))];
  return <div className={css.explanation}>
    {original?<QuestionAnswers wrong stack={Math.max(original.length,answer.length)>18||/\n/.test(original+answer)}
      student={{label:"我的原答",value:<Word value={original} other={answer}/>}}
      reference={answer?{label:"参考答案",value:<strong><Word value={answer} other={original}/></strong>}:undefined}/>:
      answer&&<div><small>参考答案</small><strong>{answer}</strong></div>}
    {correction&&correction!==answer&&<div><small>卷面订正</small><span>{correction}</span></div>}
    {!answer&&<p>这题没有明确的参考答案，请对照原卷核对。</p>}
    {lesson?<LessonBox {...lesson}/>:<SolutionLesson defer target={{source:"mistake",id:item.id}} revision={q.question+answer}/>}
    {notes.length>0&&<QuestionNote text={notes.join("\n")}/>}
  </div>;
}
function Lesson({book}:{book:ReviewBook}){
  return <div className={css.lesson}>
    <strong><Lightbulb size={18}/>先弄懂</strong>
    <p>{book.lesson[0]}</p>
    {book.lesson[1]&&<p><b>举个例子</b>　{book.lesson[1]}</p>}
  </div>;
}
function ReviewCard({item,number,quiz,saving,mark}:{item:MistakeView;number:number;quiz:boolean;saving:boolean;mark:()=>void}){
  const [revealed,setRevealed]=useState(false);
  const q=item.question;
  const source=item.provenance?.title||item.title;
  const point=(item.manualTags?.knowledge??q.knowledgePoints).filter(k=>k!=="待分类").join("、");
  return <article className={css.entry}>
    <div className={css.actions}>
      <small>{item.lastDate} · {source}{item.occurrences>1&&" · 收录 "+item.occurrences+" 次"}</small>
      {item.reviewAgain&&<strong className={css.again}>需要再次复习</strong>}
      <button className="text-button" disabled={saving} onClick={mark}>{item.reviewed?<><Undo2 size={16}/>撤销已复习</>:<><CheckCircle2 size={16}/>标记已复习</>}</button>
    </div>
    <h4>第{number}题</h4><QuestionText text={q.question||q.label}/>
    {!quiz&&point&&<small>知识点 · {point}</small>}
    {(!quiz||revealed)&&<Explanation item={item}/>}
    <div className={css.actions}>
      {quiz&&<button className="button primary compact" aria-expanded={revealed} onClick={()=>setRevealed(!revealed)}>{revealed?"收起讲解":"看答案和讲解"}</button>}
      {(item.pageId||item.imageUrl)&&<PhotoPreviewButton src={item.imageUrl||pagePhotoUrl(item.pageId,"full")} alt="这道错题的原卷"><Image size={16}/>看原题</PhotoPreviewButton>}
      {item.origin!=="exam"&&item.pageId&&item.date&&<button className="text-button" onClick={()=>window.dispatchEvent(new CustomEvent("xiaobu:ask-homework",{detail:{date:item.date,question:"我还没弄懂这题。请先讲清楚用到的知识点，再用一个简单的例子说明，最后带我回看原题。",gradingTopic:{pageId:item.pageId,questionId:q.id,label:(item.subject+" · "+q.label).slice(0,400),stem:q.question.slice(0,600)}}}))}><MessageCircle size={16}/>请小步讲一讲</button>}
    </div>
  </article>;
}

function bookTitle(book:ReviewBook){return book.subject+" · "+book.topic;}
function PrintBook({book,quiz}:{book:ReviewBook;quiz:boolean}){
  return createPortal(<div className={css.print}>
    <h1>{bookTitle(book)}　{quiz?"遮答自测":"专项复习本"} · {book.items.length} 题</h1>
    {!quiz&&<Lesson book={book}/>}
    {book.items.map((item,i)=><article key={item.id}>
      <small>{item.lastDate} · {item.provenance?.title||item.title}</small>
      <h4>第{i+1}题</h4><QuestionText text={item.question.question||item.question.label}/>
      {!quiz&&<Explanation item={item}/>}
    </article>)}
  </div>,document.body);
}

const perPage=8;
type ReadChunk=(offset:number,signal:AbortSignal)=>Promise<{total:number;items:MistakeView[]}>;
export function MistakeReview({read,close,filtered}:{read:ReadChunk;close:()=>void;filtered:boolean}){
  const [books,setBooks]=useState<ReviewBook[]>();
  const [selected,setSelected]=useState<string>();
  const [hide,setHide]=useState(true);
  const [saving,setSaving]=useState(false);
  const [saveError,setSaveError]=useState("");
  const [lastMark,setLastMark]=useState<MistakeView[]>([]);
  const [error,setError]=useState("");
  const [retry,setRetry]=useState(0);
  const [quiz,setQuiz]=useState(false);
  const [printing,setPrinting]=useState(false);
  const [page,setPage]=useState(0);
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{
    const controller=new AbortController();
    const signal=controller.signal;
    async function load(){
      const items:MistakeView[]=[];
      let total:number|undefined;
      do{
        const part=await read(items.length,signal);
        if(signal.aborted)return;
        if((total!==undefined&&total!==part.total)||(!part.items.length&&items.length<part.total))throw Error("错题本有更新，请重新整理。");
        total=part.total;
        items.push(...part.items);
      }while(items.length<total);
      setBooks(buildReviewBooks(items));
    }
    void load().catch(e=>{if(!signal.aborted)setError(e.message||"暂时无法整理复习本。");});
    return ()=>controller.abort();
  },[read,retry]);
  useEffect(()=>{
    heading.current?.focus({preventScroll:true});
    heading.current?.scrollIntoView({block:"start"});
  },[selected,page,quiz]);
  useEffect(()=>{
    const done=()=>setPrinting(false);
    window.addEventListener("afterprint",done);
    return ()=>window.removeEventListener("afterprint",done);
  },[]);
  const current=books?.find(b=>bookTitle(b)===selected);
  const scope=current?current.items:books?.flatMap(b=>b.items)??[];
  const pending=scope.filter(item=>!item.reviewed);
  const book=current&&{...current,items:hide?pending:scope};
  const visible=books?.map(b=>({...b,items:hide?b.items.filter(item=>!item.reviewed):b.items})).filter(b=>b.items.length);
  const subjects=[...new Set(visible?.map(b=>b.subject))].sort((a,b)=>["语文","数学","英语","科目待补充"].indexOf(a)-["语文","数学","英语","科目待补充"].indexOf(b));
  const pages=book?Math.ceil(book.items.length/perPage):0;
  function open(next?:ReviewBook){setSelected(next&&bookTitle(next));setLastMark([]);setSaveError("");setQuiz(false);setPage(0);setPrinting(false);}
  async function mark(items:MistakeView[],reviewed:boolean){
    if(saving||!items.length)return;
    setSaving(true);setSaveError("");
    try{
      await homeworkPost("/practice/mistake-review",{reviewed,items:items.map(item=>({id:item.id,stamp:item.reviewStamp}))});
      const ids=new Set(items.map(item=>item.id));
      setBooks(previous=>previous?.map(b=>({...b,items:b.items.map(item=>ids.has(item.id)?{...item,reviewed,reviewAgain:false}:item)})));
      setLastMark(reviewed?items:[]);
      if(hide&&reviewed)setPage(p=>Math.max(0,Math.min(p,Math.ceil((pending.length-items.length)/perPage)-1)));
    }catch(e){
      setSaveError(e instanceof Error?e.message:"未能保存复习进度，请重试。");
      heading.current?.scrollIntoView({block:"start"});
    }finally{setSaving(false);}
  }
  return <section className={"card grade-panel "+css.review} aria-label="专项复习本">
    <div className={css.actions}>
      <button className="text-button" disabled={saving} onClick={()=>book?open():close()}><ArrowLeft size={16}/>{book?"全部专项":"返回错题本"}</button>
      {!!book?.items.length&&<button className="text-button" disabled={saving} onClick={()=>{flushSync(()=>setPrinting(true));window.print();}}><Printer size={16}/>{quiz?"打印自测题":"打印本专项"}</button>}
    </div>
    <h2 ref={heading} tabIndex={-1}>{book?bookTitle(book)+" · "+book.items.length+" 题":"专项复习本"}</h2>
    {!!scope.length&&<div className={css.actions}>
      <label className={css.filter}><input type="checkbox" checked={hide} disabled={saving} onChange={e=>{setHide(e.target.checked);setPage(0);setLastMark([]);}}/>隐藏已复习</label>
      <small aria-live="polite">{saving?"正在保存…":"已复习 "+(scope.length-pending.length)+" / "+scope.length+" 题"}</small>
    </div>}
    {saveError&&<p role="alert">{saveError}</p>}
    {!!lastMark.length&&hide&&<div className={css.actions} role="status">
      <small>刚标记了 {lastMark.length} 题</small>
      <button className="text-button" disabled={saving} onClick={()=>mark(lastMark,false)}><Undo2 size={16}/>撤销已复习</button>
    </div>}
    {!!scope.length&&hide&&!pending.length&&<p>已全部复习。取消勾选「隐藏已复习」可以回看和撤销。</p>}
    {error?<p role="alert">{error} <button className="text-button" onClick={()=>{setError("");setRetry(n=>n+1);}}>重试</button></p>:
      !books?<p role="status">正在按知识点整理错题…</p>:!book&&<>
        {(!scope.length||visible?.length)?<p>{filtered?"按当前筛选范围整理。":""}{books.length?"先看例子，弄懂错在哪里，再遮住答案试一试。":"还没有可整理的错题。"}</p>:null}
        {subjects.map(subject=><section className={css.group} key={subject} data-subject={subject}>
          <h3><SubjectBadge subject={subject} /></h3>
          {visible?.filter(b=>b.subject===subject).map(b=><button key={b.topic} className={css.topic} onClick={()=>open(b)}>
            <BookOpen size={18}/><strong>{b.topic}</strong><span>{b.items.length} 题</span><ChevronRight size={17}/>
          </button>)}
        </section>)}
      </>}
    {book&&book.items.length>0&&<>
      {!quiz&&<Lesson book={book}/>}
      <div className={css.actions}>
        <h3>{quiz?"想好再看答案":"回看我的错题"}</h3>
        <button className="text-button" onClick={()=>{setQuiz(!quiz);setPrinting(false);}}>{quiz?<><Eye size={17}/>回到讲解</>:<><EyeOff size={17}/>遮住答案自测</>}</button>
      </div>
      {book.items.slice(page*perPage,(page+1)*perPage).map((item,i)=><ReviewCard key={item.id+String(quiz)} item={item} quiz={quiz} saving={saving} mark={()=>mark([item],!item.reviewed)} number={page*perPage+i+1}/>)}
      {pages>1&&<nav className="mistake-pagination" aria-label="专项翻页">
        <button className="button secondary compact" disabled={!page} onClick={()=>setPage(page-1)}>上一页</button>
        <span>第 {page+1} / {pages} 页</span>
        <button className="button secondary compact" disabled={page+1>=pages} onClick={()=>setPage(page+1)}>下一页</button>
      </nav>}
      {pending.length>1&&<div className={css.actions}>
        <button className="text-button" disabled={saving} onClick={()=>{
          if(window.confirm("将本专项剩余的 "+pending.length+" 题（含其他页）全部标记为已复习？"))void mark(pending,true);
        }}><CheckCircle2 size={16}/>本专项剩余 {pending.length} 题全部标为已复习</button>
      </div>}
      {printing&&<PrintBook book={book} quiz={quiz}/>}
    </>}
  </section>;
}
