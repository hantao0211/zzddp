"use client";
import {useEffect,useRef,useState} from "react";
import {Sparkles,Rocket,X,Clock3,WalletCards,CalendarCheck,NotebookPen,ChevronDown} from "lucide-react";
import type {RepairPreview,CardWalletState,ReadingRepairCard,PracticeRepairCard} from "@/domain/card-wallet";
import {previousDay} from "@/domain/reading";
import type {BoostState,BoostCard} from "@/domain/boost-cards";
import {BOOST_TRIAL_ENABLED} from "./use-boost-trial";
import {useBoostView,useBoostClock} from "./boost-presentation";
import {accountRequest} from "./account-login";
const call=(path:string,value:unknown,method="POST")=>accountRequest("reading/"+path,value,method);
const deadline=(value:string)=>new Date(value).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false});

function ActivateCard({card,close,refresh}:{card:BoostCard;close:()=>void;refresh:()=>Promise<void>}){
 const ref=useRef<HTMLDialogElement>(null),lock=useRef(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 useEffect(()=>{ref.current?.showModal();return()=>ref.current?.close();},[]);
 return <dialog ref={ref} className="reading-dialog boost-activate-dialog" aria-label="使用加速卡" onCancel={e=>{if(busy)e.preventDefault();else close();}}><header><h2><Sparkles aria-hidden="true"/>使用加速卡</h2><button className="icon-button" aria-label="关闭" disabled={busy} onClick={close}><X/></button></header><div className="reading-dialog-body"><p>从现在起连续{card.hours}小时，完成任务获得的小脚步翻倍；卡片及其他奖励不翻倍。</p><p className="reading-muted">开始后不能暂停；同一时间只能用一张。补记、退款不翻倍，原有任务次数限制保留。家长晚确认时，仍按原完成记录结算。</p>{error&&<p className="form-error" role="alert">{error}</p>}<button className="button primary" disabled={busy} onClick={async()=>{if(lock.current)return;lock.current=true;setBusy(true);try{await call(`boost-cards/${card.id}/activate`,{});await refresh();close();}catch(e){setError(e instanceof Error?e.message:"使用失败，请重试。");}finally{lock.current=false;setBusy(false);}}}>{busy?"正在使用…":"现在使用"}</button></div></dialog>;
}
function UsePracticeRepair({card,today,close,refresh}:{card:PracticeRepairCard;today:string;close:()=>void;refresh:()=>Promise<void>}){
 const title="小练习补卡";
 const ref=useRef<HTMLDialogElement>(null),lock=useRef(false),[date,setDate]=useState(previousDay(today)),[busy,setBusy]=useState(false),[error,setError]=useState("");
 useEffect(()=>{ref.current?.showModal();return()=>ref.current?.close();},[]);
 return <dialog ref={ref} className="reading-dialog reading-repair-dialog" aria-label={`使用${title}`} onCancel={e=>{if(busy)e.preventDefault();else close();}}><header><h2><CalendarCheck aria-hidden="true"/>使用{title}</h2><button className="icon-button" disabled={busy} onClick={close} aria-label="关闭"><X/></button></header><form className="reading-dialog-body" onSubmit={async e=>{e.preventDefault();if(lock.current)return;lock.current=true;setBusy(true);setError("");try{await call(`practice-repair-cards/${card.id}/use`,{date});await refresh();close();}catch(e){setError(e instanceof Error?e.message:"使用失败，请重试。");}finally{lock.current=false;setBusy(false);}}}>
 <label>补哪一天的连续练习<input type="date" min="2000-01-01" max={today} value={date} required disabled={busy} onChange={e=>setDate(e.target.value)}/></label>
 <p>确认后消耗1张{title}，将{date}计入连续练习。</p><p className="reading-muted">按当前连续练习赠卡规则累计，不增加答题数，不生成实际练习记录，不补发当天小脚步，也不追领加速加奖。</p>
 <p className="reading-muted">本张有效至{deadline(new Date(Date.parse(card.expiresAt)-1).toISOString())}（北京时间）。只选择日期不会消耗或生效。</p>{error&&<p className="form-error" role="alert">{error}</p>}<button className="button primary" disabled={busy}>{busy?"正在使用…":"消耗1张并补上连续练习"}</button>
 </form></dialog>;
}
type BeginRepair=(repairCardId:string,preview:RepairPreview)=>void;
function UseReadingRepair({card,preview,close,refresh,begin}:{card:ReadingRepairCard;preview?:RepairPreview;close:()=>void;refresh:()=>Promise<void>;begin:BeginRepair}){
 const ref=useRef<HTMLDialogElement>(null),lock=useRef(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[completed,setCompleted]=useState(0);
 useEffect(()=>{ref.current?.showModal();return()=>ref.current?.close();},[]);
 async function confirm(){
  if(!preview||lock.current)return;
  if(!preview.reading){close();begin(card.id,preview);return;}
  lock.current=true;setBusy(true);setError("");
  try{
   const result=await call(`reading-repair-cards/${card.id}/use`,{missedDate:preview.missedDate,logId:preview.reading.logId}) as {readingStreak:number};
   setCompleted(result.readingStreak);
   await refresh();
  }catch(e){setError(e instanceof Error?e.message:"补卡失败，请重试。");}
  finally{lock.current=false;setBusy(false);}
 }
 return <dialog ref={ref} className="reading-dialog reading-repair-dialog" aria-label="使用阅读补卡" onCancel={e=>{if(busy)e.preventDefault();else close();}}>
  <header><h2><CalendarCheck aria-hidden="true"/>阅读补卡</h2><button className="icon-button" disabled={busy} onClick={close} aria-label="关闭"><X/></button></header>
  <div className="reading-dialog-body">
   {completed?<><strong role="status">已补卡，连续阅读 {completed} 天</strong><p>今天的阅读只算一天，明天再读就是第 {completed+1} 天。</p></>:preview?<>
    <p>昨天（{preview.missedDate.slice(5)}）漏读了，之前已连续阅读 {preview.previousDays} 天。</p>
    <strong>{preview.reading?"补卡":"完成本次阅读"}后将恢复到第 {preview.previousDays+1} 天</strong>
    {preview.reading?<p>用今天读《{preview.reading.title}》的 {preview.reading.minutes} 分钟和笔记补卡，无需重读。确认后消耗 1 张卡。</p>:<p>选一本书，计时阅读并写下笔记。提交成功才消耗 1 张卡，中途退出不扣卡。</p>}
    <p className="reading-muted">今天只算一天。{card.countRewards?"接续后参与连读奖励和赠卡。":"这张卡只接续天数。"}</p>
   </>:<p>今天没有可接续的记录。只漏读昨天一天时，可以用今天的阅读接上。</p>}
   {error&&<p role="alert" className="form-error">{error}</p>}
   <button className="button primary" disabled={busy} onClick={completed||!preview?close:confirm}>{completed||!preview?"知道了":busy?"正在补卡…":preview.reading?"用今天的阅读补卡":"去阅读"}</button>
  </div>
 </dialog>;
}
export function CardWalletPanel({state,wallet,today,refresh,beginRepair}:{beginRepair:BeginRepair;state?:BoostState;wallet?:CardWalletState;today:string;refresh:()=>Promise<void>}){
 const [selected,setSelected]=useState<BoostCard|null>(null),[repair,setRepair]=useState<ReadingRepairCard|null>(null),[practiceRepair,setPracticeRepair]=useState<PracticeRepairCard|null>(null),[remaining,setRemaining]=useState(0);
 useEffect(()=>{if(!state?.active?.expiresAt){setRemaining(0);return;}const start=performance.now(),server=Date.parse(state.serverNow),end=Date.parse(state.active.expiresAt);let requested=false;const update=()=>{const left=Math.max(0,end-server-(performance.now()-start));setRemaining(left);if(!left&&!requested){requested=true;void refresh().catch(()=>{});}};update();const interval=setInterval(update,1000);return()=>clearInterval(interval);},[state?.active?.id,state?.active?.expiresAt,state?.serverNow]);
 useEffect(()=>{if(!wallet)return;const next=wallet.types.filter(t=>t.expiresAt).map(t=>Date.parse(t.expiresAt!)-Date.parse(wallet.serverNow)).filter(n=>n>0).sort((a,b)=>a-b)[0];if(!next)return;const timer=setTimeout(()=>void refresh().catch(()=>{}),Math.min(next+50,2147483647));return()=>clearTimeout(timer);},[wallet?.serverNow]);
 const types=wallet?.types??[],active=state?.active&&remaining>0;
 const view=useBoostView(),sharedClock=useBoostClock();
 const trial={active:view.mode==="trial",remaining:sharedClock.trialRemaining,notice:sharedClock.notice,start:view.start,stop:view.stop};
 const trialSeconds=Math.ceil(trial.remaining/1000),trialClock=`${Math.floor(trialSeconds/60)}:${String(trialSeconds%60).padStart(2,"0")}`;
 const trialHours=state?.rules?.hours??types.find(t=>t.kind==="boost")?.hours;
 if(!wallet)return null;
 const hours=Math.floor(remaining/3600000),minutes=Math.floor(remaining/60000)%60,seconds=Math.floor(remaining/1000)%60;
 return <details className="card card-wallet-panel"><summary className="wallet-summary"><h2><WalletCards aria-hidden="true"/>我的卡包</h2><span className="wallet-summary-status">{active&&<span className="wallet-active-note">加速中 · {hours}时{minutes}分</span>}{trial.active&&<span className="wallet-active-note wallet-trial-note">试用中 · 不翻倍</span>}<small>可用{types.reduce((n,t)=>n+t.available,0)}张</small><ChevronDown className="wallet-toggle-icon" size={18} aria-hidden="true"/></span></summary>
 {active&&<div className="boost-active" role="status"><strong>{state.active!.hours}小时加速卡 · 小脚步翻倍中</strong><span><Clock3 size={16} aria-hidden="true"/>剩余{hours}小时{minutes}分{seconds}秒</span><small>北京时间{deadline(state.active!.expiresAt!)}结束 · 不能暂停</small></div>}
 {BOOST_TRIAL_ENABLED&&<div className="wallet-trial-controls"><button type="button" className="text-button" disabled={!view.ready||!!state?.active||trial.active} onClick={()=>trial.start()}>试用加速效果</button><small>{state?.active?"真实加速生效中，当前显示实际状态。":"体验2分钟，不消耗卡片。"}</small></div>}
 {trial.active&&<div className="boost-active boost-trial" role="region" aria-label="加速卡试用状态"><strong>试用中 · 小脚步不会翻倍</strong><span aria-live="off"><Clock3 size={16} aria-hidden="true"/>试用剩余 {trialClock}</span><small>仅预览界面，不消耗卡片，不发放额外小脚步。可切换页面查看效果；到期、刷新或退出账号即结束。</small><button type="button" className="text-button" onClick={()=>trial.stop()}>结束试用</button></div>}
 {trial.notice&&<p className="reading-muted wallet-trial-notice" role="status">{trial.notice}</p>}
 <div className="wallet-card-grid">{types.map(type=>{
  const boost=type.kind==="boost",practice=type.kind==="practice_repair",Icon=boost?Rocket:practice?NotebookPen:CalendarCheck;
  const currentPracticeRepair=wallet.practiceRepairCards?.find(c=>!c.usedOn&&c.month===today.slice(0,7));
  const currentRepair=wallet.repairCards.find(c=>!c.usedOn&&c.month===today.slice(0,7));
  return <article className="wallet-card-face" data-kind={type.kind} data-trial={boost&&trial.active&&type.hours===trialHours?"":undefined} data-empty={type.available===0?"":undefined} key={type.key}>
   <div className="wallet-card-heading"><span className="wallet-card-icon"><Icon size={20} aria-hidden="true"/></span><h3>{type.title}</h3><strong aria-label={`可用${type.available}张`}>{type.available}张</strong></div>
   <p className="wallet-card-effect">{boost?(trial.active&&type.hours===trialHours?"试用中 · 不翻倍":"小脚步 ×2"):type.kind==="season_repair"?"补上1天作业日奖":practice?"补上1天小练习":"接续阅读打卡"}</p><p className="wallet-card-source">{boost?type.source.split("；").map((source,index)=><span key={index} style={{display:"block"}}>{source.replace(/^每连续完成(\d+)天小练习获一张$/,"练习连续$1天：1张").replace(/^每连续阅读(\d+)天获一张$/,"阅读连续$1天：1张")}</span>):type.source}</p>
   {!boost&&type.expiresAt&&<p className="wallet-card-expiry">{new Date(Date.parse(type.expiresAt)-1).toLocaleDateString("zh-CN",{timeZone:"Asia/Shanghai",month:"numeric",day:"numeric"})}到期</p>}
   <details className="wallet-card-rules"><summary>使用规则</summary><p className="wallet-card-description">{boost&&"仅将小脚步翻倍，卡片及其他奖励不翻倍。"}{type.description}</p></details>
   {type.kind==="season_repair"?(type.available&&wallet.seasonRepairDays?.length?<details className="wallet-card-rules"><summary>查看可补日期</summary>{wallet.seasonRepairDays.map(d=><p key={d}><a className="text-button" href={"/?studyDate="+d}>{d.slice(5)} · 查看资格</a></p>)}</details>:<small>{type.available?"补齐后到对应日期的课业使用":"本假期已用完"}</small>):<button className="button wallet-card-action" disabled={type.available===0||boost&&(!!active||trial.active)} onClick={()=>{
    if(boost&&trial.active)return;
    if(boost&&type.cardId&&type.hours)setSelected({id:type.cardId,hours:type.hours,earnedOn:"",activatedAt:null,expiresAt:null});
    if(type.kind==="reading_repair"&&currentRepair)setRepair(currentRepair);
    if(practice&&currentPracticeRepair)setPracticeRepair(currentPracticeRepair);
   }}>{boost&&active&&state.active?.hours===type.hours&&!type.available?"正在生效":!type.available?"暂无库存":boost&&trial.active?"结束试用后可用":boost&&active?"当前加速结束后可用":"使用这张卡"}</button>}
  </article>;
 })}</div>
 {(state?.cards.some(c=>c.activatedAt)||wallet.repairCards.some(c=>c.usedOn)||wallet.practiceRepairCards?.some(c=>c.usedOn))&&<details className="wallet-history"><summary>卡片使用记录</summary>{state?.cards.filter(c=>c.activatedAt).slice(0,10).map(c=><p className="reading-muted" key={c.id}>{c.hours}小时加速卡 · {c.id===state.active?.id&&active?"生效中":"已结束"}{c.expiresAt&&` · ${deadline(c.expiresAt)}结束`}</p>)}{wallet.repairCards.filter(c=>c.usedOn).slice(0,10).map(c=><p className="reading-muted" key={c.id}>{c.month}阅读补卡 · 已消耗1张 · {c.usedOn} 接续连读</p>)}{wallet.practiceRepairCards?.filter(c=>c.usedOn).slice(0,10).map(c=><p className="reading-muted" key={c.id}>{c.month}小练习补卡 · 已消耗1张 · 补上{c.usedOn}的连续练习</p>)}</details>}
 {selected&&<ActivateCard card={selected} close={()=>setSelected(null)} refresh={refresh}/>}
 {practiceRepair&&<UsePracticeRepair card={practiceRepair} today={today} close={()=>setPracticeRepair(null)} refresh={refresh}/>}
 {repair&&<UseReadingRepair card={repair} preview={wallet.repairPreview} begin={beginRepair} close={()=>setRepair(null)} refresh={refresh}/>}
 </details>;
}

export function BoostRuleSettings({state,refresh}:{state?:BoostState;refresh:()=>Promise<void>}){
 const [days,setDays]=useState(state?.rules?.readingDays.toString()??""),[hours,setHours]=useState(state?.rules?.hours.toString()??""),[enabled,setEnabled]=useState(state?.rules?.enabled??false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 return <section className="card"><h2><Sparkles aria-hidden="true"/>阅读赠送加速卡</h2><p className="reading-muted">加速期间，完成任务获得的小脚步翻倍；卡片及其他奖励不翻倍，退款和扣款不参与。已获得的卡按获赠时的时长使用；开启时不会补发历史已达标的卡。</p><form onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setMessage("");try{await call("boost-rules",{enabled,readingDays:Number(days),hours:Number(hours)},"PATCH");await refresh();setMessage("加速卡规则已保存。");}catch(e){setMessage(e instanceof Error?e.message:"保存失败。");}finally{setBusy(false);}}}>
 <div className="admin-pair"><label>连续天数<input aria-label="每连续阅读几天送一张" type="number" min={2} max={365} value={days} required disabled={busy} onChange={e=>setDays(e.target.value)}/></label><label>每张时长（小时）<input aria-label="每张生效小时数" type="number" min={1} max={24} value={hours} required disabled={busy} onChange={e=>setHours(e.target.value)}/></label></div><label className="reading-checkbox"><input type="checkbox" checked={enabled} disabled={busy} onChange={e=>setEnabled(e.target.checked)}/>启用连续阅读赠卡，每达标一次送 1 张</label><button className="button primary" disabled={busy}>{busy?"正在保存…":"保存加速卡规则"}</button>{message&&<p role="status">{message}</p>}</form></section>;
}

export function ReadingRepairRuleSettings({wallet,refresh}:{wallet?:CardWalletState;refresh:()=>Promise<void>}){
 const [count,setCount]=useState(wallet?.repairRules?.monthlyCount.toString()??""),[enabled,setEnabled]=useState(wallet?.repairRules?.enabled??false),[rewards,setRewards]=useState(wallet?.repairRules?.countRewards??true),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 return <section className="card"><h2><CalendarCheck aria-hidden="true"/>阅读补卡规则</h2><p className="reading-muted">按北京时间自然月发放，当月使用、月底作废。昨天漏读，今天完成计时和笔记后，可消耗一张卡接上。已打卡可直接使用今天的计时记录，今天只计一天。</p><form onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setMessage("");try{await call("reading-repair-rules",{enabled,monthlyCount:Number(count),countRewards:rewards},"PATCH");await refresh();setMessage("阅读补卡规则已保存。");}catch(e){setMessage(e instanceof Error?e.message:"保存失败。");}finally{setBusy(false);}}}>
 <label className="admin-amount">每月免费发放张数<input type="number" value={count} min={1} max={12} required disabled={busy} onChange={e=>setCount(e.target.value)}/></label><label className="reading-checkbox"><input type="checkbox" checked={enabled} disabled={busy} onChange={e=>setEnabled(e.target.checked)}/>启用每月赠送阅读补卡</label><label className="reading-checkbox"><input type="checkbox" checked={rewards} disabled={busy} onChange={e=>setRewards(e.target.checked)}/>接续后的连读参与连续奖励和赠卡</label><p className="reading-muted">不补发漏读日的普通阅读奖励，也不追领加速加奖。已发卡片保留当时承诺。</p><button className="button primary" disabled={busy}>{busy?"正在保存…":"保存阅读补卡规则"}</button>{message&&<p role="status">{message}</p>}</form></section>;
}
