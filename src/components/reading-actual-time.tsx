"use client";
import {useState} from "react";
import type {ReadingLog} from "@/domain/reading";
import {accountRequest} from "./account-login";

export function ReadingActualTime({log,parent,refresh}:{log:ReadingLog;parent:boolean;refresh:()=>Promise<void>}){
 const [open,setOpen]=useState(false),[time,setTime]=useState(""),[note,setNote]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 if(!log.backfilled)return log.actualTime?<p className="reading-muted">实际开始：{new Date(log.actualTime.startedAt).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",hour12:false})}（北京时间） · {log.actualTime.source==="parent"?"家长已核实":"按开始日归档"}</p>:null;
 return <div className="reading-actual-time"><p className="reading-muted">这是一条补记。当天确实读过但忘提交，可由家长核实；次日才补读不能续上前一天，补记不追领加速奖励。</p>{parent?<button className="text-button" onClick={()=>setOpen(!open)} aria-expanded={open}>核实当天实际阅读</button>:<p className="reading-muted">如当天已经读过，请家长核实实际开始时间。</p>}{open&&<form onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setError("");try{await accountRequest(`reading/logs/${log.id}/actual-time`,{version:log.version,startedAt:new Date(`${log.date}T${time}:00+08:00`).toISOString(),note});await refresh();setOpen(false);}catch(e){setError(e instanceof Error?e.message:"核实失败，请重试。");}finally{setBusy(false);}}}>
 <p>实际开始日期：{log.date}（北京时间）</p><label>实际开始时间<input type="time" value={time} required disabled={busy} onChange={e=>setTime(e.target.value)}/></label><label>核实说明<textarea value={note} maxLength={300} required disabled={busy} rows={2} onChange={e=>setNote(e.target.value)} placeholder="例如：当晚已读，次日才想起提交。"/></label><label className="reading-checkbox"><input type="checkbox" required disabled={busy}/>确认当天实际读过，属于忘提交，并非次日补读</label>{error&&<p role="alert" className="form-error">{error}</p>}<button className="button primary compact" disabled={busy}>{busy?"正在核实…":"确认真实阅读时间"}</button></form>}</div>;
}
