"use client";
import {PracticeAchievementPanel} from "./practice-achievements";
import {ReadingAchievementPanel} from "./reading-achievements";

import {useRewardInbox} from "./reward-inbox-context";
import rewardStyles from "./reward-inbox.module.css";

import { useEffect, useState } from "react";
import { BookOpen, CalendarRange, CalendarDays, GraduationCap, ChevronLeft, ChevronRight, Footprints, NotebookPen, Sprout } from "lucide-react";
import { recapPeriods, recapRange, type GrowthRecap, type RecapPeriod } from "@/domain/growth-recap";
import { homeworkRequest } from "@/services/homework-gateway";
import { XiaobuMascot } from "./xiaobu-mascot";
import { ReadingCheckinDialog } from "./reading-checkin-dialog";

import { addDays } from "@/domain/growth-economy";

type RewardScope="all"|"reading"|"practice";
const matchesScope=(kind:string,scope:RewardScope)=>scope==="all"||kind===scope;
const periodIcons = { week: CalendarRange, month: CalendarDays, term: GraduationCap };

function PeriodLabel({period}:{period:RecapPeriod}) {
  const Icon = periodIcons[period];
  return <span className="recap-choice-face">
    <Icon size={15} aria-hidden="true"/>{recapPeriods[period]}小结
  </span>;
}

function Meter({value,max,color}:{value:number;max:number;color?:string}) {
  return <span className="album-track" aria-hidden="true"><i style={{width:(max ? Math.min(100,value/max*100) : 0)+"%",background:color}}/></span>;
}

function ReadingCurve({rows,start,end}:{rows:GrowthRecap["dailyMinutes"];start:string;end:string}) {
  const days = Math.round((Date.parse(end)-Date.parse(start))/86400000)+1;
  const logs = new Map(rows.map(r=>[r.date,r.minutes]));
  const totals:number[]=[];
  let minutes=0;
  for(let day=0;day<days;day++){
    minutes+=logs.get(addDays(start,day))??0;
    totals.push(minutes);
  }
  if(!minutes)return <p>这段时间还没有阅读打卡。</p>;
  const x=(index:number)=>30+index*246/Math.max(days-1,1);
  const y=(total:number)=>85-total/minutes*72;
  const points=totals.map((v,i)=>x(i)+","+y(v)).join(" ");
  return <svg className="album-curve" viewBox="0 0 290 109" role="img" aria-label={`累计阅读时长，从 ${start} 到 ${end} 共 ${minutes} 分钟`}>
    {[0,Math.round(minutes/2),minutes].filter((v,i,a)=>a.indexOf(v)===i).map(n=><g key={n}>
      <line x1="30" x2="276" y1={y(n)} y2={y(n)} stroke="currentColor" opacity=".16"/><text x="24" y={y(n)+4} textAnchor="end">{n}</text>
    </g>)}
    <polyline fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" points={points}/>
    <circle cx={x(days-1)} cy={y(minutes)} r="3" fill="currentColor"/>
    {[...new Set([0,Math.floor((days-1)/2),days-1])].map(i=><text key={i} x={x(i)} y="105" textAnchor={i===0?"start":i===days-1?"end":"middle"}>{addDays(start,i).slice(5).replace("-","/")}</text>)}
  </svg>;
}

const subjectColors:Record<string,string>={"语文":"var(--album-pink)","数学":"var(--album-gold)","英语":"var(--album-green)"};
const subjectColor=(name:string)=>subjectColors[name]??"var(--album-violet)";
function stepAmount(value:number,sign="") {
  return (value===0?"":sign)+value;
}
function BalanceRows({rows,max,sign}:{rows:[string,number][];max:number;sign?:string}) {
  return <div className="album-bars">{rows.map(([label,value])=><div key={label}><small>{label}</small><Meter value={value} max={max}/><b>{stepAmount(value,sign)} 个</b></div>)}</div>;
}
function difference(value:number,verb:string) {
  return value===0?"一样多":(value>0?"多":"少")+verb+" "+Math.abs(value)+" 个";
}

