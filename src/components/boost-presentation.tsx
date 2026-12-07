"use client";
import {createContext,useCallback,useContext,useEffect,useMemo,useState,type ReactNode} from "react";
import {Clock3} from "lucide-react";
import type {BoostState} from "@/domain/boost-cards";
import type {ReadingState} from "@/domain/reading";
import {accountRequest} from "./account-login";
import {BoostTip} from "./boost-tip";
import {useBoostTrial} from "./use-boost-trial";
type Mode="off"|"active"|"trial";
const noop=()=>{};
const ViewContext=createContext<{mode:Mode;today:string;ready:boolean;start:()=>void;stop:()=>void}>({mode:"off",today:"",ready:false,start:noop,stop:noop});
const ClockContext=createContext({remaining:0,trialRemaining:0,notice:""});
type Snapshot={viewerId:string;boosts?:BoostState;today:string};
const SyncContext=createContext<(snapshot:Snapshot)=>void>(noop);
export const useBoostView=()=>useContext(ViewContext);
export const useBoostClock=()=>useContext(ClockContext);
export function useBoostSource(viewerId?:string,boosts?:BoostState,today?:string){
 const sync=useContext(SyncContext);
 useEffect(()=>{if(viewerId&&today)sync({viewerId,boosts,today});},[viewerId,boosts,today,sync]);
}
/** Read-only presentation state: only the server's real card controls reward settlement. */
export function BoostPresentationProvider({children,homeActive,disabled=false}:{children:ReactNode;homeActive:boolean;disabled?:boolean}){
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null),[remaining,setRemaining]=useState(0);
 const sync=useCallback((next:Snapshot)=>setSnapshot(next),[]);
 useEffect(()=>{
  if(!homeActive||disabled)return;
  const controller=new AbortController();let busy=false;
  const load=async()=>{if(busy||document.hidden)return;busy=true;try{const next=await accountRequest("reading/state?logLimit=1",undefined,"GET",controller.signal) as ReadingState;if(!controller.signal.aborted)sync({viewerId:next.viewer.id,boosts:next.boosts,today:next.today});}catch(error){if(!controller.signal.aborted&&error instanceof Error&&error.message.includes("登录"))setSnapshot(null);}finally{busy=false;}};
  void load();const timer=setInterval(()=>void load(),5000);window.addEventListener("focus",load);
  return()=>{controller.abort();clearInterval(timer);window.removeEventListener("focus",load);};
 },[homeActive,disabled,sync]);
 useEffect(()=>{
  const card=snapshot?.boosts?.active;if(!card?.expiresAt){setRemaining(0);return;}
  const started=performance.now(),left=Date.parse(card.expiresAt)-Date.parse(snapshot!.boosts!.serverNow);
  const update=()=>setRemaining(Math.max(0,left-(performance.now()-started)));update();const timer=setInterval(update,1000);return()=>clearInterval(timer);
 },[snapshot]);
 const realActive=remaining>0&&!!snapshot?.boosts?.active;
 const trial=useBoostTrial(realActive,snapshot?.viewerId??"");
 const mode:Mode=disabled||!snapshot?"off":realActive?"active":trial.active?"trial":"off";
 const start=useCallback(()=>{if(snapshot&&!snapshot.boosts?.active&&!disabled)trial.start();},[snapshot?.viewerId,snapshot?.boosts?.active,disabled,trial.start]);
 const value=useMemo(()=>({mode,today:snapshot?.today??"",ready:!!snapshot,start,stop:trial.stop}),[mode,snapshot?.today,!!snapshot,start,trial.stop]);
 const clock=useMemo(()=>({remaining,trialRemaining:trial.remaining,notice:trial.notice}),[remaining,trial.remaining,trial.notice]);
 return <SyncContext.Provider value={sync}><ViewContext.Provider value={value}><ClockContext.Provider value={clock}>{children}</ClockContext.Provider></ViewContext.Provider></SyncContext.Provider>;
}
const clockText=(ms:number)=>{const seconds=Math.ceil(ms/1000);return `${Math.floor(seconds/3600)}:${String(Math.floor(seconds/60)%60).padStart(2,"0")}:${String(seconds%60).padStart(2,"0")}`;};
export function BoostStatusStrip(){
 const view=useBoostView(),clock=useBoostClock();if(view.mode==="off")return null;
 return <aside className="boost-status-strip" data-mode={view.mode} aria-label="小脚步加速状态"><div><div className="boost-status-heading"><BoostTip/><strong>{view.mode==="trial"?"仅体验效果，不实际加奖":"小脚步翻倍"}</strong></div><small><Clock3 size={13} aria-hidden="true"/>剩余 {clockText(view.mode==="trial"?clock.trialRemaining:clock.remaining)}{view.mode==="active"&&" · 按实际完成时间结算"}</small></div>{view.mode==="trial"&&<button type="button" className="text-button" onClick={view.stop}>结束试用</button>}</aside>;
}
