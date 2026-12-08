"use client";
import {useEffect,useState} from "react";
import {ArrowRight,Check,Gift,Pencil,Rocket} from "lucide-react";
import {homeworkRequest} from "@/services/homework-gateway";
import type {PracticeRewardRules} from "@/domain/reward-settings";
import type {PracticeAchievementState} from "@/domain/practice-achievements";
import {useRewardInbox} from "./reward-inbox-context";
import {EarningAmount} from "./earning-amount";
import styles from "./home-practice-rewards.module.css";

type PracticeState={today:string;rewardRules:PracticeRewardRules;subjects:{rewardEligible:boolean}[]};
/** A read-only incentive at the practice entrance; claims keep their existing destination. */
export function HomePracticeRewards({onOpen}:{onOpen:()=>void}){
 const inbox=useRewardInbox();
 const [state,setState]=useState<PracticeState|null>(null),[week,setWeek]=useState<PracticeAchievementState|null>(null),[failed,setFailed]=useState(false);
 useEffect(()=>{
  let live=true,sequence=0;
  async function load(clear=false){
   const request=++sequence;
   if(clear){setState(null);setWeek(null);}
   try{
    const next=await homeworkRequest<PracticeState>("/practice/state");
    if(!live||request!==sequence)return;
    setState(next);setFailed(false);
    try{const result=await homeworkRequest<PracticeAchievementState>(`/practice/achievements?day=${next.today}`);if(live&&request===sequence)setWeek(result.unit==="tasks"?result:null);}
    catch{if(live&&request===sequence)setWeek(null);}
   }catch{if(live&&request===sequence){setState(null);setWeek(null);setFailed(true);}}
  }
  const update=()=>{if(!document.hidden)void load();},reset=()=>void load(true);
  void load();const timer=setInterval(update,60000);
  for(const event of ["focus","xiaobu:growth-updated","xiaobu:reward-settings-updated"])window.addEventListener(event,update);
  window.addEventListener("xiaobu:session-changed",reset);document.addEventListener("visibilitychange",update);
  return()=>{live=false;clearInterval(timer);for(const event of ["focus","xiaobu:growth-updated","xiaobu:reward-settings-updated"])window.removeEventListener(event,update);window.removeEventListener("xiaobu:session-changed",reset);document.removeEventListener("visibilitychange",update);};
 },[inbox.data]);
 const ready=inbox.data?.items.filter(i=>i.kind==="practice"&&i.status==="claimable")??[];
 const current=week?.enabled!==false?week?.items.find(i=>!i.claimed&&i.points>0):undefined;
 const rules=state?.rewardRules,canEarn=!!state?.subjects.some(s=>s.rewardEligible);
 return <section className={styles.card} aria-label="15分钟小练习奖励">
  <div className={styles.heading}><h3><Pencil size={20}/>15分钟小练习</h3>{ready.length>0&&<span className={styles.badge}>待领取 {ready.length}</span>}</div>
  {ready.length>0&&<p className={styles.ready}><Gift size={18}/><strong>{ready.reduce((n,i)=>n+i.points,0)} 个小脚步等你领取</strong></p>}
  {state&&rules?<>
   <div className={styles.daily}>{rules.dailyPoints>0?(canEarn?<><span>今日完成最多</span><EarningAmount value={rules.dailyPoints} date={state.today}/></>:<><Check size={18}/><strong>今日基础奖励已到账</strong></>):<strong>完成一份，记录一次进步</strong>}</div>
   <p className={styles.note}>{rules.dailyPoints>0&&canEarn?"三科合计 · 做完并上传答卷，不要求全对":"继续完成小练习，积累学习记录"}</p>
   {current&&<div className={styles.week}><div><span>本周已完成 <b>{week!.completed}</b> 份</span><strong>{current.eligible?`已达标，可领 +${current.points}`:`再完成 ${Math.max(0,current.goal-current.progress)} 份，领 +${current.points}`}</strong></div><progress value={Math.min(current.goal,current.progress)} max={current.goal} aria-label="本周小练习成就进度"/><small>完成{current.goal}份的成就奖励 · 手动领取</small></div>}
   {week?.enabled!==false&&week&&!current&&<p className={styles.note}>本周已完成 {week.completed} 份 · 本周成就奖励已领完</p>}
   {rules.boost.enabled&&<p className={styles.boost}><Rocket size={16}/><span>每连续完成{rules.boost.days}天，赠{rules.boost.hours}小时加速卡</span></p>}
  </>:<p className={styles.note}>{failed?"奖励进度暂未更新，可进入小练习查看。":"正在读取今日奖励与本周进度…"}</p>}
  <div className={styles.actions}><button type="button" className={ready.length?"button secondary compact":"button primary compact"} onClick={onOpen}>去做小练习<ArrowRight size={16}/></button>{ready.length>0&&<button type="button" className="button primary compact" onClick={()=>{inbox.open(ready[0]);onOpen();}}><Gift size={16}/>去领取</button>}</div>
 </section>;
}
