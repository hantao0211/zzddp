"use client";
import {PracticeComparison} from "./practice-comparison";
import {PracticeSourceContext,SourceContent} from "./practice-sources";
import { SubjectBadge } from "@/components/subject-badge";
import {QuestionText} from "./question-layout";
import {StudyImage} from "./photo-preview";
import {RewardAmount} from "./reward-amount";
import {GrowthRecapCard} from "./growth-recap";
import {useEffect,useRef,useState} from "react";
import {Printer,Plus,ListFilter,ChevronUp,ChevronDown,ChevronLeft,ChevronRight,BookOpen,RefreshCw,X,Check,Clock3} from "lucide-react";
import {accountRequest} from "./account-login";
import {EarningAmount} from "./earning-amount";
import {StepAmount} from "./growth-tokens";
import room from "./room.module.css";
import { PhotoPreviewButton } from "./photo-preview";
import { PracticePdfDownload, PracticePrintPreview } from "./practice-print-preview";
import {TutorialButton} from "./study-tutorial";
import {PracticeResult} from "./practice-results";
import {useSolutions, SolutionStatus} from "./practice-solutions";
import {PracticeMarks} from "./practice-marks";
import {ScanUpload} from "./practice-scan-upload";
import {practiceRateLabel,type PracticeRates,type PracticeOffer,sheetCode} from "@/domain/practice-room";
import {PracticeAnswerUpload} from "./practice-answer-upload";
import { formatPracticeQuestionText } from "@/domain/practice-question-text";
import {answerPartLabel, practiceIssues} from "@/domain/practice-issues";
import {firstPracticePage,practiceHistory,type PracticeQuery} from "@/domain/practice-history";
import type {PracticeView,PracticeSubject,PracticeAnswer} from "@/domain/practice";
import type { HomeworkScopeSource } from "@/domain/homework-scope";
import type {StudentProfileView} from "@/domain/student-profile";
const call=(path:string,value?:unknown,method="POST")=>accountRequest("learning/practice/"+path,value,method);
const message=(e:unknown)=>e instanceof Error?e.message:"操作未完成，请稍后重试。";
const sheetStatus=(p:PracticeView)=>!p.paper&&p.status==="failed"?"出题未成功":labels[p.status];
const labels={expired:"已过期",queued:"排队中",generating:"正在出题与校验",ready:"题单已准备好",grading:"正在批改",graded:"批改已完成",failed:"处理尚未完成"};
type State=ReturnType<typeof practiceHistory<PracticeView>> & {offer:PracticeOffer;nextPoints:number;rewardRules:import("@/domain/reward-settings").PracticeRewardRules;today:string;viewer:{id:string;role:string};profile:StudentProfileView|null;subjects:{subject:PracticeSubject;curricular:number;extracurricular:number;unknown:number;pendingSources?:HomeworkScopeSource[];rewardEligible:boolean}[]};
export function PracticeCenter({active=true,openSource}:{active?:boolean;openSource?:(source:HomeworkScopeSource)=>void}){const activeRef=useRef(active);activeRef.current=active;const[data,setData]=useState<State|null>(null),[selected,setSelected]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");const live=useRef(true),earned=useRef(""),reading=useRef<AbortController|null>(null);
 const [rulesOpen,setRulesOpen]=useState(false);
 const [choosing,setChoosing]=useState(false);
 const query=useRef(firstPracticePage);
 const selectedRef=useRef<string|null>(null);
 function select(id:string|null){selectedRef.current=id;setSelected(id);}
 const listTitle=useRef<HTMLDivElement>(null);
 const [turning,setTurning]=useState(false);
 async function load(next?:PracticeQuery,turn=false){
   const target=next??query.current;
   const params=new URLSearchParams({page:String(target.page),ready:target.onlyReady?"1":"0",expired:target.showExpired?"1":"0"});
   if(selectedRef.current)params.set("selected",selectedRef.current);
   reading.current?.abort();
   const request=reading.current=new AbortController();
   setTurning(turn);
   try{
     const state=await accountRequest("learning/practice/state?"+params,undefined,"GET",request.signal) as State;
     if(!live.current||request.signal.aborted)return;
     // A previous service version may still return its unpaged state during rollout.
     if(!state.history)Object.assign(state,practiceHistory(state.items,state.today,target,selectedRef.current??undefined));
     const {page,onlyReady,showExpired}=state.history;
     query.current={page,onlyReady,showExpired};
     setData(state);setError("");
     const signature=state.today+":"+state.history.rewardTotal;
     if(earned.current&&earned.current!==signature)window.dispatchEvent(new Event("xiaobu:growth-updated"));
     earned.current=signature;
     if(turn)requestAnimationFrame(()=>{
       const title=listTitle.current;
       if(title&&title.getBoundingClientRect().top<0)title.scrollIntoView({block:"start"});
     });
   }catch(e){if(live.current&&!request.signal.aborted)setError(message(e));}
   finally{if(reading.current===request){reading.current=null;setTurning(false);}}
 }
 useEffect(()=>{
   live.current=true;void load();
   const timer=setInterval(()=>{if(activeRef.current&&!document.hidden&&!reading.current)void load();},5000);
   const clear=()=>{setData(null);select(null);setRulesOpen(false);setChoosing(false);setNotice("");setError("");earned.current="";query.current=firstPracticePage;void load();};
   window.addEventListener("xiaobu:session-changed",clear);
   return()=>{live.current=false;reading.current?.abort();clearInterval(timer);window.removeEventListener("xiaobu:session-changed",clear);};
 },[]);
 const parent=data?.viewer.role==="parent"||data?.viewer.role==="admin";
 const history=data?.history;
 const available=data?[...data.history.pinned,...data.items]:[];
 const detail=available.find(p=>p.id===selected);
 return <section className="practice-center" aria-label="课内小练习">
   <header className="practice-toolbar">
     <h2><BookOpen size={20}/>15分钟小练习</h2>
     {data&&active&&<GrowthRecapCard scope="practice" today={data.today} refresh={load}/>}
     <TutorialButton topic="practice"/>
   </header>
   {error&&<div><p className="form-error" role="alert">{error}</p><button className="button primary compact" onClick={()=>void load()}>重新读取</button></div>}
   {notice&&<p className="reading-notice" role="status">{notice}</p>}
   {!data||!history?<p role="status">正在打开小练习…</p>:<>
     <section className={room.desk+" practice-desk"} aria-label="出题与交卷">
       <div className="practice-reward-line">
         <strong>{data.nextPoints>0?<>下一份可得 <EarningAmount value={data.nextPoints} date={data.today}/></>:data.rewardRules.dailyPoints?data.rewardRules.firstPoints&&data.rewardRules.laterPoints?"今天的基础奖励已领满":"今天下一份不加小脚步":"小练习基础奖励已关闭"}</strong>
         <button className="text-button" aria-expanded={rulesOpen} onClick={()=>setRulesOpen(!rulesOpen)}>规则<ChevronDown size={15}/></button>
       </div>
       {rulesOpen&&<div className="practice-rules">
         {data.rewardRules.dailyPoints>0&&<p>{practiceRateLabel(data.rewardRules)}。按交卷日计算，课业和托班三科共享，做完即可，不要求全对。</p>}
         {data.rewardRules.boost?.enabled&&<p>每连续完成 {data.rewardRules.boost.days} 天，赠一张 {data.rewardRules.boost.hours} 小时加速卡。</p>}
         <p>题单来自课内错题。拍照交卷时拍全二维码和作答页，系统会自动识别卷号。</p>
       </div>}
       <div className={room.launch+" practice-launch"}>
         <button className="button primary" aria-expanded={choosing} onClick={()=>setChoosing(!choosing)}>
           {choosing?<><ChevronUp size={18}/>收起选科</>:<><Plus size={18}/>选科出题</>}
         </button>
         <ScanUpload key={data.viewer.id} launchLabel="拍照交卷" concealed={choosing} onStart={()=>setChoosing(false)}
           items={history.targets}
           lookup={async id=>{const item=await call("items/"+id,undefined,"GET");if(item.status==="expired")throw Error("这份小练习已过期，请使用新题单。");return item;}}
           submit={async(id,photos)=>{
            const item=data.items.find(p=>p.id===id)??await call("items/"+id,undefined,"GET") as PracticeView;
            const previous=item.photos.map(p=>p.id);
            if(previous.length+photos.length>3)throw Error("加上已交页面超过 3 张，请在「我的题单」中打开对应练习，移除旧页后再交。");
            if(previous.length&&!window.confirm("将保留已交的 "+previous.length+" 张，共交 "+(photos.length+previous.length)+" 张。重新批改可能改变结果，已结算的奖励不会重复发放。替换旧页请在题单内操作。"))throw Error("已取消补交，照片已保留。");
            await call("items/"+id+"/submit",{photos,previous,keep:previous});await load();
           }}/>
       </div>
       {choosing&&<div className="practice-subjects">
         <p>{data.profile?`${data.profile.grade}年级第${data.profile.semester}学期 · 只用课内错题`:"请家长先填写学习档案"}</p>
         {data.subjects.map(s=>{
           const existing=available.find(p=>p.subject===s.subject&&p.date===data.today);
           const retry=parent&&existing?.retryAllowed&&!existing.paper;
           return <article key={s.subject}>
             <h3><SubjectBadge subject={s.subject} /></h3>
             <div>{s.curricular} 道课内错题{s.unknown>0&&<small>{s.unknown} 道待分类</small>}</div>
             <button className="button primary" disabled={busy||!existing&&(!s.curricular||!data.profile)}
               onClick={()=>{
                 if(existing&&!retry){select(existing.id);return;}
                 setBusy(true);setError("");
                 void (retry?call("items/"+existing.id+"/retry",{}):call("generate",{subject:s.subject})).then(async p=>{select(p.id);await load({...query.current,page:1,onlyReady:false});})
                   .catch(e=>setError(message(e))).finally(()=>setBusy(false));
               }}>
               {retry?"重新出题":existing?"今日题单":s.curricular?"开始出题":"暂无错题"}
             </button>
             {s.pendingSources?.length && openSource ? <details className="practice-scope-sources">
               <summary>查看待补归属的原作业</summary>
               {s.pendingSources.map(source=><button key={source.id} type="button" className="text-button" onClick={()=>openSource(source)}>
                 {source.date} · {source.title}
               </button>)}
             </details>:null}
           </article>;
         })}
         {parent&&<p>可在原作业补充分类，在学习档案补充教材版本和进度。</p>}
       </div>}
     </section>
     <div ref={listTitle} className="practice-list-title">
       <h3>我的题单 · {history.total} 份</h3>
       {history.hasExpired&&<label className="practice-expired-toggle">
         <input type="checkbox" checked={history.showExpired&&!history.onlyReady} onChange={event=>{
           void load({...firstPracticePage,showExpired:event.target.checked});
         }}/>
         显示已过期
       </label>}
       {history.ready>0&&<button type="button" title={history.onlyReady?"查看全部题单":"只看待交题单"} aria-pressed={history.onlyReady}
         onClick={()=>void load({...query.current,page:1,onlyReady:!history.onlyReady})}>
         <ListFilter size={16}/>{history.onlyReady?"查看全部":`待交卷 ${history.ready} 份`}
       </button>}
     </div>
     <div className="practice-history" aria-busy={turning}>
       {data.items.map(p=><SheetRow key={p.id} item={p} open={()=>select(p.id)}/>)}
       {!history.total&&<p>{history.hasExpired?"题单都已过期，勾选「显示已过期」可回看。":"还没有题单，点「选科出题」准备第一份练习。"}</p>}
     </div>
     {history.pages>1&&<nav className="practice-pages" aria-label="题单翻页">
       <button type="button" className="text-button" disabled={turning||history.page===1}
         onClick={()=>void load({...query.current,page:history.page-1},true)}><ChevronLeft size={16}/>上一页</button>
       <span role="status">{history.page} / {history.pages}</span>
       <button type="button" className="text-button" disabled={turning||history.page===history.pages}
         onClick={()=>void load({...query.current,page:history.page+1},true)}>下一页<ChevronRight size={16}/></button>
     </nav>}
     {detail&&<PracticeDetail key={detail.id} offer={data.offer} rewardRules={data.rewardRules} item={detail} parent={!!parent} close={()=>select(null)} refresh={async text=>{await load();setNotice(text);window.dispatchEvent(new Event("xiaobu:growth-updated"));}}/>}
   </>}
 </section>;
}

