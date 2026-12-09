"use client";
import {useEffect,useState} from "react";
import {RewardAmount} from "./reward-amount";
import {Gift} from "lucide-react";
import {homeworkRequest,homeworkPost} from "@/services/homework-gateway";
import type {PracticeAchievementState} from "@/domain/practice-achievements";
import type {ReadingRewardReceipt} from "@/domain/reading-achievements";
import {RewardCelebration} from "./reading-achievements";
import {useRewardInbox} from "./reward-inbox-context";
import styles from "./reading-achievements.module.css";
export function PracticeAchievementPanel({day,onClaim}:{day:string;onClaim:()=>void}){
 const inbox=useRewardInbox();
 const [data,setData]=useState<PracticeAchievementState|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0),[reward,setReward]=useState(0);
 useEffect(()=>{const controller=new AbortController();setData(null);setError("");homeworkRequest<PracticeAchievementState>(`/practice/achievements?day=${day}`,{signal:controller.signal}).then(r=>{if(!controller.signal.aborted)setData(r);}).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:"小练习奖励暂时未能读取。");});return()=>controller.abort();},[day,revision]);
 const current=data?.items.find(i=>!i.claimed&&i.points>0);
 async function claim(){if(!current||busy)return;setBusy(true);setError("");try{const r=await homeworkPost<ReadingRewardReceipt>("/practice/achievements/claim",{day,target:current.target});if(r.pointsAdded>0)setReward(r.pointsAdded);inbox.claimed(`practice:${data!.start}:${current.target}`);setRevision(n=>n+1);onClaim();}catch(e){setError(e instanceof Error?e.message:"领取未成功，请重试。");}finally{setBusy(false);}}
 return <section className={styles.panel} aria-label="每周小练习成就"><h3><Gift size={18}/>每周小练习成就</h3>
 {data?<><p>本周已完成 <strong>{data.completed}份小练习</strong>。</p>
 {data.enabled===false?<p>每周小练习成就已暂停，已领取奖励保留。</p>:current?<div className={styles.target}><div><strong>{current.title}</strong><RewardAmount value={current.points}/></div><progress value={Math.min(current.progress,current.goal)} max={current.goal} aria-label={current.title+"进度"}/><div><small>{Math.min(current.progress,current.goal)} / {current.goal}份</small><button className="button primary compact" disabled={busy||!current.eligible} onClick={()=>void claim()}>{busy?"正在领取…":current.eligible?"领取奖励":"继续积累"}</button></div></div>:<p role="status">本周没有待领取的小练习成就，继续巩固学会的知识吧！</p>}
 <small>按整份小练习完成记录计数，不要求全对；同一份重复上传、重批只计1份，补卡不增加份数。按首次完成答卷所属日期归周，两档依次领取，每周最多{data.items.reduce((sum,item)=>sum+item.points,0)}个，手动领取，不参与加速翻倍。</small></>:!error&&<p role="status">正在读取小练习进度…</p>}
 {error&&<p role="alert" className="form-error">{error} <button className="text-button" onClick={()=>setRevision(n=>n+1)}>刷新进度</button></p>}
 {reward>0&&<RewardCelebration points={reward} close={()=>setReward(0)}/>}
 </section>;
}
