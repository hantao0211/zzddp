"use client";
import {useEffect,useState} from "react";
const duration=2*60*1000;
/** Display-only preview. It never changes BoostState or sends a reward/card request. */
export function useBoostTrial(realActive:boolean){
 const [startedAt,setStartedAt]=useState<number|null>(null),[remaining,setRemaining]=useState(0),[notice,setNotice]=useState("");
 useEffect(()=>{
  if(realActive&&startedAt!==null){setStartedAt(null);setRemaining(0);setNotice("真实加速已生效，已结束界面试用。");}
 },[realActive,startedAt]);
 useEffect(()=>{
  if(startedAt===null)return;
  const update=()=>{const left=Math.max(0,duration-(performance.now()-startedAt));setRemaining(left);if(!left){setStartedAt(null);setNotice("试用已结束，小脚步按正常规则计算。");}};
  update();const timer=setInterval(update,1000);return()=>clearInterval(timer);
 },[startedAt]);
 return {active:!realActive&&startedAt!==null&&remaining>0,remaining,notice,
  start(){if(realActive)return;setNotice("");setRemaining(duration);setStartedAt(performance.now());},
  stop(){setStartedAt(null);setRemaining(0);setNotice("已退出试用，小脚步按正常规则计算。");}};
}
