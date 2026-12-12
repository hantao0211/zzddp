"use client";
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from "react";
import {Bell,BellOff} from "lucide-react";
import {accountRequest,useViewer} from "./account-login";
import {RewardTimerAlertTracker} from "@/domain/reward-timer-alert";
import type {Redemption} from "@/domain/reading";
import styles from "./reward-use-timer.module.css";

type AlertSound={enabled:boolean;message:string;enable:()=>void;disable:()=>void};
const Context=createContext<AlertSound>({enabled:false,message:"",enable:()=>{},disable:()=>{}});
export const useRewardTimerSound=()=>useContext(Context);
export const rewardTimerChanged=()=>window.dispatchEvent(new Event("xiaobu:reward-timer-changed"));

export function RewardTimerAlertProvider({children,disabled=false}:{children:ReactNode;disabled?:boolean}){
 const {viewer}=useViewer();
 return <TimerAlerts key={`${viewer?.id||"guest"}:${disabled}`} active={!!viewer&&!disabled}>{children}</TimerAlerts>;
}
function TimerAlerts({children,active}:{children:ReactNode;active:boolean}){
 const [enabled,setEnabled]=useState(false),[message,setMessage]=useState(""),[alerts,setAlerts]=useState<{id:string;title:string}[]>([]);
 const context=useRef<AudioContext|null>(null),nodes=useRef<OscillatorNode[]>([]),generation=useRef(0),dialog=useRef<HTMLDialogElement>(null);
 const enabledRef=useRef(false);
 const stop=useCallback(()=>{for(const node of nodes.current){try{node.stop();}catch{}}nodes.current=[];},[]);
 const chime=useCallback((preview=false)=>{
  const ctx=context.current;if(!ctx||ctx.state!=="running")return false;
  stop();
  // A short, soft two-note bell; finite duration, no audio running in the background.
  for(let repeat=0;repeat<(preview?1:3);repeat++)for(let tone=0;tone<2;tone++){
   const start=ctx.currentTime+repeat*1.6+tone*.3,osc=ctx.createOscillator(),gain=ctx.createGain();
   osc.type="sine";osc.frequency.value=tone?880:659.25;
   gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(.18,start+.015);gain.gain.exponentialRampToValueAtTime(.001,start+.9);
   osc.connect(gain);gain.connect(ctx.destination);osc.onended=()=>{osc.disconnect();gain.disconnect();nodes.current=nodes.current.filter(n=>n!==osc);};
   nodes.current.push(osc);osc.start(start);osc.stop(start+1);
  }
  return true;
 },[stop]);
 const enable=useCallback(()=>{
  if(!active)return;
  const ticket=++generation.current;
  try{
   const Constructor=window.AudioContext||(window as unknown as {webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
   if(!Constructor)throw Error();
   const ctx=context.current??(context.current=new Constructor());
   const resume=ctx.resume();
   const timeout=new Promise<never>((_,reject)=>{const id=setTimeout(()=>reject(Error("audio timeout")),3000);void resume.then(()=>clearTimeout(id),()=>clearTimeout(id));});
   void Promise.race([resume,timeout]).then(()=>{
    if(ticket!==generation.current)return;
    if(ctx.state!=="running")throw Error();
    enabledRef.current=true;setEnabled(true);setMessage("");chime(true);
   }).catch(()=>{if(ticket===generation.current){enabledRef.current=false;setEnabled(false);setMessage("声音未能开启，请再点一次试听，并检查媒体音量。");}});
  }catch{setMessage("此浏览器暂不能响铃，到时仍会显示提醒。");}
 },[active,chime]);
 const disable=useCallback(()=>{generation.current++;enabledRef.current=false;setEnabled(false);setMessage("");stop();},[stop]);
 useEffect(()=>()=>{generation.current++;stop();void context.current?.close().catch(()=>{});},[stop]);
 useEffect(()=>{
  if(!active)return;
  const tracker=new RewardTimerAlertTracker();let alive=true,serial=0,inFlight=false,lastPoll=0,offset=0;
  const sync=async()=>{
   if(inFlight)return;inFlight=true;const ticket=++serial;lastPoll=Date.now();
   try{
    const response=await accountRequest("reading/reward-timers",undefined,"GET");
    if(!alive||ticket!==serial)return;
    const items=response.items as Redemption[];
    const observed=Math.max(...items.map(r=>Date.parse(r.timer?.observedAt||"")).filter(Number.isFinite));
    if(Number.isFinite(observed))offset=observed-Date.now();
    const due=tracker.accept(items,Date.now()+offset);
    if(due.length){setAlerts(old=>[...old,...due.filter(d=>!old.some(a=>a.id===d.id))]);if(enabledRef.current&&!chime())setMessage("浏览器暂停了声音，请重新开启响铃。");}
   }catch{/* Keep the last watch, but do not sound from stale state during network loss. */}
   finally{if(ticket===serial)inFlight=false;}
  };
  const changed=()=>{serial++;inFlight=false;void sync();};
  const visible=()=>{if(!document.hidden)changed();};
  const tick=setInterval(()=>{if(!document.hidden&&(Date.now()-lastPoll>=15000||(tracker.nextDeadline()<=Date.now()+offset&&Date.now()-lastPoll>=1000)))void sync();},1000);
  void sync();window.addEventListener("xiaobu:reward-timer-changed",changed);window.addEventListener("online",changed);document.addEventListener("visibilitychange",visible);
  return()=>{alive=false;serial++;clearInterval(tick);window.removeEventListener("xiaobu:reward-timer-changed",changed);window.removeEventListener("online",changed);document.removeEventListener("visibilitychange",visible);};
 },[active,chime]);
 useEffect(()=>{if(alerts.length&&!dialog.current?.open)dialog.current?.showModal();if(!alerts.length)dialog.current?.close();},[alerts]);
 function dismiss(){stop();setAlerts([]);}
 return <Context.Provider value={{enabled,message,enable,disable}}>{children}
  <dialog ref={dialog} className="reading-dialog" aria-label="使用时间到了" onCancel={e=>{e.preventDefault();dismiss();}}>
   <header><h2><Bell size={22}/>时间到了</h2></header><div className="reading-dialog-body">
    {alerts.map(a=><p key={a.id}><strong>{a.title}</strong>的使用时间已结束。</p>)}
    <p>先休息一下吧。</p>{message&&<p className="reading-muted">{message}</p>}
    <button className="button primary" onClick={dismiss}>知道了，关闭提醒</button>
   </div>
  </dialog>
 </Context.Provider>;
}
export function RewardTimerSoundSettings(){
 const sound=useRewardTimerSound();
 return <div className={styles.sound}>
  <div className={styles.actions}><button type="button" className="text-button" onClick={sound.enable}><Bell size={16}/>{sound.enabled?"响铃已开启 · 试听":"开启到时响铃并试听"}</button>{sound.enabled&&<button type="button" className="text-button" onClick={sound.disable}><BellOff size={16}/>关闭声音</button>}</div>
  <p className="reading-muted">请保持小步打开并联网，媒体音量可听见。锁屏或切换应用时可能不响；刷新后需重新开启。</p>
  {sound.message&&<p role="status" className="reading-muted">{sound.message}</p>}
 </div>;
}
