"use client";
import {PracticeAchievementPanel} from "./practice-achievements";
import {useRewardInbox} from "./reward-inbox-context";
import rewardStyles from "./reward-inbox.module.css";
import {ReadingAchievementPanel} from "./reading-achievements";

import { useEffect, useState } from "react";
import { BookOpen, CalendarRange, CalendarDays, GraduationCap, ChevronLeft, ChevronRight, Footprints, NotebookPen, Sprout, Flag, Mail, Sparkles } from "lucide-react";
import { recapPeriods, recapRange, type GrowthRecap, type RecapPeriod } from "@/domain/growth-recap";
import { homeworkRequest } from "@/services/homework-gateway";
import { XiaobuMascot } from "./xiaobu-mascot";
import { ReadingCheckinDialog } from "./reading-checkin-dialog";

type RewardScope="all"|"reading"|"practice";
const matchesScope=(kind:string,scope:RewardScope)=>scope==="all"||kind===scope;
const periodIcons = { week: CalendarRange, month: CalendarDays, term: GraduationCap };

function PeriodLabel({period}:{period:RecapPeriod}) {
  const Icon = periodIcons[period];
  return <span className="recap-choice-face">
    <Icon size={15} aria-hidden="true"/>{recapPeriods[period]}小结
  </span>;
}

function RecapStory({ report, period, current,day,onClaim,scope }: { report: GrowthRecap; period: RecapPeriod; current: boolean;day:string;onClaim:()=>void;scope:RewardScope }) {
  const { subjects, reading, steps } = report;
  const judged = subjects.reduce((sum, row) => sum + row.judged, 0);
  const title = reading.finished ? "你读到了最后一页！" : reading.days ? "你把时间留给了书" :
    judged ? "一道一道，走了这么远" : steps ? "你的努力留下了脚印" : "故事从一小步开始";
  const note = reading.finished ? `这段时间，你读完了 ${reading.finished} 本书。哪一本的结尾让你最舍不得？` :
    reading.days ? `有 ${reading.days} 天，你翻开了喜欢的书。还记得最想讲给别人听的那一页吗？` :
    judged ? `这段时间，你留下了 ${judged} 道已批改的作答。哪一道让你有过“原来如此”的瞬间？` :
    steps ? `你攒下了 ${steps} 个小脚步。回想一下，哪一次最让你开心？` :
    current ? "下次读完几页，来记下你最喜欢的一句吧。" : "这段时间还没有留下答题、阅读或小脚步记录。";
  return <>
    <section className="recap-letter">
      <div className="recap-letter-copy">
        <span className="recap-byline"><Mail size={14} aria-hidden="true"/>小步来信 · {recapPeriods[period]}小结</span>
        <h3>{title}</h3><p>{note}</p>
      </div>
      <div className="recap-postage" aria-hidden="true"><Sparkles size={16}/><XiaobuMascot/></div>
    </section>
    <div className="recap-keepsakes">
      {scope!=="practice"&&<section className="recap-bookmark" id="recap-reading-rewards" aria-label="我的阅读时光"><h3><BookOpen size={16}/>我的阅读时光</h3>
        <p><b>{reading.minutes}</b> 分钟</p><small>读过 {reading.books} 本 · 打卡 {reading.days} 天</small>
        {reading.finished > 0 && <small>读完 {reading.finished} 本</small>}<ReadingAchievementPanel embedded period={period} day={day} onClaim={onClaim}/>
      </section>}
      <section className="recap-footprint"><h3><Footprints size={16}/>攒下的小脚步</h3>
        <p><b>{steps}</b> 个</p><small>本{recapPeriods[period]}获得</small>
      </section>
    </div>
    {scope!=="reading"&&<section className="recap-subjects" id="recap-practice-rewards"><h3><NotebookPen size={17}/>我的答题足迹</h3>
      {subjects.length ? <ul>{subjects.map(row => {
        const rate = row.denominator ? Math.round(100 * row.correct / row.denominator) : null;
        return <li key={row.subject}>
          <div className="recap-subject-line"><strong>{row.subject}</strong><small>已判 {row.judged} 题</small>
            <span>{rate === null ? "正确率待统计" : <>正确率 <b>{rate}%</b></>}</span>
          </div>
          {rate !== null && <><div className="recap-rate" aria-hidden="true"><i style={{width: rate + "%"}}/></div>
            <small>{row.denominator} 题中答对 {row.correct} 题</small></>}
          {row.pending > 0 && <small className="recap-pending">另有 {row.pending} 题待确认</small>}
        </li>;
      })}</ul> : <p className="reading-muted">本期还没有可统计的答题记录。</p>}{period==="week"&&<PracticeAchievementPanel day={day} onClaim={onClaim}/>}
    </section>}
  </>;
}