function StepsLedger({report:r,period,start,end}:{report:GrowthRecap;period:RecapPeriod;start:string;end:string}) {
  const previous=r.previousTerm;
  const max=Math.max(r.steps,r.spent,previous?.earned??0,previous?.spent??0);
  const completed=end===recapRange(period,start).end;
  const returned=(r.refundedBy??[]).reduce((sum,item)=>sum+item.amount,0);
  const otherChange=r.balance-(r.previousBalance+r.steps-r.spent+returned);
  return <section className="album-block album-steps"><h3><Footprints size={17}/>我的小脚步账本</h3>
    {period==="term"&&<small>{previous ? (completed?"本学期和上学期全期对比":"从开学算起，和上学期同期比")+" · 上学期 "+previous.start.slice(5)+" 至 "+previous.end.slice(5) : "上学期暂无可比较的记录"}</small>}
    {([{name:"赚到",value:r.steps,old:previous?.earned,items:r.earnedBy,verb:"赚",sign:"+"},{name:"用掉",value:r.spent,old:previous?.spent,items:r.spentBy,verb:"用",sign:"−"}]).map(group=><div className="album-entry" key={group.name}>
      <div className="album-heading"><strong>{group.name}的小脚步</strong><b>{period==="term"&&group.old!==undefined?"比上学期"+difference(group.value-group.old,group.verb):stepAmount(group.value,group.sign)+" 个"}</b></div>
      {period==="term"&&group.old!==undefined&&<BalanceRows max={max} sign={group.sign} rows={[["本学期",group.value],[completed?"上学期":"上学期同期",group.old]]}/>}
      {group.items.length>0&&<div className="album-sources">{group.items.map(item=><small key={item.label}>{item.label} {stepAmount(item.amount,group.sign)}</small>)}</div>}
    </div>)}
    {!!r.refundedBy?.length&&<div className="album-entry"><div className="album-heading"><strong>退回的小脚步</strong><b>{stepAmount(returned,"+")} 个</b></div>
      <div className="album-sources">{r.refundedBy.map(item=><small key={item.label}>{item.label} {stepAmount(item.amount,"+")}</small>)}</div></div>}
    {period==="week"&&<div className="album-entry"><strong>{r.balance===r.previousBalance?"和上周剩得一样多":"比上周"+difference(r.balance-r.previousBalance,"了")+"小脚步"}</strong>
      <BalanceRows max={Math.max(r.balance,r.previousBalance)} rows={[["上周末余额",r.previousBalance],[end.slice(5).replace("-","/")+" 可用",r.balance]]}/>
      <p className="album-balance-equation">上周留下 {r.previousBalance} ＋ 本周赚到 {r.steps}{otherChange!==0&&` ${otherChange>0?"＋":"−"} 其他余额变动 ${Math.abs(otherChange)}`} − 兑换用掉 {r.spent}{returned>0&&` ＋ 退回 ${returned}`} ＝ 可用 {r.balance} 个</p>
      {otherChange!==0&&<small>奖励算在完成那一周，余额在到账时变化。跨周到账或调账的差额列在「其他余额变动」。</small>}</div>}
  </section>;
}
function RecapStory({report:r,period,day,start,end,onClaim,scope}:{report:GrowthRecap;period:RecapPeriod;day:string;start:string;end:string;onClaim:()=>void;scope:RewardScope}) {
  const {subjects,reading}=r;
  const judged=subjects.reduce((sum,row)=>sum+row.judged,0);
  const events=[
    ["课业",judged?`完成了 ${subjects.filter(row=>row.judged).length} 门功课的 ${judged} 道已判作答。`:null],
    ["阅读",reading.finished?`给 ${reading.finished} 本书盖上了「读完」章。`:reading.days?`有 ${reading.days} 天，你为喜欢的书留出了时间。`:null],
    ["成长",r.activity??(r.steps?`这段时间攒下了 ${r.steps} 个小脚步。`:null)],
    ["心愿",r.wish]
  ].filter((event):event is [string,string]=>Boolean(event[1]));
  let cumulative=0;
  const gradient=subjects.filter(s=>s.judged).map(s=>{
    const from=cumulative;cumulative+=s.judged;
    return subjectColor(s.subject)+" "+100*from/judged+"% "+100*cumulative/judged+"%";
  }).join(",");
  return <div className="album-report">
    {scope==="all"&&<section className="album-block album-overview"><div className="album-overview-title"><div><small>{recapPeriods[period]}小结 · {start.slice(5).replace("-",".")}—{end.slice(5).replace("-",".")}</small>
      <h3>{period==="week"?"这一周":period==="month"?"这个月":"这学期"}，记住这些时刻</h3></div><XiaobuMascot/></div>
      <div className="album-stamps">
        <div><BookOpen/><b>{reading.finished} 本</b><small>实际读完</small></div>
        <div><NotebookPen/><b>{judged} 题</b><small>已判作答</small></div>
        <div><Footprints/><b>{r.steps} 个</b><small>获得小脚步</small></div>
      </div>
      {events.length?<ul>{events.map(([label,note])=><li key={label}><b data-topic={label}>{label}</b><span>{note}</span></li>)}</ul>:<p>这段时间还没有成长记录。</p>}
    </section>}
    {scope!=="practice"&&<section className="album-block album-reading" id="recap-reading-rewards" aria-label="我的阅读时光"><div className="album-heading"><h3><BookOpen size={17}/>我的阅读时光</h3><small>累计阅读时长</small></div>
      <strong className="album-number">{reading.minutes} <small>分钟</small></strong><p>阅读打卡 {reading.days} 天 · 有阅读记录的书 {reading.books} 本</p>
      <ReadingCurve rows={r.dailyMinutes} start={start} end={end}/>
      <ReadingAchievementPanel embedded period={period} day={day} onClaim={onClaim}/>
    </section>}
    {scope!=="reading"&&<section className="album-block album-subjects" id="recap-practice-rewards"><div className="album-heading"><h3><NotebookPen size={17}/>我的答题足迹</h3><small>各科已判题量</small></div>
      {judged>0&&<div className="album-distribution"><div className="album-ring"><i aria-hidden="true" style={{background:"conic-gradient("+gradient+")"}}/><span><b>{judged}</b><small>题已判</small></span></div>
      <div>{subjects.filter(s=>s.judged).map(s=><div className="album-legend" key={s.subject}><i style={{background:subjectColor(s.subject)}}/>{s.subject}<b>{s.judged} 题</b></div>)}</div></div>}
      {subjects.map(row=>{
        const rate=row.denominator?Math.round(100*row.correct/row.denominator):null;
        return <div className="album-entry" key={row.subject}><div className="album-heading"><strong>{row.subject} <small>已判 {row.judged} 题</small></strong><span>{rate===null?"暂无已判题":<>已判题正确率 <b>{rate}%</b></>}</span></div>
          {rate!==null&&<><Meter value={rate} max={100} color={subjectColor(row.subject)}/><small>{row.denominator} 题中答对 {row.correct} 题</small></>}
          {row.partialJudged>0&&<small>部分内容未完整识读，正确率只按已判题计算。</small>}
          {row.pending>0&&<small>另有 {row.pending} 题待确认</small>}</div>;
      })}
      {!subjects.length&&<p>本期还没有可统计的答题记录。</p>}
      {period==="week"&&<PracticeAchievementPanel day={day} onClaim={onClaim}/>}
    </section>}
    {scope==="all"&&<StepsLedger report={r} period={period} start={start} end={end}/>}
  </div>;
}

