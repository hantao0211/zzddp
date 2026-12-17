"use client";
import {useEffect,useRef,useState} from "react";
import styles from "./reading-reply-voice.module.css";
import {Mic,Square,LoaderCircle} from "lucide-react";
import {createVoiceRecording,type VoiceRecording} from "@/services/voice-recording";

export function ReadingReplyVoice({active,disabled,onText,onBusy,inputId,journal=false}:{inputId?:string;journal?:boolean;active:boolean;disabled:boolean;onText:(text:string)=>void;onBusy:(busy:boolean)=>void}){
 const hint=journal?"每次最多说30秒，转成文字后可继续修改。":"每次最多说30秒，转成文字后可修改，再发送。";
 const [phase,setPhase]=useState<"idle"|"requesting"|"recording"|"transcribing">("idle"),[error,setError]=useState("");
 const controller=useRef<AbortController|null>(null),recording=useRef<VoiceRecording|null>(null);
 const callbacks=useRef({onText,onBusy});callbacks.current={onText,onBusy};
 function cancel(){controller.current?.abort();controller.current=null;recording.current?.cancel();recording.current=null;setPhase("idle");callbacks.current.onBusy(false);}
 useEffect(()=>{if(!active)cancel();},[active]);
 useEffect(()=>{const hide=()=>{if(document.hidden)cancel();};document.addEventListener("visibilitychange",hide);return()=>{document.removeEventListener("visibilitychange",hide);cancel();};},[]);
 async function finish(){
  const voice=recording.current,request=controller.current;if(!voice||!request||request.signal.aborted)return;
  recording.current=null;setPhase("transcribing");
  try{
   const audio=voice.stop();
   const response=await fetch("/assistant-api/transcribe",{method:"POST",credentials:"same-origin",signal:request.signal,headers:{"Content-Type":"audio/wav"},body:audio});
   const result=await response.json();if(!response.ok)throw Error(result.error||"语音识别未完成，请重试或打字回答。");
   if(typeof result.text!=="string"||!result.text.trim())throw Error("没有听清，请重试或打字回答。");
   if(controller.current===request&&!request.signal.aborted)callbacks.current.onText(result.text.trim());
  }catch(e){if(!request.signal.aborted)setError(e instanceof Error?e.message:"语音识别未完成，可以继续打字。");}
  finally{if(controller.current===request){controller.current=null;setPhase("idle");callbacks.current.onBusy(false);}}
 }
 async function start(){
  if(controller.current||disabled||!active)return;
  const request=new AbortController();controller.current=request;setError("");setPhase("requesting");callbacks.current.onBusy(true);
  try{const voice=await createVoiceRecording(request.signal,()=>void finish());if(request.signal.aborted){voice.cancel();return;}recording.current=voice;setPhase("recording");}
  catch(e){if(!request.signal.aborted){setError(e instanceof DOMException&&e.name==="NotAllowedError"?"未获得麦克风权限，请允许录音后重试，也可以打字回答。":e instanceof Error?e.message:"无法开始录音，可以打字回答。");controller.current=null;setPhase("idle");callbacks.current.onBusy(false);}}
 }
 return <div className={inputId?styles.toolbar:undefined}>
  {inputId&&<label htmlFor={inputId} className={styles.label}>{journal?"正文":"我的回答"}</label>}
  <div className={inputId?styles.actions:"reading-record-actions"}>
   <button type="button" className={inputId?`text-button ${styles.action}`:"button secondary compact"} title={hint} disabled={(disabled&&phase==="idle")||!active||phase==="requesting"||phase==="transcribing"} onClick={()=>void(phase==="recording"?finish():start())}>
    {phase==="recording"?<Square size={16} aria-hidden="true"/>:phase==="idle"?<Mic size={16} aria-hidden="true"/>:<LoaderCircle size={16} aria-hidden="true"/>}
    {phase==="recording"?"结束录音":phase==="requesting"?"正在打开麦克风…":phase==="transcribing"?"正在转成文字…":journal?"语音输入":"语音回答"}
   </button>
   {phase!=="idle"&&<button type="button" className="text-button" onClick={cancel}>取消语音</button>}
  </div>
  {(!inputId||phase!=="idle")&&<p className={`reading-muted ${inputId?styles.status:""}`} role="status">{phase==="recording"?"正在录音，最多30秒，结束后可修改文字。":hint}</p>}
  {error&&<p className={`form-error ${inputId?styles.status:""}`} role="alert">{journal?error.replace(/打字(提问|回答)/g,"手动输入").replace("这个问题","").replace("秒的问题","秒的语音"):error}</p>}
 </div>;
}