function SheetRow({item:p,open}:{item:PracticeView;open:()=>void}){
 const result=p.status==="graded"?p.result:null;
 const {blank,review,state:gradeState,label}=practiceIssues(result,p.paper?.questions);
 const correct=result?.answers.filter(a=>a.verdict==="correct").length??0;
 const wrong=result?.answers.filter(a=>a.verdict==="wrong").length??0;
 const pending=new Set(review.map(issue=>issue.number)).size;
 const state=result?gradeState:p.status;
 const status=result?label:p.status==="ready"?"待交卷"
   :p.status==="generating"?"出题中":p.status==="failed"&&p.paper?"批改中断":sheetStatus(p);
 const first=review[0]??blank[0];
 const location=first?first.location+(pending?"待核对":"未答"):"";
 const summary=[correct&&`答对 ${correct} 题`,wrong&&`${wrong} 题需订正`,pending&&`${pending} 题待确认`,
   pending&&blank.length?blank[0].location+"未答":location].filter(Boolean).join(" · ");
 const compactSummary=first?[!p.rewarded&&correct&&`对 ${correct}`,!p.rewarded&&wrong&&`错 ${wrong}`,
   location, pending&&blank.length?"有未答":""].filter(Boolean).join(" · "):"";
 return <button type="button" className="practice-history-row" data-status={state} aria-haspopup="dialog" onClick={open}>
   <span className="practice-sheet-meta">
     <SubjectBadge subject={p.subject} /><span>{p.date} · {sheetCode(p.id)}</span>
     <span className={room.sheetState} data-state={state}>{status}</span>
   </span>
   <strong>{p.paper?.title || [p.profileLabel,p.subject+"课内小练习"].filter(Boolean).join(" · ")}</strong>
   {(p.status==="ready"||p.status==="expired")&&p.expiresOn&&<span className="practice-sheet-info"><Clock3 size={14}/>交卷截止 {p.expiresOn}（含当天）</span>}
   {(!!summary||p.rewarded>0)&&<span className="practice-sheet-info">
     {summary&&<span className={compactSummary?"practice-counts-full":undefined}>{summary}</span>}
     {compactSummary&&<span className="practice-counts-short">{compactSummary}</span>}
     {p.rewarded>0&&<RewardAmount value={p.rewarded}/>}
   </span>}
   <ChevronRight size={18} aria-hidden="true"/>
 </button>;
}