function RecapPage({period,day,today,onDay,refresh,scope}: {
  period:RecapPeriod; day:string; today:string; onDay:(day:string)=>void;refresh?:()=>Promise<void>;scope:RewardScope;
}) {
  const inbox=useRewardInbox();
  const [report,setReport]=useState<GrowthRecap|null>(null);
  useEffect(()=>{if(!report||!inbox.selection||inbox.selection.kind==="book"||inbox.selection.period!==period||inbox.selection.day!==day)return;
    const timer=setTimeout(()=>document.getElementById(inbox.selection?.kind==="practice"?"recap-practice-rewards":"recap-reading-rewards")?.scrollIntoView({block:"start"}),50);return()=>clearTimeout(timer);
  },[report,period,day,inbox.selection]);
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
        <RecapStory scope={scope} report={report} period={period} day={day} start={range.start} end={through} onClaim={()=>{setRetry(n=>n+1);void refresh?.();}}/>
        <details><summary>数字怎么算的？</summary>
          <p>按作业日期、测验日期和小练习记录日期归期。已判题正确率＝答对题数 ÷ 已明确判对或判错的题数。页面只识读了一部分时，其中已判的题也计入。待核对、通过但存疑、未作答和签名均不参与计算。</p>
          <p>读过的书按本期打卡书名对应的书架记录去重，读完按填写的实际时间统计。只记得月份的书计入月和学期小结，时间不详的书只在书架展示。赚到按奖励归属日期统计。申请兑换时，扣下的小脚步当天就计入「用掉」。如果退回，按到账日期单列。剩余是截止当日的可用余额。</p>
        </details>
      </>}
  </>;
}

