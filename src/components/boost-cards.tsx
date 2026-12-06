"use client";
import {useEffect,useRef,useState} from "react";
import {Sparkles,X,Clock3} from "lucide-react";
import type {BoostState,BoostCard} from "@/domain/boost-cards";
import {accountRequest} from "./account-login";
const call=(path:string,value:unknown,method="POST")=>accountRequest("reading/"+path,value,method);
const deadline=(value:string)=>new Date(value).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false});

function ActivateCard({card,close,refresh}:{card:BoostCard;close:()=>void;refresh:()=>Promise<void>}){
 const ref=useRef<HTMLDialogElement>(null),lock=useRef(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 useEffect(()=>{ref.current?.showModal();return()=>ref.current?.close();},[]);
 return <dialog ref={ref} className="reading-dialog boost-activate-dialog" aria-label="使用加速卡" onCancel={e=>{if(busy)e.preventDefault();else close();}}><header><h2><Sparkles aria-hidden="true"/>使用加速卡</h2><button className="icon-button" aria-label="关闭" disabled={busy} onClick={close}><X/></button></header><div className="reading-dialog-body"><p>从现在起连续{card.hours}小时，实际完成的学习奖励翻倍。</p><p className="reading-muted">开始后不能暂停；同一时间只能用一张。补记、退款不翻倍，原有任务次数限制保留。家长晚确认时，仍按原完成记录结算。</p>{error&&<p className="form-error" role="alert">{error}</p>}<button className="button primary" disabled={busy} onClick={async()=>{if(lock.current)return;lock.current=true;setBusy(true);try{await call(`boost-cards/${card.id}/activate`,{});await refresh();close();}catch(e){setError(e instanceof Error?e.message:"使用失败，请重试。");}finally{lock.current=false;setBusy(false);}}}>{busy?"正在使用…":"现在使用"}</button></div></dialog>;
}
export function BoostCardPanel({state,refresh}:{state?:BoostState;refresh:()=>Promise<void>}){
 const [selected,setSelected]=useState<BoostCard|null>(null),[remaining,setRemaining]=useState(0);
 useEffect(()=>{if(!state?.active?.expiresAt){setRemaining(0);return;}const start=performance.now(),server=Date.parse(state.serverNow),end=Date.parse(state.active.expiresAt);let requested=false;const update=()=>{const left=Math.max(0,end-server-(performance.now()-start));setRemaining(left);if(!left&&!requested){requested=true;void refresh().catch(()=>{});}};update();const interval=setInterval(update,1000);return()=>clearInterval(interval);},[state?.active?.id,state?.active?.expiresAt,state?.serverNow]);
 if(!state||!state.rules?.enabled&&!state.cards.length)return null;
 const unused=state.cards.filter(c=>!c.activatedAt),active=state.active&&remaining>0;
 const hours=Math.floor(remaining/3600000),minutes=Math.floor(remaining/60000)%60,seconds=Math.floor(remaining/1000)%60;
 return <section className="card boost-card-panel"><h2><Sparkles aria-hidden="true"/>我的加速卡 <small>可用{state.available}张</small></h2>{state.rules?.enabled&&<p className="reading-muted">每连续阅读{state.rules.readingDays}天，获得一张{state.rules.hours}小时加速卡。</p>}
 {active&&<div className="boost-active" role="status"><strong>学习奖励翻倍中</strong><span><Clock3 size={16} aria-hidden="true"/>剩余{hours}小时{minutes}分{seconds}秒</span><small>北京时间{deadline(state.active!.expiresAt!)}结束 · 不能暂停</small></div>}
 {!active&&!!unused.length&&<p>挑一个有学习计划的时段，再开始使用吧。</p>}
 {!active&&!unused.length&&<p className="reading-muted">还没有可用卡，继续留下真实阅读记录吧。</p>}
 {!!unused.length&&<button className="button primary" disabled={!!active} onClick={()=>setSelected(unused[0])}>{active?"本张结束后可使用下一张":"使用一张加速卡"}</button>}
 {!!state.cards.some(c=>c.activatedAt)&&<details><summary>加速卡记录</summary>{state.cards.filter(c=>c.activatedAt).slice(0,10).map(c=><p className="reading-muted" key={c.id}>{c.earnedOn}获得 · {c.hours}小时 · {c.id===state.active?.id&&active?"生效中":"已结束"}{c.expiresAt&&` · ${deadline(c.expiresAt)}结束`}</p>)}</details>}
 {selected&&<ActivateCard card={selected} close={()=>setSelected(null)} refresh={refresh}/>}
 </section>;
}
export function BoostRuleSettings({state,refresh}:{state?:BoostState;refresh:()=>Promise<void>}){
 const [days,setDays]=useState(state?.rules?.readingDays.toString()??""),[hours,setHours]=useState(state?.rules?.hours.toString()??""),[enabled,setEnabled]=useState(state?.rules?.enabled??false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 return <section className="card"><h2><Sparkles aria-hidden="true"/>阅读赠送加速卡</h2><p className="reading-muted">学习奖励翻倍，退款和扣款不参与。已获得的卡按获赠时的时长使用；开启时不会补发历史已达标的卡。</p><form onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setMessage("");try{await call("boost-rules",{enabled,readingDays:Number(days),hours:Number(hours)},"PATCH");await refresh();setMessage("加速卡规则已保存。");}catch(e){setMessage(e instanceof Error?e.message:"保存失败。");}finally{setBusy(false);}}}>
 <div className="reading-fields"><label>每连续阅读几天送一张<input type="number" min={2} max={365} value={days} required disabled={busy} onChange={e=>setDays(e.target.value)}/></label><label>每张生效小时数<input type="number" min={1} max={24} value={hours} required disabled={busy} onChange={e=>setHours(e.target.value)}/></label></div><label className="reading-checkbox"><input type="checkbox" checked={enabled} disabled={busy} onChange={e=>setEnabled(e.target.checked)}/>启用连续阅读赠卡</label><button className="button primary" disabled={busy}>{busy?"正在保存…":"保存加速卡规则"}</button>{message&&<p role="status">{message}</p>}</form></section>;
}
