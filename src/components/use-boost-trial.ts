"use client";
import {useCallback,useEffect,useRef,useState} from "react";
// Temporarily disabled at the user's request. Real accelerator cards are unaffected.
export const BOOST_TRIAL_ENABLED=false;
const duration=2*60*1000;
/** Display-only preview. It never changes BoostState or sends a reward/card request. */
export function useBoostTrial(realActive:boolean,viewerId=""){
 const owner=useRef(viewerId);
 const [startedAt,setStartedAt]=useState<number|null>(null),[remaining,setRemaining]=useState(0),[notice,setNotice]=useState("");
 useEffect(()=>{
  if(!BOOST_TRIAL_ENABLED){setStartedAt(null);setRemaining(0);setNotice("");return;}
  if((realActive||owner.current!==viewerId)&&startedAt!==null){setStartedAt(null);setRemaining(0);setNotice(realActive?"真实加速已生效，已结束界面试用。":"账号已切换，试用已结束。");}
 },[realActive,startedAt,viewerId]);
 useEffect(()=>{
  if(startedAt===null)return;
  const update=()=>{const left=Math.max(0,duration-(performance.now()-startedAt));setRemaining(left);if(!left){setStartedAt(null);setNotice("试用已结束，小脚步按正常规则计算。");}};
  update();const timer=setInterval(update,1000);return()=>clearInterval(timer);
 },[startedAt]);
 const start=useCallback(()=>{if(!BOOST_TRIAL_ENABLED||realActive||!viewerId)return;owner.current=viewerId;setNotice("");setRemaining(duration);setStartedAt(performance.now());},[realActive,viewerId]);
 const stop=useCallback(()=>{setStartedAt(null);setRemaining(0);setNotice("已退出试用，小脚步按正常规则计算。");},[]);
 return {active:BOOST_TRIAL_ENABLED&&!realActive&&owner.current===viewerId&&startedAt!==null&&remaining>0,remaining:BOOST_TRIAL_ENABLED?remaining:0,notice:BOOST_TRIAL_ENABLED?notice:"",start,stop};
}
