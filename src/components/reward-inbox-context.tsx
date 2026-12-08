"use client";
import {createContext,useCallback,useContext,useEffect,useMemo,useState,type ReactNode} from "react";
import {homeworkRequest} from "@/services/homework-gateway";
import type {RewardInbox,RewardDestination} from "@/domain/reward-inbox";
import {useStudyNavigation} from "./study-navigation";
import {useStudyRefresh} from "./app-interactions";
import styles from "./reward-inbox.module.css";
const Context=createContext<{data:RewardInbox|null;error:string;selection:(RewardDestination&{nonce:number})|null;open:(item:RewardDestination)=>void;refresh:()=>Promise<void>;claimed:(id:string)=>void;dismiss:()=>void;setViewer:(id:string)=>void}>({data:null,error:"",selection:null,open:()=>{},refresh:async()=>{},claimed:()=>{},dismiss:()=>{},setViewer:()=>{}});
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
 const dismiss=useCallback(()=>setSelection(null),[]);
 const open=useCallback((item:RewardDestination)=>{setSelection({...item,nonce:Date.now()});navigation?.navigate("growth");},[navigation]);
 const value=useMemo(()=>({data,error,selection,open,refresh,claimed,dismiss,setViewer}),[data,error,selection,open,refresh,claimed,dismiss]);
 return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function RewardNavBadge(){const {data}=useRewardInbox();return data?.count?<span className={styles.navBadge}>待领 {data.count}</span>:null;}
