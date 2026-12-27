"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {Clock3,Pause,Play,X} from "lucide-react";
import type {Redemption} from "@/domain/reading";
import {completedAt,repeatPurchase,rewardTimerLabel,rewardTimerRemaining,type RewardTimerAction,type RewardTimerView} from "@/domain/reward-timer";
import {redemptionTime} from "./reward-terms";
import {accountRequest} from "./account-login";
import {RewardTimerSoundSettings,rewardTimerChanged} from "./reward-timer-alert";
import styles from "./reward-use-timer.module.css";

export function useRewardTimers(initial:Redemption[],viewerId:string){
 const [items,setItems]=useState(()=>initial.filter(r=>r.durationMinutes||r.timer));
 const [now,setNow]=useState(Date.now),[syncError,setSyncError]=useState("");
 const clock=useRef({server:Date.now(),client:Date.now()}),sequence=useRef(0),alive=useRef(true);
 const accept=useCallback((rows:Redemption[])=>{setItems(rows);const observed=Math.max(...rows.map(r=>Date.parse(r.timer?.observedAt||"")).filter(Number.isFinite));if(Number.isFinite(observed)){clock.current={server:observed,client:Date.now()};setNow(observed);}setSyncError("");},[]);
 useEffect(()=>{sequence.current++;accept(initial.filter(r=>r.durationMinutes||r.timer));},[initial,viewerId,accept]);
 const reload=useCallback(async()=>{const serial=++sequence.current;try{const result=await accountRequest("reading/reward-timers",undefined,"GET");if(alive.current&&serial===sequence.current)accept(result.items);}catch(e){if(alive.current&&serial===sequence.current)setSyncError("暂时无法同步计时，请联网刷新后再操作。");throw e;}},[accept]);
 useEffect(()=>{alive.current=true;const tick=setInterval(()=>setNow(clock.current.server+Math.max(0,Date.now()-clock.current.client)),1000);const update=()=>{if(document.visibilityState!=="hidden")void reload().catch(()=>{});};const poll=setInterval(update,15000);update();document.addEventListener("visibilitychange",update);window.addEventListener("online",update);return()=>{alive.current=false;sequence.current++;clearInterval(tick);clearInterval(poll);document.removeEventListener("visibilitychange",update);window.removeEventListener("online",update);};},[reload,viewerId]);
 const apply=useCallback((id:string,timer:RewardTimerView|null)=>{sequence.current++;setItems(rows=>rows.map(r=>r.id===id?{...r,timer,...(timer?.finishedByParent?{updatedAt:timer.observedAt}:{}),status:timer&&["running","paused","finished"].includes(timer.state)?"fulfilled":r.status}:r));if(timer){clock.current={server:Date.parse(timer.observedAt),client:Date.now()};setNow(clock.current.server);}setSyncError("");},[]);
 return{items,now,reload,apply,syncError};
}
export type TimerFeed=ReturnType<typeof useRewardTimers>;
export const availableUse=(r:Redemption)=>!!r.timer&&["ready","running","paused"].includes(r.timer.state);
export function RewardTimerBadge({record,now}:{record:Redemption;now:number}){return record.timer?<span className={styles.badge}><Clock3 size={15} aria-hidden="true"/><span>{rewardTimerLabel(record.timer,now)}</span></span>:null;}
export function RewardTimerControls({record:r,feed,refresh}:{record:Redemption;feed:TimerFeed;refresh:(message:string)=>Promise<void>}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[confirmStart,setConfirmStart]=useState(false),lock=useRef(false),request=useRef<RewardTimerAction|null>(null);
 const t=r.timer;if(!t)return null;
 const finished=t.state==="finished"||rewardTimerRemaining(t,feed.now)<=0;
 const end=completedAt(r,feed.now);
 async function change(action:RewardTimerAction["action"]){
  if(lock.current||!t)return;lock.current=true;setBusy(true);setError("");
  if(!request.current||request.current.action!==action||request.current.version!==t.version)request.current={requestId:crypto.randomUUID(),action,version:t.version};
  try{const result=await accountRequest("reading/redemptions/"+r.id+"/timer",request.current);feed.apply(r.id,result.timer);rewardTimerChanged();request.current=null;setConfirmStart(false);try{await refresh(action==="finish"?"已按约定记满 "+t.durationMinutes+" 分钟。":action==="pause"?"已暂停，剩余时间已保存。":action==="resume"?"已继续计时。":"已开始使用，正在计时。");}catch{setError("计时操作已保存，但页面未能刷新，请稍后刷新查看。");}}
  catch(e){setError(e instanceof Error?e.message:"操作未确认，请重试；不会重复扣除时长。");void feed.reload().catch(()=>{});}
  finally{lock.current=false;setBusy(false);}
 }
 return <section className={styles.panel} aria-label={`${r.rewardTitle}使用计时`}>
  <strong className={styles.countdown} role="timer" aria-live="off">{rewardTimerLabel(t,feed.now)}</strong>
  {finished?<p className="reading-muted">{end&&redemptionTime(end)} {t.finishedByParent?"家长补记":"计时结束"} · 已用满 {t.durationMinutes} 分钟。{r.cost===0?"本次免费。":`申请时已扣 ${r.cost} 个小脚步，无需再扣。`}</p>:<p className="reading-muted">本次时长 {t.durationMinutes} 分钟。{t.state==="waiting"?"批准前不计时。":t.state==="ready"?"开始使用后才计时；可暂停，继续时接着计时。":t.state==="paused"?"剩余时间已保存；点继续计时后接着使用。":"关页面不会暂停；需要休息时请点暂停。"}</p>}
  {!finished&&t.state!=="waiting"&&<RewardTimerSoundSettings/>}
  {r.useUntil&&t.state==="ready"&&<p className="reading-muted">请在 {r.useUntil}（含当天）前开始使用。</p>}
  {feed.syncError&&<p className="form-error" role="status">{feed.syncError}<button className="text-button" disabled={busy} onClick={()=>void feed.reload().catch(()=>{})}>刷新计时</button></p>}
  {error&&<p className="form-error" role="alert">{error}</p>}
  {t.canControl&&!finished&&(t.state!=="waiting"||t.canFinish)&&<div className={styles.actions} data-pair={t.canFinish&&!confirmStart&&t.state!=="waiting"}>
   {t.state==="ready"&&(confirmStart?<><p>现在开始这 {t.durationMinutes} 分钟？开始后本次兑换即已使用，不再取消返还；暂停可保留剩余时间。</p><button type="button" className="button primary" disabled={busy||!!feed.syncError} onClick={()=>void change("start")}>确认开始计时</button><button type="button" className="text-button" disabled={busy} onClick={()=>setConfirmStart(false)}>暂不开始</button></>:<button type="button" className="button primary" disabled={busy||!!feed.syncError} onClick={()=>setConfirmStart(true)}><Play size={17}/>开始使用</button>)}
   {t.state==="running"&&<button type="button" className="button primary" disabled={busy||!!feed.syncError} onClick={()=>void change("pause")}><Pause size={17}/>{busy?"正在保存…":"暂停计时"}</button>}
   {t.state==="paused"&&<button type="button" className="button primary" disabled={busy||!!feed.syncError} onClick={()=>void change("resume")}><Play size={17}/>{busy?"正在保存…":"继续计时"}</button>}
   {t.canFinish&&!confirmStart&&<button type="button" className="button primary plum-action"
     disabled={busy||!!feed.syncError} onClick={()=>void change("finish")}>立即完成</button>}
   {t.canFinish&&!confirmStart&&<p className="reading-muted">{t.state==="waiting"?"同时批准，":""}按 {t.durationMinutes} 分钟记满，完成后不可退还。</p>}
  </div>}
  {!t.canControl&&!finished&&<p className="reading-muted">请由申请人或家长操作本次计时。</p>}
 </section>;
}
export function RewardUseDialog({title,records,feed,refresh,close,exchange}:{title:string;records:Redemption[];feed:TimerFeed;refresh:(message:string)=>Promise<void>;close:()=>void;exchange?:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);useEffect(()=>{ref.current?.showModal();return()=>ref.current?.close();},[]);
 const current:Redemption[]=[],older:Redemption[]=[];
 for(const r of records){
  if(r.rewardId&&!repeatPurchase([r],r.rewardId,feed.now))older.push(r);
  else current.push(r);
 }
 const renderRecord=(r:Redemption)=><div key={r.id}><p className="reading-muted">申请于 {redemptionTime(r.createdAt)} · {r.cost===0?"本次免费":`${r.cost}个小脚步`}</p><RewardTimerControls record={r} feed={feed} refresh={refresh}/></div>;
 return <dialog ref={ref} className="reading-dialog" aria-label={`${title}使用详情`} onCancel={e=>{e.preventDefault();close();}}><header><h2><Clock3 size={20}/>{title}</h2><button className="icon-button" aria-label="关闭使用详情" onClick={close}><X/></button></header><div className="reading-dialog-body">
  {current.map(renderRecord)}
  {!!older.length&&<details><summary>以前的使用记录 · {older.length} 笔</summary>{older.map(renderRecord)}</details>}
  {!records.length&&<p>本次使用状态已更新，请查看兑换记录。</p>}
  {exchange&&<button className="text-button" onClick={exchange}>查看约定或再兑换一次</button>}
 </div></dialog>;
}