function PracticeWritingStatus({queued}:{queued:boolean}) {
  return <div className={queued?"practice-writing queued":"practice-writing"} role="status">
    <span className="practice-writing-art" aria-hidden="true">
      <span className="practice-writing-sheet">
        <span className="practice-writing-line first"/>
        <span className="practice-writing-line second"/>
        <span className="practice-writing-pencil"/>
      </span>
    </span>
    <div><strong>{queued?"练习已排队":"小步正在出题"}</strong>
      <small>{queued?"轮到这份练习就会开始。":"题目核对好后，会自动显示在这里。"}</small>
    </div>
  </div>;
}

function PracticeIssues({item,issues,parent,onReview}:{
 item:PracticeView;issues:ReturnType<typeof practiceIssues>;parent:boolean;onReview:(a:PracticeAnswer)=>void
}){
 const {blank,review}=issues;
 if(!blank.length&&!review.length)return null;
 function jump(number:number){
   const target=document.getElementById("practice-result-"+number);
   target?.focus({preventScroll:true});
   target?.scrollIntoView({block:"center"});
 }
 return <section className="practice-issues" aria-label="作答提示">
   {issues.answers.map(({answer,number})=>{
     const checks=review.filter(issue=>issue.answer===answer);
     if(!checks.length)return null;
     const ids=checks.flatMap(({part})=>{
       if(part?.mark?.photo)return [part.mark.photo];
       if(part?.evidenceIds?.length)return part.evidenceIds;
       return answer.mark?.photo?[answer.mark.photo]:answer.evidenceIds??[];
     });
     const linked=item.photos.filter(photo=>ids.includes(photo.id));
     const photos=linked.length?linked:item.photos;
     return <div key={number} className="practice-check">
       {checks.map(({part,location})=><div key={location} className="practice-check-slot">
         <strong>{location}<span>待核对</span></strong>
         <PracticeComparison reading={part??answer}/>
       </div>)}
       {!parent&&<p>请家长对照原卷核对。</p>}
       <div>{photos.map(photo=>{
         const src="/assistant-api/learning/practice/photos/"+photo.id;
         const title="查看原卷第"+(item.photos.indexOf(photo)+1)+"张";
         return <PhotoPreviewButton key={photo.id} src={src} alt={title} className="practice-check-photo">
           <StudyImage src={src+"?size=thumb"} alt="" loading="lazy"/>{title}
         </PhotoPreviewButton>;
       })}</div>
       <div><button type="button" className="text-button" onClick={()=>jump(number)}>查看第{number}题</button>
         {parent&&<button type="button" className="button primary" onClick={()=>onReview(answer)}>核对第{number}题</button>}</div>
     </div>;
   })}
   {issues.answers.map(({answer,number})=>{
     const slots=blank.filter(issue=>issue.answer===answer);
     if(!slots.length)return null;
     return <div className="practice-blank" key={number}>
       <strong>{slots.map(issue=>issue.location).join("、")}未答</strong>
       <button type="button" className="text-button" onClick={()=>jump(number)}>查看第{number}题</button>
     </div>;
   })}
 </section>;
}

