"use client";
import {useId,useLayoutEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {Clock3,Rocket,X} from "lucide-react";
import {useBoostClock,useBoostView} from "./boost-presentation";
const timeText=(ms:number)=>{const seconds=Math.ceil(ms/1000);return `${Math.floor(seconds/3600)}:${String(Math.floor(seconds/60)%60).padStart(2,"0")}:${String(seconds%60).padStart(2,"0")}`;};
/** A tap-friendly, read-only explanation. Native popover keeps it above open dialogs. */
export function BoostTip({value}:{value?:number}){
 const view=useBoostView(),clock=useBoostClock(),[open,setOpen]=useState(false),id=useId();
 const trigger=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null),preview=view.mode==="trial";
 const close=(restore=false)=>{setOpen(false);if(restore)trigger.current?.focus({preventScroll:true});};
 useLayoutEffect(()=>{
  if(!open)return;const box=panel.current,button=trigger.current;if(!box||!button)return;
  if(typeof box.showPopover==="function"){try{box.showPopover();}catch{box.removeAttribute("popover");}}else box.removeAttribute("popover");
  const position=()=>{const rect=button.getBoundingClientRect(),viewport=window.visualViewport,left=viewport?.offsetLeft??0,top=viewport?.offsetTop??0,width=viewport?.width??innerWidth,height=viewport?.height??innerHeight;
   box.style.maxWidth=`${Math.max(0,width-24)}px`;
   const size=box.getBoundingClientRect(),x=Math.max(left+12,Math.min(rect.left,left+width-size.width-12));
   const below=rect.bottom+8,y=below+size.height<=top+height-12?below:Math.max(top+12,rect.top-size.height-8);
   box.style.left=`${x}px`;box.style.top=`${y}px`;
  };
  position();box.focus({preventScroll:true});
  const outside=(event:PointerEvent)=>{const target=event.target as Node;if(!box.contains(target)&&!button.contains(target))setOpen(false);};
  const escape=(event:KeyboardEvent)=>{if(event.key==="Escape"){event.preventDefault();event.stopPropagation();setOpen(false);button.focus({preventScroll:true});}};
  window.addEventListener("pointerdown",outside,true);window.addEventListener("keydown",escape,true);window.addEventListener("resize",position);window.addEventListener("scroll",position,true);window.visualViewport?.addEventListener("resize",position);window.visualViewport?.addEventListener("scroll",position);
  return()=>{window.removeEventListener("pointerdown",outside,true);window.removeEventListener("keydown",escape,true);window.removeEventListener("resize",position);window.removeEventListener("scroll",position,true);window.visualViewport?.removeEventListener("resize",position);window.visualViewport?.removeEventListener("scroll",position);if(typeof box.hidePopover==="function"&&box.matches(":popover-open"))box.hidePopover();};
 },[open]);
 if(view.mode==="off")return null;
 const host=trigger.current?.closest("dialog")??(typeof document!=="undefined"?document.body:null);
 return <><button ref={trigger} type="button" className="earning-boost-badge" data-mode={view.mode} aria-haspopup="dialog" aria-expanded={open} aria-controls={open?id:undefined} onClick={event=>{event.preventDefault();event.stopPropagation();setOpen(!open);}}><Rocket size={14} aria-hidden="true"/>{preview?"试用中":"加速中"}</button>{open&&host&&createPortal(<div ref={panel} id={id} popover="manual" tabIndex={-1} role="dialog" aria-modal="false" aria-labelledby={id+"-title"} className="boost-tip" data-mode={view.mode}>
  <header><strong id={id+"-title"}><Rocket size={18} aria-hidden="true"/>{preview?"加速效果试用中":"小脚步加速中"}</strong><button type="button" className="icon-button" aria-label="关闭加速详情" onClick={()=>close(true)}><X size={18}/></button></header>
  <p className="boost-tip-time"><Clock3 size={15} aria-hidden="true"/>剩余 {timeText(preview?clock.trialRemaining:clock.remaining)}</p>
  {typeof value==="number"&&<p className="boost-tip-points">基础 {value} + 加奖 {value} = <strong>{value*2} 个小脚步</strong></p>}
  <p>{preview?"仅预览小脚步翻倍效果，不实际加奖，也不消耗卡片。":"生效期间实际完成的合资格任务，小脚步翻倍；按真实完成时间结算。"}</p>
  <small>补记、退款不翻倍，卡片和其他奖励不翻倍。</small>
 </div>,host)}</>;
}
