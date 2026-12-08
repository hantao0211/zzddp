"use client";
import {useEffect,useState} from "react";
import {ChevronLeft,ChevronRight,RefreshCw} from "lucide-react";
import type {ReadingLedgerPage} from "@/domain/reading-ledger";
import {accountRequest} from "./account-login";
import {StepAmount} from "./growth-tokens";
import styles from "./reading-ledger.module.css";
export function ReadingLedger({earned}:{earned:number}){
 const [open,setOpen]=useState(false),[request,setRequest]=useState<{page:number;anchor?:number;retry:number}>({page:1,retry:0}),[data,setData]=useState<ReadingLedgerPage|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 useEffect(()=>{if(!open)return;const controller=new AbortController();setBusy(true);setError("");accountRequest(`reading/ledger?page=${request.page}${request.anchor===undefined?"":"&anchor="+request.anchor}`,undefined,"GET",controller.signal).then(r=>{if(!controller.signal.aborted)setData(r);}).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:"明细暂时没能读取，请重试。");}).finally(()=>{if(!controller.signal.aborted)setBusy(false);});return()=>controller.abort();},[open,request]);
 const change=(page:number)=>{if(data)setRequest({page,anchor:data.anchor,retry:0});};
 return <details className="card" onToggle={e=>setOpen(e.currentTarget.open)}><summary>小脚步明细 · 累计攒了{earned}个小脚步</summary>
 {open&&<div aria-label="小脚步明细记录" role="region" aria-busy={busy}>
 <div className={styles.header}><small>{data?`共${data.total}条 · 每页10条`:"每页10条"}</small><button className="text-button" disabled={busy} onClick={()=>setRequest(old=>({page:1,retry:old.retry+1}))}><RefreshCw size={14}/>查看最新</button></div>
 {error&&<p className="form-error" role="alert">{error} <button className="text-button" onClick={()=>setRequest(old=>({...old,retry:old.retry+1}))}>重试</button></p>}
 {busy?<p role="status">正在读取明细…</p>:data?.items.length?data.items.map(l=><div className="reading-ledger" key={l.id}><span>{l.date} · {l.label}</span><strong><StepAmount value={l.points} signed/></strong></div>):!error&&<p>还没有小脚步记录。</p>}
 {data&&<nav className={styles.pages} aria-label="小脚步明细翻页"><button className="button secondary compact" disabled={busy||!!error||data.page<=1} onClick={()=>change(data.page-1)}><ChevronLeft size={16}/>上一页</button><span aria-live="polite">第{data.page} / {data.pages}页</span><button className="button secondary compact" disabled={busy||!!error||data.page>=data.pages} onClick={()=>change(data.page+1)}>下一页<ChevronRight size={16}/></button></nav>}
 </div>}</details>;
}