function PracticeDetail({item:p,parent,close,refresh,rewardRules,offer}:{offer:PracticeOffer;rewardRules:PracticeRates;item:PracticeView;parent:boolean;close:()=>void;refresh:(text:string)=>Promise<void>}){const ref=useRef<HTMLDialogElement>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[review,setReview]=useState<PracticeAnswer|null>(null);
 useEffect(()=>{const dialog=ref.current;dialog?.showModal();dialog?.querySelector("h2")?.focus({preventScroll:true});return()=>dialog?.close();},[]);
 async function run(work:()=>Promise<unknown>,text:string){setBusy(true);setError("");try{await work();await refresh(text);}catch(e){setError(message(e));}finally{setBusy(false);}}
 const [preview, setPreview] = useState<"worksheet" | "answers" | null>(null);
 const answerButton = useRef<HTMLButtonElement>(null);
 const printButton = useRef<HTMLButtonElement>(null);
 const [showGrades,setShowGrades]=useState(true);
 const solutions=useSolutions(parent&&p.status==="graded"&&p.result?p.id:undefined,false,JSON.stringify(p.result?.answers.map(a=>[a.questionId,a.verdict,a.expectedAnswer,a.explanation])));
 const preparing=!p.paper&&(p.status==="queued"||p.status==="generating");
 const issues=practiceIssues(p.status==="graded"?p.result:null,p.paper?.questions);
 const hasIssues=issues.state!=="done";
 const working=["queued","generating","grading"].includes(p.status);
 return <PracticeSourceContext.Provider value={p}><dialog ref={ref} className="reading-dialog practice-dialog" aria-labelledby="practice-detail-title" onCancel={e=>{e.preventDefault();if(!busy)close();}}>
   <header>
     <h2 id="practice-detail-title" tabIndex={-1}>
       <SubjectBadge subject={p.subject} /> 课内小练习
       <small>卷号 {sheetCode(p.id)}</small>
     </h2>
     <div className="practice-detail-tools">
       <TutorialButton topic="practice"/>
       <button className="icon-button" disabled={busy} aria-label="关闭小练习" onClick={close}><X/></button>
     </div>
   </header>
   <div className="reading-dialog-body"><p>{p.date} · {p.profileLabel}{!preparing&&" · "+(hasIssues?issues.label:sheetStatus(p))}</p>
 <PracticeIssues item={p} issues={issues} parent={parent} onReview={setReview}/>
 {preparing&&<PracticeWritingStatus queued={p.status==="queued"}/>}
 {p.note&&!hasIssues&&<p className="practice-status-note">{!p.paper?p.note.replace("；请家长稍后重试。","。"):p.note}</p>}{error&&<p className="form-error" role="alert">{error}</p>}
 {p.paper&&(p.status==="expired"?<p className="reading-muted">出卷后 14 天内未交卷，已过期。可以回看题目，如需练习请使用新题单。</p>:p.rewarded>0?<p className="reading-notice"><Check size={18}/>完成奖励已到账 <StepAmount value={p.rewarded} signed/></p>:p.rewardSettled?<p className="reading-muted">本份已计入完成记录，未额外发放小脚步。</p>:issues.state==="blank"?<p className="reading-muted">未答处已标出，无需家长确认。</p>:p.status==="grading"||p.photos.length>0?<p className="reading-muted">按交卷日结算，确认完成后显示本份奖励。</p>:!p.rewardEligible?<p className="reading-muted">今天下一份不加小脚步，仍记录完成。</p>:<p className="practice-daily-reward"><strong>现在完成，可得 <EarningAmount value={p.rewardPoints??rewardRules.firstPoints}/></strong><small>完成并交卷即可，不要求全对。</small></p>)}
 {p.status==="ready"&&p.expiresOn&&<p className="reading-muted">交卷截止 {p.expiresOn}（含当天）· 有效期 14 天</p>}
 {p.sources.length>0&&<details><summary>这次练习来自哪些错题</summary>{p.sources.map(s=><article className="practice-question-preview" key={s.id}><SourceContent source={s}/></article>)}</details>}
 {p.paper && <>
   <h3 className="practice-paper-title">{p.paper.title}</h3>
   {p.status!=="expired"&&<div className="practice-paper-actions">
     <button ref={printButton} className="button primary" disabled={busy} aria-haspopup="dialog" onClick={() => setPreview("worksheet")}>
       <Printer size={18} />打印预览
     </button>
     <PracticePdfDownload key={p.id} itemId={p.id} label="下载题单 PDF">下载 PDF</PracticePdfDownload>
     {parent && <button ref={answerButton} className="button secondary" aria-label="查看参考答案" disabled={busy} aria-haspopup="dialog" onClick={() => setPreview("answers")}><BookOpen size={17} />参考答案</button>}
   </div>}
   <details className="practice-paper-preview">
     <summary>先看看这套题 · 约{p.paper.questions.reduce((minutes, question) => minutes + question.estimatedMinutes, 0)}分钟</summary>
     <ol>
       {p.paper.questions.map(question => <li key={question.id}>
         <QuestionText text={formatPracticeQuestionText(question.question)}/>
       </li>)}
     </ol>
   </details>
 </>}
 {p.paper&&p.status!=="expired"&&<PracticeAnswerUpload item={p} busy={busy} setBusy={setBusy}
   submit={async data=>{
     const result=await call("items/"+p.id+"/submit",data);
     if(result.status==="failed")throw Error("这组照片已保存，但处理尚未完成。请家长重试，或更换清晰的答卷。");
     await refresh("已收到答卷，批改后自动更新。");
   }}/>}
 {!!p.photos.length&&<details><summary>这次对应的答卷 · {p.photos.length}张</summary><div className="practice-photo-grid">{p.photos.map(photo=><PhotoPreviewButton key={photo.id} className="photo-preview-thumbnail" src={"/assistant-api/learning/practice/photos/"+photo.id} alt={photo.name}><StudyImage decoding="async" src={"/assistant-api/learning/practice/photos/"+photo.id+"?size=thumb"} alt={photo.name} loading="lazy" /><span>查看完整答卷</span></PhotoPreviewButton>)}</div></details>}
 <PracticeMarks item={p} solutions={solutions}/>
 {p.status==="graded"&&p.result&&<section className="practice-results">
   <div className="practice-results-title"><h3>逐题结果</h3>
     <label><input type="checkbox" checked={showGrades} onChange={e=>setShowGrades(e.target.checked)}/>显示批改</label>
   </div>
   <SolutionStatus data={solutions}/>
   <p className="reading-muted">复测通过率只统计已确认的对错。</p>
   {issues.answers.map(({answer,number})=><PracticeResult key={answer.questionId}
     sheet={p.status==="graded"?p.id:undefined} visible={showGrades} number={number} answer={answer} solution={solutions.paper?.questions.find(q=>q.id===answer.questionId)} question={p.paper?.questions.find(q=>q.id===answer.questionId)?.question}
     onEdit={parent?setReview:undefined}/>)}
 </section>}
 {parent&&p.status==="failed"&&p.retryAllowed&&<button className="button primary" disabled={busy} onClick={()=>void run(()=>call(`items/${p.id}/retry`,{}),p.paper?"已重新排队批改。":"已重新排队出题。")}><RefreshCw size={18}/>{p.paper?"重试未完成处理":"重新出题"}</button>}
 {p.status==="failed"&&p.retryAllowed&&!parent&&<p className="reading-muted">{p.paper?"请家长核对后重试。":"可以请家长重新出题。"}</p>}
 {p.status==="failed"&&!p.paper&&!p.retryAllowed&&<p className="reading-muted">这份题单已达出题上限，可以先做其他题单。</p>}{parent&&p.photos.length>0&&!working&&!p.rewarded&&p.rewardEligible&&<details><summary>其他操作</summary><button className="text-button" disabled={busy} onClick={()=>{const reason=prompt("请核对完整答卷，说明确认实际完成的依据（这不会把待确认答案改为正确）：");if(reason?.trim())void run(()=>call(`items/${p.id}/complete`,{reason:reason.trim().slice(0,500)}),"已按家长确认记录完成，奖励仍受家长设置的三科合计每日上限限制。");}}>家长确认实际完成</button></details>}
 </div>{preview && p.status!=="expired" && (preview === "worksheet" || parent) && p.paper && <PracticePrintPreview offer={p.status==="ready"?offer:undefined} rewardRules={rewardRules} itemId={p.id} answerItemId={preview === "answers" ? p.id : undefined} paper={p.paper} date={p.date} profileLabel={p.profileLabel} close={() => {
   setPreview(null);
   (preview === "answers" ? answerButton : printButton).current?.focus({ preventScroll: true });
 }}/>}{review&&<PracticeAnswerEditor itemId={p.id} answer={review} close={()=>setReview(null)} saved={async()=>{setReview(null);await refresh("家长更正已保存，复测统计已更新；不会重复发奖励。");}}/>}</dialog></PracticeSourceContext.Provider>;
}
function PracticeAnswerEditor({itemId,answer,close,saved}:{itemId:string;answer:PracticeAnswer;close:()=>void;saved:()=>Promise<void>}){const ref=useRef<HTMLDialogElement>(null),[form,setForm]=useState({verdict:answer.verdict,studentAnswer:answer.studentAnswer,expectedAnswer:answer.expectedAnswer,reason:""}),[busy,setBusy]=useState(false),[error,setError]=useState("");useEffect(()=>{ref.current?.showModal();return()=>ref.current?.close();},[]);return <dialog ref={ref} className="reading-dialog" aria-labelledby="practice-review-title" onCancel={e=>{e.preventDefault();e.stopPropagation();if(!busy)close();}}><header><h2 id="practice-review-title">家长核对这道题</h2><button className="icon-button" disabled={busy} onClick={close} aria-label="关闭更正"><X/></button></header><form className="reading-dialog-body" onSubmit={async e=>{e.preventDefault();setBusy(true);setError("");try{await call(`items/${itemId}/answers/${encodeURIComponent(answer.questionId)}`,form,"PATCH");await saved();}catch(e){setError(message(e));}finally{setBusy(false);}}}>
  {answer.verdict==="uncertain"&&<div className="practice-review-readings">
    {answer.parts?.filter(p=>p.verdict==="uncertain").map(part=><div key={part.sub+":"+part.blank}>
      <strong>{answerPartLabel(answer.parts!,part)}</strong>
      <PracticeComparison reading={part}/>
    </div>)}
    {(!answer.parts?.length||answer.rounds)&&<PracticeComparison reading={answer}/>}
  </div>}
  {!!answer.parts?.length&&<p className="reading-muted">保存后将以整题结论替代原有的逐空判定。</p>}<label>核对结论<select value={form.verdict} onChange={e=>setForm({...form,verdict:e.target.value as PracticeAnswer["verdict"]})}>{Object.entries({correct:"正确",wrong:"错误",blank:"未答题",uncertain:"待确认"}).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><label>实际作答<textarea value={form.studentAnswer} maxLength={2500} onChange={e=>setForm({...form,studentAnswer:e.target.value})}/></label><label>参考答案<textarea value={form.expectedAnswer} maxLength={1500} onChange={e=>setForm({...form,expectedAnswer:e.target.value})}/></label><label>更正依据<textarea value={form.reason} maxLength={500} required onChange={e=>setForm({...form,reason:e.target.value})}/></label>{error&&<p className="form-error" role="alert">{error}</p>}<button className="button primary" disabled={busy}>保存家长核对</button></form></dialog>;}
