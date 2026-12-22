"use client";
import { SubjectBadge } from "@/components/subject-badge";
import {QuestionText, QuestionAnswers, QuestionNote} from "@/components/question-layout";
import { useEffect, useRef, useState } from "react";
import { BookOpen, KeyRound, LogOut, Printer, RefreshCw, Sprout, Plus, Footprints, ChevronDown, FlaskConical, Check, X, Minus, CircleHelp } from "lucide-react";
import { roomRoot, sheetCode, practiceOfferText, practiceRateLabel, practiceRewardNote, type TeacherRoom, type RoomSheet } from "@/domain/practice-room";
import type { PracticeAnswer, PracticeSubject, PracticeView } from "@/domain/practice";
import { TutorialButton } from "@/components/study-tutorial";
import { PracticePdfDownload, PracticePrintPreview } from "@/components/practice-print-preview";
import { ScanUpload, UploadReceipt } from "@/components/practice-scan-upload";
import { RoomPaperCache, originalKey } from "@/services/room-paper-cache";
import { RoomOriginal } from "@/components/room-original";
import css from "@/components/room.module.css";

const labels={expired:"已过期",ready:"可打印",preparing:"正在出题与校验",failed:"生成失败 · 未扣额度",submitted:"批改中",done:"已批改",review:"已批改",gradingFailed:"批改未完成"};
type Preview={sheet:RoomSheet;paper:NonNullable<PracticeView["paper"]>;answers:boolean};
const verdicts={
  correct:{Icon:Check,text:"正确"},
  wrong:{Icon:X,text:"错误"},
  blank:{Icon:Minus,text:"未答题"},
  uncertain:{Icon:CircleHelp,text:"待确认"}
};
function VerdictBadge({verdict}:{verdict:PracticeAnswer["verdict"]}){
  const {Icon,text}=verdicts[verdict];
  return <span className={css.verdict} data-verdict={verdict}>
    <Icon size={18} strokeWidth={verdict==="uncertain"?2.4:3.5} aria-hidden="true"/>{text}
  </span>;
}
async function api(path:string,body?:unknown){
  const res=await fetch(roomRoot+path,{cache:"no-store",credentials:"same-origin",
    headers:{"Content-Type":"application/json","X-Practice-Room":location.hash.slice(1).split(".")[0]},
    ...(body===undefined?{}:{method:"POST",body:JSON.stringify(body)})});
  const result=await res.json();
  if(!res.ok)throw Object.assign(new Error(result.error||"请刷新后重试。"),{status:res.status});
  return result;
}
export default function RoomPage(){
  const [invite,setInvite]=useState(""),[room,setRoom]=useState<TeacherRoom>();
  const [quick,setQuick]=useState<{id:string;proof:string}>();
  const [notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
  const [preview,setPreview]=useState<Preview>();
  const [choice,setChoice]=useState<{subject:PracticeSubject;revision:number;request:string}>();
  const [page,setPage]=useState(0);
  const [newOpen,setNewOpen]=useState(false);
  const [expanded,setExpanded]=useState<string>();
  const list=useRef<HTMLElement>(null);
  const [trialOpen,setTrialOpen]=useState(false);
  const [lastUpload,setLastUpload]=useState<{id:string;count:number;scanner:boolean}>();
  const trialResult=useRef<HTMLElement>(null);
  const [originals]=useState(()=>new RoomPaperCache());
  const seq=useRef(0),lock=useRef(false);
  function clear(){
    originals.clear();
    setLastUpload(undefined);setNewOpen(false);setExpanded(undefined);
    seq.current++;setRoom(undefined);setPreview(undefined);setChoice(undefined);setPage(0);setTrialOpen(false);
  }
  async function refresh(silent=false){
    const n=++seq.current;
    try{
      const state:TeacherRoom=await api("state");
      if(n!==seq.current)return;
      const rid=location.hash.slice(1).split(".")[0];
      if(rid&&state.id!==rid){clear();return;}
      originals.sync(state);
      setRoom(state);
      setPage(p=>Math.min(p,Math.max(0,Math.ceil(state.sheets.length/8)-1)));
      setChoice(c=>c&&c.revision===state.revision?c:undefined);
      setPreview(p=>p&&(!p.answers||state.answers)&&(state.trial?.id===p.sheet.id||state.sheets.some(s=>s.id===p.sheet.id))?p:undefined);
    }catch(e){
      if(n!==seq.current)return;
      originals.clear();
      if([401,403].includes((e as {status:number}).status??0))clear();
      if(!silent)setNotice((e as Error).message);
    }
  }
  useEffect(()=>{
    const init=()=>{
      clear();setNotice("");
      const [id,code,proof]=location.hash.slice(1).split(".");
      setInvite(code??"");
      setQuick(proof&&/^[a-f0-9]{64}$/.test(proof)?{id,proof}:undefined);
      void refresh(true);
    };
    init();window.addEventListener("hashchange",init);
    return ()=>{seq.current++;window.removeEventListener("hashchange",init);};
  },[]);
  const waiting=room?.trial?.state==="submitted"||room?.sheets.some(s=>s.state==="preparing"||s.state==="submitted");
  useEffect(()=>{
    if(!room)return;
    const update=()=>{if(!document.hidden&&!lock.current)void refresh(true);};
    const timer=setInterval(update,waiting?4500:15000);
    window.addEventListener("focus",update);
    return ()=>{clearInterval(timer);window.removeEventListener("focus",update);};
  },[!!room,waiting]);
  async function act(fn:()=>Promise<void>){
    if(lock.current)return;
    lock.current=true;setBusy(true);setNotice("");seq.current++;
    try{await fn();}catch(e){
      setNotice((e as Error).message||"暂时无法连接，请刷新后重试。");
      if(room)await refresh(true);
    }finally{setBusy(false);lock.current=false;}
  }
  const heading=<div className={css.brand}><Sprout size={23}/>小步学习</div>;
  function manualLogin(){
    setQuick(undefined);
    history.replaceState(history.state,"",location.pathname+location.search+"#"+location.hash.slice(1).split(".").slice(0,2).join("."));
  }
  if(!room)return <main className={css.login}><div className={css.line}>{heading}<TutorialButton topic="room"/></div>
    <form key={invite} className={css.block} onSubmit={e=>{
      e.preventDefault();const password=new FormData(e.currentTarget).get("password");
      const original=location.hash;
      void act(async()=>{
        try{await api("login",quick?{invite,...quick}:{invite,password});}
        catch(e){
          if(quick&&original===location.hash&&(e as {status?:number}).status===401)manualLogin();
          throw e;
        }
        if(original!==location.hash)return;
        if(quick)manualLogin();
        await refresh();
      });
    }}>
      <h1>托班小练习</h1>
      {invite?<>{quick?<p>家长已分享免输链接，直接进入即可。请勿转发。</p>:<label>托班密码<input name="password" autoComplete="current-password" type="password" inputMode="numeric" required pattern="[0-9]{6}" maxLength={6} placeholder="输入家长提供的 6 位数字"/></label>}
        <button className="button primary" disabled={busy}><KeyRound size={18}/>进入托班小练习</button>
        {quick?<button type="button" className="text-button" disabled={busy} onClick={manualLogin}>改用密码登录</button>:<button type="button" className="button secondary" disabled={busy} onClick={()=>void act(async()=>{
          await api("password",{invite});setNotice("申请已送到家长设置，请等家长把密码发给你。");
        })}>向家长申请密码</button>}</>:<p>请使用家长发来的专属链接打开托班小练习。</p>}
      {notice&&<p role="status">{notice}</p>}
    </form></main>;
  const visible=room.sheets.slice(page*8,page*8+8);
  const openId=expanded??visible[0]?.id;
  function showList(id?:string){
    setNewOpen(false);setChoice(undefined);setPage(0);setExpanded(id);
    requestAnimationFrame(()=>list.current?.scrollIntoView({block:"start"}));
  }
  const ready=room.sheets.filter(s=>s.state==="ready");
  const trial=room.trial;
  const scannable=trial&&trial.state!=="submitted"?[...ready,trial]:ready;
  const canScan=room.upload&&(scannable.length>0||lastUpload?.scanner);
  const show=(sheet:RoomSheet,answers:boolean)=>void act(async()=>{
    const paper=await api("items/"+sheet.id+"/document");
    setPreview({sheet,paper,answers});
  });
  const upload=async(id:string,photos:unknown[],scanner=false)=>{
    const original=location.hash;
    await api("items/"+id+"/submit",{photos});
    if(original!==location.hash)return;
    setLastUpload({id,count:photos.length,scanner});
    setNotice("");
    setRoom(prev=>prev&&prev.id===room.id?{
      ...prev,
      trial:prev.trial?.id===id?{...prev.trial,state:"submitted",results:undefined,photoVersion:undefined,needsOriginal:undefined}:prev.trial,
      sheets:prev.sheets.map(s=>s.id===id?{...s,state:"submitted"}:s)
    }:prev);
    void refresh();
  };
  function original(s:RoomSheet){
    const key=originalKey(room!,s);
    return room!.upload&&<RoomOriginal canSeeAnswers={room!.answers} key={key} sheet={s} request={api} refresh={refresh}
      loadOriginal={()=>originals.read(key,()=>api("items/"+s.id+"/original?v="+s.photoVersion+"&view=pages"))}/>;
  }
  function tools(s:RoomSheet,test=false){
    if(s.state==="expired")return <p>出卷后 14 天内未交卷，已过期。请使用新题单。</p>;
    const canUpload=room!.upload&&(s.state==="ready"||test&&s.state!=="submitted");
    const inline=lastUpload?.id===s.id&&!lastUpload.scanner;
    return <>
      {s.state==="ready"&&s.expiresOn&&<small>交卷截止 {s.expiresOn}（含当天）</small>}
      <div className={css.tools}>
        <button className="button primary" disabled={busy} onClick={()=>show(s,false)}><Printer size={17}/>预览打印</button>
        <PracticePdfDownload itemId={s.id} room>下载题单 PDF</PracticePdfDownload>
        {room!.answers&&<button className="button secondary" disabled={busy} onClick={()=>show(s,true)}><BookOpen size={17}/>参考答案</button>}
        {canUpload&&<ScanUpload key={s.id} items={scannable} selected={s} trialId={trial?.id} submit={upload}
          launchLabel={test?"上传测试答卷":"上传答卷"}/>}
      </div>
      {!(lastUpload?.scanner&&lastUpload.id===s.id)&&
        (s.state==="submitted"||s.state==="gradingFailed"||s.state==="review"||test&&s.state==="failed"||inline&&s.state==="done")&&
        <UploadReceipt sheet={s} trial={test} count={inline?lastUpload.count:undefined}/>}
    </>;
  }
  return <main className={css.wrap}>
    <header className={css.topbar}>
      <div><h1><Sprout size={24}/>托班小练习</h1><small>{room.name} · 有效至 {room.ends}</small></div>
      <div className={css.actions}>
        <TutorialButton topic="room"/>
        <button className="text-button" aria-label="刷新" disabled={busy} onClick={()=>{originals.clear();void refresh();}}><RefreshCw size={18}/></button>
        <button className="text-button" aria-label="退出" onClick={()=>void act(async()=>{await api("logout",{});clear();})}><LogOut size={16}/><span>退出</span></button>
      </div>
    </header>
    <section className={css.desk} aria-label="出题与交卷">
      <div className={css.line}><span>还可出题 <b>{room.available}</b> / {room.total} 份</span>
        <button className="text-button" disabled={busy||!!room.pending} onClick={()=>void act(async()=>{
          await api("quota",{});await refresh();setNotice("已向家长申请追加额度。");
        })}>{room.pending?"等待家长审批":"申请追加额度"}</button>
      </div>
      <div className={css.launch}>
        <button className="button primary" aria-expanded={newOpen} onClick={()=>{setNewOpen(!newOpen);setChoice(undefined);}}>
          <Plus size={18}/>{newOpen?"收起出题":"申请题单"}
        </button>
        {canScan&&<ScanUpload items={scannable} trialId={trial?.id} sheets={trial?[...room.sheets,trial]:room.sheets}
          launchLabel="拍照交卷" concealed={newOpen} onStart={()=>{setNewOpen(false);setChoice(undefined);}}
          submit={(id,photos)=>upload(id,photos,true)}
          onResult={()=>{setTrialOpen(true);requestAnimationFrame(()=>trialResult.current?.scrollIntoView({block:"center"}));}}/>}
      </div>
      {newOpen&&<div className={css.create}>
      <p>{!!room.reserved&&"正在准备 "+room.reserved+" 份。"}{room.available<1?"额度已用完，可向家长申请追加。":"选一科，出题成功扣 1 份。"}重复打印不扣额度。</p>
      <div className={css.subjects}>
        {room.subjects.length>1&&<button className="button secondary" disabled={busy||room.available<1} onClick={()=>void act(async()=>{
          const {subject}=await api("recommend");
          setChoice({subject,revision:room.revision,request:crypto.randomUUID()});
        })}>智能推荐</button>}
        {room.subjects.map(subject=><button key={subject} className="button primary" disabled={busy||room.available<1||room.sheets.some(s=>s.subject===subject&&s.state==="preparing")}
          onClick={()=>{setNotice("");setChoice({subject,revision:room.revision,request:crypto.randomUUID()});}}><Plus size={16}/>{subject}练习</button>)}
      </div>
      {choice&&<div className={css.block}>
        <strong>申请一份新的{choice.subject}练习？</strong>
        <p>{ready.some(s=>s.subject===choice.subject)&&"还有 "+ready.filter(s=>s.subject===choice.subject).length+" 份同科练习未交卷，可以直接打印。"}本次预计用时 15 分钟。</p>
        <div className={css.actions}>
          <button className="button secondary" onClick={()=>{showList();}}>查看已有题单</button>
          <button className="button primary" disabled={busy} onClick={()=>void act(async()=>{
            const result=await api("generate",{...choice,confirmed:true});await refresh();showList(result.id);
          })}>确认申请 · 用 1 份</button>
        </div>
      </div>}
      </div>}
    </section>
    {notice&&<p className={css.notice} role="status">{notice}</p>}
    <section ref={list} className={css.sheets} aria-label="已有题单">
      <div className={css.line}><h2>我的题单 · {room.sheets.length} 份</h2>
        {!!ready.length&&<small>待交卷 {ready.length} 份</small>}
      </div>
      <div className={css.reward}><Footprints size={19}/><span>{room.rewardRules?<><strong>{practiceRateLabel(room.rewardRules)}</strong><small>托班与课业「15分钟小练习」三科共享上限</small></>:practiceRewardNote()}</span></div>
      {!room.sheets.length&&<p>还没有题单，点「申请题单」选择科目。</p>}
      {visible.map(s=><article key={s.id} className={css.sheet}>
        <button className={css.sheetToggle} aria-expanded={openId===s.id} onClick={()=>setExpanded(openId===s.id?"":s.id)}>
          <span className={css.line}><small><SubjectBadge subject={s.subject} /> {s.date} · <span aria-label="卷号">{sheetCode(s.id)}</span>{s.shared&&" · 家长分享"}</small>
            <span className={css.sheetState} data-state={s.hasUncertain?"review":s.firstBlank?"blank":s.state==="review"?"done":s.state}>{s.hasUncertain?"待核对":s.firstBlank?"有未答":labels[s.state]}</span></span>
          <span className={css.sheetTitle}><strong>{s.title||"15分钟练习"}</strong><ChevronDown size={18}/></span>
          {s.firstReview&&<small>{s.firstReview}待核对</small>}
          {s.firstBlank&&<small>{s.firstBlank}未答</small>}
          {s.state==="ready"&&room.offer&&<span className={css.offer}><Footprints size={16} aria-hidden="true"/>{practiceOfferText(room.offer)}</span>}
        </button>
        {openId===s.id&&(s.title?<div className={css.sheetBody}>{tools(s)}{original(s)}</div>:
          <p className={css.sheetBody}>{s.state==="failed"?"可重新申请题单。":"准备好后会自动显示打印按钮。"}</p>)}
      </article>)}
    {(page>0||room.sheets.length>8)&&<div className={css.actions}>
      <button className="button secondary" disabled={!page} onClick={()=>{setPage(page-1);setExpanded(undefined);list.current?.scrollIntoView();}}>上一页</button>
      第 {page+1} 页<button className="button secondary" disabled={(page+1)*8>=room.sheets.length} onClick={()=>{setPage(page+1);setExpanded(undefined);list.current?.scrollIntoView();}}>下一页</button></div>}
    </section>
    <div className={css.testBar}>
        <button className="text-button" disabled={busy} aria-expanded={!!trial&&trialOpen} onClick={()=>{
          if(trial){setTrialOpen(!trialOpen);return;}
          void act(async()=>{await api("trial",{});await refresh();setTrialOpen(true);});
        }}><FlaskConical size={17}/>测试练习 · 仅供演示{trial?.state==="submitted"?" · 批改中":trialOpen&&trial?" · 收起":trial?.results?" · 查看结果":trial?.state==="failed"?" · 批改未完成":""}</button>
      {!trialOpen&&<small>不占额度 · 不发小脚步</small>}
    </div>
    {trialOpen&&trial&&<section key={trial.id} className={css.block+" "+css.demo} aria-label="测试练习">
      <div className={css.line}><strong>测试练习 · 仅供演示</strong>
        {lastUpload?.scanner&&lastUpload.id===trial.id&&trial.state!=="done"&&
          <b className={css.gradeState}>{trial.state==="failed"?"批改未完成":labels[trial.state]}</b>}
        <small>卷号 {sheetCode(trial.id)}</small></div>
      <p>{room.upload?"可拍照交卷，提交后会实际批改。":""}不占出题额度，不发小脚步，不计入连练、成就或错题本。仅保留最近一次测试的照片和结果。</p>
      {tools(trial,true)}
      {!room.upload&&<p>此授权未开放上传，请家长在「修改授权」中允许上传答卷。</p>}
      {!trial.results&&original(trial)}
      {trial.results&&<><strong ref={trialResult}>测试结果 · 答对 {trial.results.filter(a=>a.verdict==="correct").length} / {trial.results.length} 题</strong>
        {original(trial)}
        {trial.results.map((a,i)=><div key={i} className={css.trialAnswer}>
          <div className={css.questionLine}>
            <b>第{i+1}题</b>
            <VerdictBadge verdict={a.verdict}/>
          </div>
          <QuestionText text={a.question} answer={a}/>
          <QuestionAnswers wrong={a.verdict==="wrong"} student={{label:"识别到的作答",value:a.studentAnswer||"未读到"}}
            reference={a.answer?{label:"参考答案",value:a.answer}:undefined}/>
          {a.answer&&a.explanation&&<QuestionNote text={a.explanation}/>}
        </div>)}</>}
    </section>}
    {preview&&<PracticePrintPreview room itemId={preview.sheet.id} answerItemId={preview.answers?preview.sheet.id:undefined}
      paper={preview.paper} offer={room.sheets.some(s=>s.id===preview.sheet.id&&s.state==="ready")?room.offer:undefined} rewardRules={room.rewardRules} trial={trial?.id===preview.sheet.id} profileLabel={trial?.id===preview.sheet.id?"测试练习 · 仅供演示":"托班小练习"} date={preview.sheet.date} close={()=>setPreview(undefined)}/>}
  </main>;
}
