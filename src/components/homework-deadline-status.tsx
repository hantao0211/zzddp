"use client";
import {useEffect,useState} from "react";
import type { HomeworkDeadlineStatus as Status } from "@/domain/homework-deadlines";
import {deadlineDisplayTime,deadlineTierPresentation,nextDeadlineDisplayRefresh} from "@/domain/deadline-presentation";
import {RewardAmount} from "./reward-amount";
import { StepAmount } from "./growth-tokens";
import styles from "./homework-deadlines.module.css";
export function HomeworkDeadlineStatus({value}:{value:Status}){
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>;
    const update=()=>{const current=Date.now();setNow(current);clearTimeout(timer);timer=setTimeout(update,nextDeadlineDisplayRefresh(current,value.tiers.map(t=>t.deadline)));};
    update();
    window.addEventListener("focus",update);document.addEventListener("visibilitychange",update);
    return()=>{clearTimeout(timer);window.removeEventListener("focus",update);document.removeEventListener("visibilitychange",update);};
  },[value]);
  const upcoming=value.state==="open"?value.tiers.find(t=>Date.parse(t.deadline)>now):null;
  const state=value.state==="open"&&!upcoming?"expired":value.state;
  return <div className={styles.status} role="status"><strong>{value.name}</strong>
    {state==="earned"?<p>限时完成加奖已到账 <StepAmount value={value.points} signed/></p>:state==="waiting"?<p>已按时提交，完成情况确认后额外攒 <StepAmount value={value.points} signed/>。</p>:state==="unknown"?<p>还缺可核对的完成上传时间，暂未发放限时加奖。</p>:state==="expired"?<p>限时加奖已结束，正常作业完成奖励仍保留。</p>:upcoming&&<p>{deadlineDisplayTime(upcoming.deadline,now)} 前完成并上传，额外攒 <StepAmount value={upcoming.points} signed/>。</p>}
    <details><summary>查看时间与奖励</summary><ul>{value.tiers.map(t=>{
      const display=deadlineTierPresentation(value,t.deadline,now);
      return <li key={t.deadline} className={display.expired?styles.expiredTier:undefined}><span className={display.expired?styles.expiredOffer:undefined}>{deadlineDisplayTime(t.deadline,now)} 前：额外 <RewardAmount value={t.points} signed={false}/></span>{display.label&&<span className={styles.tierState}> · {display.label}</span>}</li>;
    })}</ul><p>北京时间；同一批作业只领一档。按有效提交时间判断，AI 批改或家长确认晚些完成不影响资格。</p></details>
  </div>;
}