function RecapPage({period,day,today,onDay,refresh,scope}: {
  period:RecapPeriod; day:string; today:string; onDay:(day:string)=>void;refresh?:()=>Promise<void>;scope:RewardScope;
}) {
  const inbox=useRewardInbox();
  const [report,setReport]=useState<GrowthRecap|null>(null);
  useEffect(()=>{if(!report||!inbox.selection||inbox.selection.kind==="book"||inbox.selection.period!==period||inbox.selection.day!==day)return;const timer=setTimeout(()=>document.getElementById(inbox.selection?.kind==="practice"?"recap-practice-rewards":"recap-reading-rewards")?.scrollIntoView({block:"start"}),50);return()=>clearTimeout(timer);},[report,period,day,inbox.selection]);
  const [error,setError]=useState(""),[retry,setRetry]=useState(0);
  const range=recapRange(period,day), current=range.end>=today;
  const through=current?today:range.end;
  const endLabel=through.slice(range.start.slice(0,4)===through.slice(0,4)?5:0).replaceAll("-","/");
  useEffect(()=>{
    const controller=new AbortController();
    homeworkRequest<GrowthRecap>(`/practice/growth-recap?period=${period}&day=${day}`,{signal:controller.signal})
      .then(data=>{if(!controller.signal.aborted)setReport(data);})
      .catch(()=>{if(!controller.signal.aborted)setError("小结暂时没能打开。");});
    return ()=>controller.abort();
  },[period,day,retry]);
  return <>
    <div className="recap-navigation">
      <button className="text-button" aria-label={"上一"+recapPeriods[period]} disabled={range.previous<"2000-01-01"} onClick={()=>onDay(range.previous)}><ChevronLeft size={18}/></button>
      <div><strong>{range.start.replaceAll("-","/")} — {endLabel}</strong>
        <small>{current?"截至今天":<button className="text-button" onClick={()=>onDay(today)}>回到本{recapPeriods[period]}</button>}</small></div>
      <button className="text-button" disabled={current} aria-label={"下一"+recapPeriods[period]} onClick={()=>onDay(range.next)}><ChevronRight size={18}/></button>
    </div>
    {error?<p role="alert">{error} <button className="text-button" onClick={()=>{setError("");setRetry(n=>n+1);}}>重试</button></p>:
      !report?<p role="status">正在整理这段时间的记录…</p>:<>
        <RecapStory scope={scope} report={report} period={period} current={current} day={day} onClaim={()=>{setRetry(n=>n+1);void refresh?.();}}/>
        <details><summary>数字怎么算的？</summary>
          <p>按作业日期、测验日期和小练习记录日期归期。已判作答统计有明确对错的题。正确率只用完整识读范围内的已判题计算。待核对、通过但存疑、未作答和签名均不参与计算。</p>
          <p>读过的书按本期打卡书名对应的书架记录去重，读完按本期有日期的标记计数。小脚步按获得日期累计，兑换不扣减本期成果。</p>
        </details>
      </>}
  </>;
}

export function GrowthRecapCard({today,refresh,scope="all"}:{today:string;refresh?:()=>Promise<void>;scope?:RewardScope}) {
  const [period,setPeriod]=useState<RecapPeriod|null>(null),[day,setDay]=useState(today);
  const inbox=useRewardInbox();
  useEffect(()=>{
    const target=inbox.selection;
    if(scope==="practice"&&target?.kind==="practice"&&target.day&&target.period==="week"){
      setDay(target.day);setPeriod("week");
    }
  },[scope,inbox.selection]);
  const pending=(p:RecapPeriod)=>inbox.data?.items.filter(i=>matchesScope(i.kind,scope)&&i.period===p&&i.status==="claimable")??[];
  const periods:RecapPeriod[]=scope==="practice"?["week"]:["week","month","term"];
  const title=scope==="reading"?"我的阅读时光":scope==="practice"?"我的答题足迹":"我的成长小结";
  const count=periods.reduce((n,p)=>n+pending(p).length,0);
  const choose=(p:RecapPeriod)=>{setDay(pending(p)[0]?.day??today);setPeriod(p);};
  return <section className="card growth-recap" aria-label={title}>
    <h2>{scope==="reading"?<BookOpen size={20}/>:scope==="practice"?<NotebookPen size={20}/>:<Sprout size={20}/ >}{title}{count>0&&<span className={rewardStyles.periodBadge}>待领取 {count}</span>}</h2>
    <div className="recap-entries">{periods.map(p=><button key={p} aria-label={recapPeriods[p]+"小结"} className="recap-choice" onClick={()=>choose(p)}><PeriodLabel period={p}/>{pending(p).length>0&&<span className={rewardStyles.periodBadge}>待领取 {pending(p).length}</span>}</button>)}</div>
    {scope!=="all"&&inbox.error&&<p role="alert">{inbox.error}<button className="text-button" onClick={()=>void inbox.refresh()}>刷新</button></p>}
    {period&&<ReadingCheckinDialog title={title} backText={scope==="reading"?"返回阅读":scope==="practice"?"返回小练习":"返回成长"} onBack={()=>{setPeriod(null);inbox.dismiss();}}>
      <div className="recap-page">
        <div className="recap-periods" role="group" aria-label="小结周期">{periods.map(p=><button key={p} className="recap-choice" aria-pressed={period===p} onClick={()=>choose(p)}><PeriodLabel period={p}/>{pending(p).length>0&&<span className={rewardStyles.periodBadge}>待领取 {pending(p).length}</span>}</button>)}</div>
        <RecapPage key={period+day} scope={scope} period={period} day={day} today={today} onDay={setDay} refresh={refresh}/>
      </div>
    </ReadingCheckinDialog>}
  </section>;
}
