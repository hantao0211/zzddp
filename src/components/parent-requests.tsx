"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {Bell,ChevronRight} from "lucide-react";
import {emptyRequests,requestTotal,type ParentRequests} from "@/domain/parent-requests";
import {useStudyRefresh} from "./app-interactions";
import css from "./parent-requests.module.css";

type Kind=keyof ParentRequests;
const categories={
  season:{label:"期末与假期确认",tab:"settings"},
  quota:{label:"托班追加额度",tab:"room"},
  password:{label:"托班申请密码",tab:"room"},
  shop:{label:"商品兑换",tab:"shop"},
  wishes:{label:"孩子的心愿",tab:"wishes"},
  activities:{label:"活动确认",tab:"activities"}
} as const;
const kinds=Object.keys(categories) as Kind[];

export function useParentRequests(viewerId?:string){
  const [snapshot,setSnapshot]=useState<{viewerId:string;counts:ParentRequests}>();
  const inFlight=useRef<AbortController|null>(null);
  const reload=useCallback(async()=>{
    if(!viewerId||document.hidden)return;
    inFlight.current?.abort();
    const ctrl=new AbortController();
    inFlight.current=ctrl;
    try{
      const res=await fetch("/assistant-api/admin/pending-requests",{credentials:"same-origin",cache:"no-store",signal:ctrl.signal});
      if(!res.ok){
        if((res.status===401||res.status===403)&&!ctrl.signal.aborted)setSnapshot(undefined);
        return;
      }
      const data=await res.json();
      if(!ctrl.signal.aborted)setSnapshot(data.viewerId===viewerId&&kinds.every(k=>k==="season"&&data.counts?.season===undefined||Number.isSafeInteger(data.counts?.[k])&&data.counts[k]>=0)?data:undefined);
    }catch{/* Keep the latest counts during brief network interruptions. */}
  },[viewerId]);
  useStudyRefresh(reload,!!viewerId);
  useEffect(()=>{
    if(!viewerId){setSnapshot(undefined);return;}
    const clear=()=>{inFlight.current?.abort();setSnapshot(undefined);};
    const events=["focus","online","pageshow","xiaobu:room-changed","xiaobu:requests-changed"];
    void reload();
    const timer=setInterval(reload,20000);
    events.forEach(name=>window.addEventListener(name,reload));
    document.addEventListener("visibilitychange",reload);
    window.addEventListener("xiaobu:session-changed",clear);
    return ()=>{
      clearInterval(timer);inFlight.current?.abort();
      events.forEach(name=>window.removeEventListener(name,reload));
      document.removeEventListener("visibilitychange",reload);
      window.removeEventListener("xiaobu:session-changed",clear);
    };
  },[viewerId,reload]);
  return {counts:viewerId&&snapshot?.viewerId===viewerId?snapshot.counts:emptyRequests,reload};
}

export function RequestCount({total}:{total:number}){
  return total>0?<small className={css.count} aria-hidden="true">{total>99?"99+":total}</small>:null;
}

export function requestedCategory(rewards:boolean){
  return kinds.find(k=>location.hash==="#request-"+k&&(!["room","settings"].includes(categories[k].tab))===rewards);
}

// The room request list arrives separately from the tab itself.
export function revealRequest(kind:Kind){
  const find=()=>document.querySelector<HTMLElement>('[data-parent-request="'+kind+'"]');
  const show=()=>{
    const el=find();
    if(!el)return false;
    if(kind==="season"&&el instanceof HTMLDetailsElement)el.open=true;
    el.scrollIntoView({block:"center",behavior:"instant"});
    el.focus({preventScroll:true});
    return true;
  };
  if(show())return;
  const observer=new MutationObserver(()=>{if(show())observer.disconnect();});
  observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["data-parent-request"]});
  const timer=setTimeout(()=>observer.disconnect(),5000);
  return ()=>{clearTimeout(timer);observer.disconnect();};
}

export function RequestLinks({counts,rewards,select}:{counts:ParentRequests;rewards:boolean;select:(tab:string)=>void}){
  const stop=useRef<(()=>void)|undefined>(undefined);
  useEffect(()=>()=>stop.current?.(),[]);
  const total=requestTotal(counts);
  if(!total)return null;
  return <section className={css.panel} aria-label="待处理申请">
    <strong role="status"><Bell size={17} aria-hidden="true"/>待处理申请 · {total} 项</strong>
    <div>{kinds.filter(k=>(counts[k]??0)>0).map(kind=>{
      const {label,tab}=categories[kind],toRewards=tab!=="room"&&tab!=="settings";
      return <a key={kind} href={(toRewards?"/reading/?view=manage":"/admin/")+"#request-"+kind}
        onClick={e=>{
          if(rewards!==toRewards||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
          e.preventDefault();stop.current?.();select(tab);
          stop.current=revealRequest(kind);
        }}>
        {label}<b>{counts[kind]}</b><ChevronRight size={15} aria-hidden="true"/>
      </a>;
    })}</div>
  </section>;
}
export const requestTab=(kind:Kind)=>categories[kind].tab;