function ReadingTimeRewards({today,refresh}:{today:string;refresh?:()=>Promise<void>}) {
  const inbox=useRewardInbox();
  const [selection,setSelection]=useState<{period:RecapPeriod;day:string}|null>(null);
  const pending=(p:RecapPeriod)=>inbox.data?.items.filter(i=>i.kind==="reading"&&i.period===p&&i.status==="claimable")??[];
  const period=selection?.period??"week",day=selection?.day??pending("week")[0]?.day??today;
  const range=recapRange(period,day),current=range.end>=today;
  const ready=pending(period),other=ready.find(i=>i.day&&recapRange(period,i.day).start!==range.start);
  const labels={week:"本周",month:"本月",term:"本学期"};
  const count=(["week","month","term"] as const).reduce((n,p)=>n+pending(p).length,0);
  return <section className="card reading-time-rewards" aria-label="我的阅读时光">
    <h2><BookOpen size={20}/>我的阅读时光{count>0&&<span className={rewardStyles.periodBadge}>待领取 {count}</span>}</h2>
    <div className="recap-entries" role="group" aria-label="阅读奖励周期">{(["week","month","term"] as const).map(p=><button type="button" key={p} className="recap-choice" aria-pressed={period===p} onClick={()=>setSelection({period:p,day:pending(p)[0]?.day??today})}><span className="recap-choice-face">{labels[p]}</span>{pending(p).length>0&&<span className={rewardStyles.periodBadge}>待领取 {pending(p).length}</span>}</button>)}</div>
    <div className="recap-navigation"><button type="button" className="text-button" aria-label={"上一"+recapPeriods[period]} disabled={range.previous<"2000-01-01"} onClick={()=>setSelection({period,day:range.previous})}><ChevronLeft size={18}/></button><div><strong>{range.start.replaceAll("-","/")} — {(current?today:range.end).slice(5).replace("-","/")}</strong></div><button type="button" className="text-button" disabled={current} aria-label={"下一"+recapPeriods[period]} onClick={()=>setSelection({period,day:range.next})}><ChevronRight size={18}/></button></div>
    {!current&&<button type="button" className="text-button" onClick={()=>setSelection({period,day:today})}>回到{labels[period]}</button>}
    <ReadingAchievementPanel embedded period={period} day={day} onClaim={()=>void refresh?.()}/>
    {other&&<button type="button" className="text-button" onClick={()=>setSelection({period,day:other.day!})}>另有往期奖励待领取 · 查看</button>}
    {inbox.error&&<p role="alert">{inbox.error}<button className="text-button" onClick={()=>void inbox.refresh()}>刷新</button></p>}
  </section>;
}

function RecapEntryCard({today,refresh,scope="all"}:{today:string;refresh?:()=>Promise<void>;scope?:RewardScope}) {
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
  const choose=(p:RecapPeriod)=>{setDay(pending(p)[0]?.day??today);setPeriod(p);};
  return <section className="card growth-recap" aria-label={title}>
    <h2>{scope==="reading"?<BookOpen size={20}/>:scope==="practice"?<NotebookPen size={20}/>:<Sprout size={20}/ >}{title}</h2>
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

export function GrowthRecapCard({today,refresh,scope="all"}:{today:string;refresh?:()=>Promise<void>;scope?:RewardScope}){
 return scope==="reading"?<ReadingTimeRewards today={today} refresh={refresh}/>:<RecapEntryCard today={today} refresh={refresh} scope={scope}/>;
}
