"use client";
import {createContext,useCallback,useContext,useEffect,useMemo,useState,type ReactNode} from "react";
import {homeworkRequest} from "@/services/homework-gateway";
import type {BookRewardState} from "@/domain/reading-achievements";
import type {RewardInbox,RewardDestination} from "@/domain/reward-inbox";
import {useStudyNavigation} from "./study-navigation";
import {useStudyRefresh} from "./app-interactions";
import styles from "./reward-inbox.module.css";
const Context=createContext<{data:RewardInbox|null;error:string;selection:(RewardDestination&{nonce:number})|null;open:(item:RewardDestination)=>void;refresh:()=>Promise<void>;claimed:(id:string)=>void;dismiss:()=>void;setViewer:(id:string)=>void;bookReviewed:(id:string,title:string,reward:BookRewardState)=>void}>({data:null,error:"",selection:null,open:()=>{},refresh:async()=>{},claimed:()=>{},dismiss:()=>{},setViewer:()=>{},bookReviewed:()=>{}});
export const useRewardInbox=()=>useContext(Context);
export function useRewardInboxViewer(id?:string){const {setViewer}=useRewardInbox();useEffect(()=>{if(id)setViewer(id);},[id,setViewer]);}
export function RewardInboxProvider({children,disabled=false}:{children:ReactNode;disabled?:boolean}){
 const [viewer,setViewer]=useState(""),[data,setData]=useState<RewardInbox|null>(null),[error,setError]=useState(""),[selection,setSelection]=useState<(RewardDestination&{nonce:number})|null>(null),[revision,setRevision]=useState(0);
 const navigation=useStudyNavigation();
 const refresh=useCallback(async()=>{setRevision(n=>n+1);},[]);
 const claimed=useCallback((id:string)=>{setData(old=>{if(!old)return old;const items=old.items.filter(i=>i.id!==id),ready=items.filter(i=>i.status==="claimable");return{items,count:ready.length,points:ready.reduce((n,i)=>n+i.points,0)};});setRevision(n=>n+1);},[]);
 useEffect(()=>{if(!viewer||disabled){setData(null);return;}const controller=new AbortController();homeworkRequest<RewardInbox>("/practice/claimable-rewards",{signal:controller.signal}).then(r=>{if(!controller.signal.aborted){setData(r);setError("");}}).catch(()=>{if(!controller.signal.aborted)setError("奖励状态暂未更新，请刷新后查看。");});return()=>controller.abort();},[viewer,disabled,revision]);
 useEffect(()=>{if(!viewer||disabled)return;const update=()=>{if(!document.hidden)void refresh();};const timer=setInterval(update,60000);window.addEventListener("focus",update);document.addEventListener("visibilitychange",update);return()=>{clearInterval(timer);window.removeEventListener("focus",update);document.removeEventListener("visibilitychange",update);};},[viewer,disabled,refresh]);
 useStudyRefresh(refresh,!!viewer&&!disabled);
 useEffect(()=>{const update=()=>void refresh();window.addEventListener("xiaobu:reward-settings-updated",update);return()=>window.removeEventListener("xiaobu:reward-settings-updated",update);},[refresh]);
 const bookReviewed=useCallback((id:string,title:string,reward:BookRewardState)=>{setData(old=>{
  if(!old)return old;
  const items=old.items.filter(i=>i.bookId!==id);
  if(!reward.rewardExcluded&&!reward.claimed&&reward.points>0&&(reward.eligible||reward.reason==="打星并写下读后感，即可领取"))items.push({id:"book:"+id,kind:"book",bookId:id,title:`读完《${title}》`,points:reward.points,status:reward.eligible?"claimable":"needsReview"});
  const ready=items.filter(i=>i.status==="claimable");return{items,count:ready.length,points:ready.reduce((n,i)=>n+i.points,0)};
 });void refresh();},[refresh]);
 const dismiss=useCallback(()=>setSelection(null),[]);
 const open=useCallback((item:RewardDestination)=>{setSelection({...item,nonce:Date.now()});navigation?.navigate(item.kind==="practice"?"home":item.kind==="book"?"reading":"growth");},[navigation]);
 const value=useMemo(()=>({data,error,selection,open,refresh,claimed,dismiss,setViewer,bookReviewed}),[data,error,selection,open,refresh,claimed,dismiss,bookReviewed]);
 return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function RewardNavBadge({scope,inline=false}:{scope:"reading"|"practice"|"book"|"growth";inline?:boolean}){
 const {data}=useRewardInbox(),items=data?.items.filter(i=>scope==="reading"?i.kind==="book":scope==="growth"?i.kind!=="book":i.kind===scope)??[];
 const count=items.filter(i=>i.status==="claimable").length,review=scope==="book"?items.filter(i=>i.status==="needsReview").length:0;
 return count||review?<span className={inline?styles.periodBadge:styles.navBadge}>{count?`待领取 ${count}`:`待评价 ${review}`}</span>:null;
}
