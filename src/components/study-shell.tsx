"use client";
import {useEffect,useRef,useState,type ReactNode,type MouseEvent} from "react";
import {House,BookOpen,Footprints,ShoppingBag,Sparkles,Sprout,Settings2,Smile,LogOut,ChevronDown,MessageCircleMore} from "lucide-react";
import {RewardNavBadge,useRewardInboxViewer} from "./reward-inbox-context";
import {BoostStatusStrip} from "./boost-presentation";
import {XiaobuMascot} from "./xiaobu-mascot";
import {TutorialButton} from "./study-tutorial";
import { JournalAvatar } from "./journal-avatar";
import { ProfileAvatarPicker } from "./profile-avatar-picker";
import { avatarOption, defaultAvatar } from "@/domain/avatars";
import type { Viewer } from "@/domain/accounts";
import {RefreshLearningButton} from "./app-interactions";
import {RequestCount,useParentRequests} from "./parent-requests";
import {requestTotal} from "@/domain/parent-requests";
import {useStudyNavigation} from "./study-navigation";
export type StudyPage="home"|"reading"|"growth"|"mall"|"manage";
type Props={viewer?:Pick<Viewer,"id"|"avatar"|"legacy">|null;page:StudyPage;children:ReactNode;className?:string;name?:string;roleLabel?:string;date?:string;parent?:boolean;onNavigate?:(page:"reading"|"growth"|"mall"|"manage")=>void;onLogout?:()=>Promise<void>};
/** Shared navigation is identical across the child's work, reading and reward spaces. */
export function StudyShell({viewer,page,children,className="",name,roleLabel,date,parent=false,onNavigate,onLogout}:Props){
 useRewardInboxViewer(viewer?.id);
 const workspace=useStudyNavigation();
 const {counts}=useParentRequests(parent&&(!workspace||workspace.page===page)?viewer?.id:undefined);
 const total=requestTotal(counts);
 const nav=useRef<HTMLElement>(null);
 useEffect(()=>{
   const bar=nav.current, viewport=window.visualViewport;
   if(!bar || !viewport)return;
   // A restored iOS page can briefly report the previous keyboard height.
   // Let the browser anchor the bar unless an editor or pinch zoom needs the visual viewport.
   const sync=()=>{
     const editing=document.activeElement?.matches("textarea, input:not([type]), input:is([type=text],[type=search],[type=email],[type=password],[type=url],[type=tel],[type=number]), [contenteditable=true]");
     if(viewport.scale===1 && !editing){
       bar.removeAttribute("data-visual-anchor");
       return;
     }
     bar.setAttribute("data-visual-anchor","");
     bar.style.setProperty("--nav-visible-bottom",Math.max(0,viewport.offsetTop+viewport.height)+"px");
     bar.style.setProperty("--nav-visible-left",Math.max(0,viewport.offsetLeft)+"px");
     bar.style.setProperty("--nav-visible-width",viewport.width+"px");
   };
   let focusFrame=0;
   const focusChanged=()=>{
     cancelAnimationFrame(focusFrame);
     focusFrame=requestAnimationFrame(sync);
   };
   document.addEventListener("focusin",focusChanged);
   document.addEventListener("focusout",focusChanged);
   document.addEventListener("visibilitychange",sync);
   sync();
   viewport.addEventListener("scroll",sync);
   viewport.addEventListener("resize",sync);
   window.addEventListener("resize",sync);
   window.addEventListener("pageshow",sync);
   return ()=>{
     cancelAnimationFrame(focusFrame);
     document.removeEventListener("focusin",focusChanged);
     document.removeEventListener("focusout",focusChanged);
     document.removeEventListener("visibilitychange",sync);
     viewport.removeEventListener("scroll",sync);
     viewport.removeEventListener("resize",sync);
     window.removeEventListener("resize",sync);
     window.removeEventListener("pageshow",sync);
   };
 },[]);
 const [avatarEditing,setAvatarEditing]=useState(false),[updatedProfile,setUpdatedProfile]=useState<Viewer|null>(null);
 useEffect(()=>{setAvatarEditing(false);setUpdatedProfile(null);},[viewer?.id,viewer?.avatar]);
 useEffect(()=>{const update=(event:Event)=>{const next=(event as CustomEvent<Viewer>).detail;if(next?.id===viewer?.id)setUpdatedProfile(next);};window.addEventListener("xiaobu:profile-updated",update);return()=>window.removeEventListener("xiaobu:profile-updated",update);},[viewer?.id]);
 const avatar=avatarOption(updatedProfile?.id===viewer?.id?updatedProfile?.avatar:viewer?.avatar||defaultAvatar(name||""));
 const canChooseAvatar=!!viewer?.id&&!viewer.legacy&&viewer.id!=="legacy";

 const [hydrated,setHydrated]=useState(false);useEffect(()=>setHydrated(true),[]);
 const query=hydrated&&date?`studyDate=${encodeURIComponent(date)}`:"";
 const home=query?`/?${query}`:"/",reading=query?`/reading/?${query}`:"/reading/",growth=`/reading/?view=growth${query?`&${query}`:""}`;
 function assistant(){window.dispatchEvent(new Event("xiaobu:open-assistant"));}
 function homeClick(event:MouseEvent<HTMLAnchorElement>){if(workspace){if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();workspace.navigate("home");}else if(page==="home"){event.preventDefault();window.dispatchEvent(new Event("xiaobu:home-home"));}}
 function routeClick(event:MouseEvent<HTMLAnchorElement>,next:StudyPage){if(!workspace||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();workspace.navigate(next);}
 function navigate(event:MouseEvent<HTMLButtonElement>,next:"reading"|"growth"|"mall"|"manage"){event.currentTarget.closest("details")?.removeAttribute("open");if(workspace)workspace.navigate(next);else onNavigate?.(next);}
 function navigation(){return <><a href={home} onClick={homeClick} style={{position:"relative"}} className={`study-nav-item ${page==="home"?"active":""}`} aria-current={page==="home"?"page":undefined}><House aria-hidden="true"/><span>课业</span><RewardNavBadge scope="practice"/></a>{onNavigate?<><button style={{position:"relative"}} className={`study-nav-item ${page==="reading"?"active":""}`} aria-label="课外阅读" aria-current={page==="reading"?"page":undefined} onClick={e=>navigate(e,"reading")}><BookOpen aria-hidden="true"/><span>阅读</span><RewardNavBadge scope="reading"/></button><button style={{position:"relative"}} className={`study-nav-item ${page==="growth"?"active":""}`} aria-label="成长与奖励" aria-current={page==="growth"?"page":undefined} onClick={e=>navigate(e,"growth")}><Footprints aria-hidden="true"/><span>成长</span><RewardNavBadge scope="growth"/></button></>:<><a style={{position:"relative"}} className="study-nav-item" href={reading} onClick={event=>routeClick(event,"reading")} aria-label="课外阅读"><BookOpen aria-hidden="true"/><span>阅读</span><RewardNavBadge scope="reading"/></a><a className="study-nav-item" href={growth} onClick={event=>routeClick(event,"growth")} style={{position:"relative"}} aria-label="成长与奖励"><Footprints aria-hidden="true"/><span>成长</span><RewardNavBadge scope="growth"/></a></>}{onNavigate?<button style={{position:"relative"}} className={`study-nav-item ${page==="mall"?"active":""}`} aria-label="心愿商城" aria-current={page==="mall"?"page":undefined} onClick={e=>navigate(e,"mall")}><ShoppingBag aria-hidden="true"/><span>商城</span></button>:<a className="study-nav-item" href={`/reading/?view=mall${query?`&${query}`:""}`} onClick={event=>routeClick(event,"mall")} aria-label="心愿商城"><ShoppingBag aria-hidden="true"/><span>商城</span></a>}</>;}
 function manage(mobile=false){
   const settings=parent&&onNavigate;
   const label=settings?"家长设置":parent?"家长管理":"家长入口";
   const props={
     className:"study-parent-link "+(mobile?"study-parent-mobile":"study-parent-desktop")+(page==="manage"?" active":""),
     "aria-label":total?label+"，"+total+" 项申请待处理":label
   };
   const content=<><Settings2 aria-hidden="true"/><span>{label}</span><RequestCount total={total}/></>;
   return settings?<button {...props} onClick={e=>navigate(e,"manage")}>{content}</button>:<a {...props} href="/admin/">{content}</a>;
 }
 return <div className={`study-shell ${className}`}>{avatarEditing&&canChooseAvatar&&<ProfileAvatarPicker key={viewer!.id} name={name||"我"} initial={avatar.id} close={()=>setAvatarEditing(false)}/>}<aside className="study-sidebar"><a className="study-brand" href={home} onClick={homeClick}><span><Sprout aria-hidden="true"/></span>小步学习</a><nav aria-label="主要学习导航">{navigation()}</nav><div className="study-sidebar-bottom">{manage()}<p>让每一步，<br/>都被看见。</p></div></aside><div className="study-workspace"><header className="study-topbar"><a className="study-brand study-brand-mobile" href={home} onClick={homeClick}><Sprout aria-hidden="true"/>小步学习</a><span className="study-tagline">属于我的，成长小手帐</span><div className="study-topbar-actions"><button className="study-chat-button" onClick={assistant} title="问问小步" aria-label="问问小步" aria-haspopup="dialog"><span className="study-chat-avatar" aria-hidden="true"><XiaobuMascot/><span className="study-chat-mark"><MessageCircleMore/></span></span><span>问问小步</span></button><TutorialButton key={page} topic={page==="manage"?"growth":page}/><RefreshLearningButton/>{name?<details className="study-account"><summary aria-label={`${name}${roleLabel?` · ${roleLabel}`:""}的账号菜单`}><span className="study-profile-icon study-journal-avatar" role="img" aria-label={`头像：${avatar.label}`}><JournalAvatar id={avatar.id} /></span><span className="study-profile-name">{name}</span><ChevronDown aria-hidden="true"/></summary><div className="study-account-popover"><strong>{name}</strong>{roleLabel&&<p>{roleLabel}</p>}{canChooseAvatar&&<button onClick={e=>{e.currentTarget.closest("details")?.removeAttribute("open");setAvatarEditing(true);}}><Smile size={17} aria-hidden="true"/>换个表情</button>}{onLogout&&<button onClick={async e=>{e.currentTarget.closest("details")?.removeAttribute("open");await onLogout();}}><LogOut size={17} aria-hidden="true"/>退出账号</button>}</div></details>:<span className="study-login-caption">我的学习空间</span>}{manage(true)}</div></header><BoostStatusStrip/>{children}</div><nav ref={nav} className="study-bottom-nav" aria-label="底部学习导航">{navigation()}</nav></div>;
}
