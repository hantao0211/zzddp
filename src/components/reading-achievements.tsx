"use client";
import {useEffect,useRef,useState,type CSSProperties} from "react";
import {RewardAmount} from "./reward-amount";
import {Star,Gift,Check,AlertCircle} from "lucide-react";
import {accountRequest} from "./account-login";
import {ReadingCheckinDialog} from "./reading-checkin-dialog";
import {ReadingReplyVoice} from "./reading-reply-voice";
import type {ReadingLog,ReadingBook} from "@/domain/reading";
import type {RecapPeriod} from "@/domain/growth-recap";
import type {ReadingAchievementState,ReadingRewardReceipt,BookRewardState} from "@/domain/reading-achievements";
import {useRewardInbox} from "./reward-inbox-context";
import styles from "./reading-achievements.module.css";
const call=(path:string,value?:unknown,method="POST")=>accountRequest("reading/"+path,value,method);
const message=(e:unknown)=>e instanceof Error?e.message:"暂时未能保存，请重试，填写内容还在。";

export function RewardCelebration({points,close,preview=false}:{points:number;close:()=>void;preview?:boolean}){
 const callback=useRef(close);callback.current=close;
 useEffect(()=>{const timer=setTimeout(()=>callback.current(),5600);return()=>clearTimeout(timer);},[]);
 return <div className={styles.celebration}>
  <div className={styles.confetti} aria-hidden="true">{Array.from({length:40},(_,i)=>{
    const side=i%2?1:-1;
    return <i className={styles.ribbonFlight} key={i} style={{"--dx":`${side*(18+(i*17)%37)}vw`,"--rise":`${-(19+(i*13)%31)}vh`,"--drift":`${side*(4+i%9)}vw`,"--delay":`${i%5*.045}s`,"--duration":`${4.2+i%5*.18}s`,"--length":`${60+(i*11)%51}px`,"--width":`${18+i%7}px`,"--color":["#edbd59","#dc789e","#78b9a0","#b09be3","#ec9663"][i%5],"--angle":`${side*(25+(i*23)%130)}deg`,"--spin":`${side*(220+(i*29)%260)}deg`} as CSSProperties}><span><b><svg viewBox="0 0 24 100" preserveAspectRatio="none"><path d="M12 -4 C-6 12 30 26 12 43 S0 66 13 80 S25 98 12 104"/></svg></b></span></i>;
  })}</div>
  <div className={styles.celebrationMessage} role="status"><Gift size={30}/>{preview&&<small>仅预览，不增加小脚步</small>}<strong>又向前走了一小步！</strong><span>{preview?"模拟领取":"已领取"} <RewardAmount value={points} signed={false}/></span><button className="button primary compact" onClick={close}>收好啦</button></div>
 </div>;
}
export function ReadingAchievementPanel({period,day,onClaim,embedded=false}:{period:RecapPeriod;day:string;onClaim:()=>void;embedded?:boolean}){
 const inbox=useRewardInbox();
 const [data,setData]=useState<ReadingAchievementState|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(""),[reward,setReward]=useState(0),[revision,setRevision]=useState(0);
 useEffect(()=>{let alive=true;setData(null);setError("");call(`achievements?period=${period}&day=${day}`,undefined,"GET").then(r=>{if(alive)setData(r);}).catch(e=>{if(alive)setError(message(e));});return()=>{alive=false;};},[period,day,revision]);
 const visibleItems=data?(period==="term"?data.items.filter(item=>!item.claimed).sort((a,b)=>a.targetMinutes-b.targetMinutes).slice(0,1):data.items):[];
 async function claim(target:number,key:string){if(busy)return;setBusy(key);setError("");try{const receipt:ReadingRewardReceipt=await call("achievements/claim",{period,day,target});if(receipt.pointsAdded>0)setReward(receipt.pointsAdded);inbox.claimed(key);setRevision(n=>n+1);onClaim();}catch(e){setError(message(e));}finally{setBusy("");}}
 return <section className={`${styles.panel} ${embedded?styles.embedded:""}`} aria-label="阅读成就奖励">
  <h4 className={styles.rewardHeading}><Gift size={18}/>阅读成就奖励</h4>
  {data?<><p>用于奖励的有效阅读：<strong>{data.minutes}分钟</strong></p>
   {data.pendingLogs>0&&<p className={styles.warning}>有{data.pendingLogs}条阅读待纠正，核对后再计入。可到阅读历史修改或请家长核实。</p>}
   {!data.enabled&&<p>阅读成就奖励暂未启用。</p>}
   <div className={styles.targets}>{visibleItems.map(item=><div className={`${styles.target} ${item.eligible?styles.ready:""}`} key={item.key}>
    <div><strong>{item.title}</strong><RewardAmount value={item.points}/></div>
    <progress value={Math.min(data.minutes,item.targetMinutes)} max={item.targetMinutes} aria-label={`${item.title}进度`}/>
    <div><small>{data.minutes} / {item.targetMinutes}分钟{item.eligible?" · 已达标，可领取":""}</small><button className="button primary compact" disabled={!!busy||!item.eligible} onClick={()=>void claim(item.target,item.key)}>{busy===item.key?"正在领取…":item.claimed?"已领取":item.eligible?"领取奖励":"继续积累"}</button></div>
   </div>)}</div>
   {period==="term"&&visibleItems.length===0&&<p role="status">本学期阅读里程碑已全部领取，继续享受阅读吧！</p>}
   <small>成就奖励需手动领取，不参与加速翻倍。补卡不增加实际阅读时长；切换日期可领取往期达标奖励。</small>
  </>:!error&&<p role="status">正在读取奖励进度…</p>}
  {error&&<p role="alert" className="form-error">{error} <button className="text-button" onClick={()=>setRevision(n=>n+1)}>刷新进度</button></p>}
  {reward>0&&<RewardCelebration points={reward} close={()=>setReward(0)}/>}
 </section>;
}

export function ReadingPaceNotice({log,parent,edit,saved}:{log:ReadingLog;parent:boolean;edit:()=>void;saved:(log:ReadingLog)=>void}){
 const [busy,setBusy]=useState(false),[confirm,setConfirm]=useState(false),[note,setNote]=useState(""),[error,setError]=useState("");
 const pace=log.pace;if(!pace||pace.status==="normal")return null;
 if(pace.status==="verified")return <p className={styles.verified}><Check size={16}/>页数和用时已经家长核实</p>;
 async function verify(){setBusy(true);setError("");try{const updated:ReadingLog=await call(`logs/${log.id}/pace-verification`,{version:log.version,note});saved(updated);setConfirm(false);}catch(e){setError(message(e));}finally{setBusy(false);}}
 return <section className={styles.pace} aria-label="阅读待纠正">
  <strong><AlertCircle size={17}/>待纠正 · {pace.reason==="fast"?"阅读用时偏短":pace.reason==="slow"?"阅读用时偏长":"请核对页数和用时"}</strong>
  <p>本次{pace.pages}页，用时{log.minutes}分钟{pace.secondsPerPage!==null?`，平均每页${Number(pace.secondsPerPage.toFixed(1))}秒`:""}。</p>
  <p>参考每页{pace.baselineSeconds/60}分钟；每页不超过{pace.minSeconds}秒或达到{pace.maxSeconds/60}分钟时提醒核对。书籍难度不同，实际如此可请家长核实。</p>
  <div className="reading-record-actions">{log.canEdit&&<button className="text-button" onClick={edit}>修改页数或用时</button>}{parent&&<button className="text-button" onClick={()=>setConfirm(true)}>家长核实</button>}</div>
  {confirm&&<form onSubmit={e=>{e.preventDefault();void verify();}}><label>核实说明<textarea maxLength={300} value={note} required disabled={busy} placeholder="例如：这次逐句精读，页数和用时属实" onChange={e=>setNote(e.target.value)}/></label><button className="button primary compact" disabled={busy||!note.trim()}>{busy?"正在保存…":"确认页数和用时属实"}</button><button type="button" className="text-button" disabled={busy} onClick={()=>setConfirm(false)}>取消</button></form>}
  <small>核对后计入新成就奖励，已有小脚步保留。</small>{error&&<p role="alert" className="form-error">{error}</p>}
 </section>;
}

export function HalfStarRating({value,change,disabled=false}:{value:number;change:(value:number)=>void;disabled?:boolean}){
 return <div><div className={styles.stars} role="radiogroup" aria-label="给这本书打分">
  {Array.from({length:5},(_,i)=><span className={styles.star} key={i}>
   <Star aria-hidden="true" className={styles.starOutline}/><span className={styles.starFill} style={{width:`${Math.max(0,Math.min(1,value-i))*100}%`}}><Star aria-hidden="true"/></span>
   {[.5,1].map(part=><button type="button" role="radio" aria-checked={value===i+part} aria-label={`${i+part}星`} disabled={disabled} key={part} onClick={()=>change(i+part)} onKeyDown={e=>{if(["ArrowLeft","ArrowDown","ArrowRight","ArrowUp"].includes(e.key)){e.preventDefault();const next=Math.max(.5,Math.min(5,value+(["ArrowLeft","ArrowDown"].includes(e.key)?-.5:.5)));change(next);const group=e.currentTarget.closest('[role="radiogroup"]');(group?.querySelector(`[aria-label="${next}星"]`) as HTMLButtonElement)?.focus();}}} tabIndex={value===i+part||(!value&&i===0&&part===.5)?0:-1} className={part===.5?styles.leftHalf:styles.rightHalf}/>) }
  </span>)}
 </div><small>{value?`${value} / 5星`:"点选星星，支持半颗星"}</small></div>;
}
export function BookReviewReward({book,active,refresh}:{book:ReadingBook;active:boolean;refresh:()=>Promise<void>}){
 const inbox=useRewardInbox();
 const [data,setData]=useState<BookRewardState|null>(null),[rating,setRating]=useState(0),[reflection,setReflection]=useState(""),[editing,setEditing]=useState(false),[busy,setBusy]=useState(false),[voiceBusy,setVoiceBusy]=useState(false),[error,setError]=useState(""),[reward,setReward]=useState(0),[retry,setRetry]=useState(0);
 useEffect(()=>{let alive=true;call(`books/${book.id}/reward`,undefined,"GET").then(r=>{if(alive){setData(r);setRating(r.review?.rating??0);setReflection(r.review?.reflection??"");setEditing(!r.review);setError("");}}).catch(e=>{if(alive)setError(message(e));});return()=>{alive=false;};},[book.id,retry]);
 async function save(){setBusy(true);setError("");try{const result=await call(`books/${book.id}/review`,{revision:data?.review?.revision??0,rating,reflection}) as BookRewardState;setData(result);setEditing(false);inbox.bookReviewed(book.id,book.title,result);}catch(e){setError(message(e));}finally{setBusy(false);}}
 async function claim(){if(busy)return;setBusy(true);setError("");try{const receipt:ReadingRewardReceipt=await call(`books/${book.id}/claim-reward`,{});setData(current=>current?{...current,claimed:true,claimedAt:receipt.claimedAt,eligible:false,reason:"已领取读完奖励"}:current);if(receipt.pointsAdded>0)setReward(receipt.pointsAdded);inbox.claimed("book:"+book.id);void refresh();}catch(e){setError(message(e));}finally{setBusy(false);}}
 return <section className={styles.bookReview} aria-label="读完评价与奖励"><h3>这本书读完啦</h3>
  {data?<>{!data.rewardExcluded&&!data.claimed&&data.points>0&&(data.eligible||data.reason==="打星并写下读后感，即可领取")&&<div className={styles.reviewIncentive}><Gift size={22} aria-hidden="true"/><div><strong>{data.eligible?"读完奖励已解锁":"完成评价，即可领取"}</strong><RewardAmount value={data.points} signed={false}/><small>{data.eligible?"点击下方领取，把这份收获存起来。":"给这本书打星，再说说读后感。"}</small></div></div>}{!data.rewardExcluded&&<><p>{book.totalPages?`全书${book.totalPages}页 · `:""}每{data.pagesPerPoint}页奖励1个小脚步，四舍五入。</p><p className={styles.bookRewardAmount}>整本读完奖励：<RewardAmount value={data.points} signed={false}/>{data.claimed&&<span>（已领取）</span>}</p></>}
   {editing?<form onSubmit={e=>{e.preventDefault();void save();}}>
    <label>我的评分</label><HalfStarRating value={rating} change={setRating} disabled={busy}/>
    <label>读后感与评价<textarea rows={3} maxLength={3000} required value={reflection} disabled={busy} onChange={e=>setReflection(e.target.value)} placeholder="喜欢或不喜欢哪里？读完后你有什么想法？"/></label>
    <ReadingReplyVoice active={active} disabled={busy} onBusy={setVoiceBusy} onText={text=>setReflection(old=>old+(old?"\n":"")+text)}/>
    {reflection.length>3000&&<p role="alert">文字超过3000字，请精简后保存。</p>}
    <button className="button primary compact" disabled={busy||voiceBusy||!rating||!reflection.trim()||reflection.length>3000}>{busy?"正在保存…":"保存评分与感想"}</button>
    {data.review&&<button type="button" className="text-button" disabled={busy||voiceBusy} onClick={()=>{setRating(data.review!.rating);setReflection(data.review!.reflection);setEditing(false);}}>取消修改</button>}
   </form>:<><HalfStarRating value={data.review?.rating??0} change={()=>{}} disabled/><p className={styles.reflection}>{data.review?.reflection}</p><button className="text-button" onClick={()=>setEditing(true)}>修改评分与感想</button></>}
   <p role="status">{data.reason}</p>
   {!data.rewardExcluded&&!editing&&<button className="button primary compact" disabled={busy||!data.eligible} onClick={()=>void claim()}>{data.claimed?"已领取读完奖励":busy?"正在领取…":<>领取 <RewardAmount value={data.points} signed={false}/></>}</button>}
   {!data.rewardExcluded&&<small>评分高低不影响奖励。每本书只领一次，读完奖励不参与加速翻倍。</small>}
  </>:!error&&<p>正在读取书籍评价…</p>}
  {error&&<p role="alert" className="form-error">{error}{!data&&<button className="text-button" onClick={()=>setRetry(n=>n+1)}>重试加载</button>}</p>}
  {reward>0&&<RewardCelebration points={reward} close={()=>setReward(0)}/>}
 </section>;
}

export function BookRewardSection({book,active,refresh}:{book:ReadingBook;active:boolean;refresh:()=>Promise<void>}){
 const [open,setOpen]=useState(false);
 const inbox=useRewardInbox(),pending=inbox.data?.items.find(i=>i.bookId===book.id);
 return <div className={styles.bookSection}><button className="text-button" onClick={()=>setOpen(true)}>{book.rewardHistoryOnly||!book.logCount?"评分与读后感":pending?.status==="needsReview"?"评价这本书":pending?.status==="claimable"?"领取读完奖励":"评分、读后感与读完奖励"}{pending&&!book.rewardHistoryOnly&&!!book.logCount&&<strong className={`${styles.claimBadge} ${pending.status==="needsReview"?styles.reviewReward:""}`}><Gift size={14} aria-hidden="true"/>{pending.status==="claimable"?`待领取 ${pending.points} 个小脚步`:`评价后可领 ${pending.points} 个小脚步`}</strong>}</button>{open&&<ReadingCheckinDialog title={book.title} backText="返回书架" onBack={()=>setOpen(false)}><BookReviewReward book={book} active={active&&open} refresh={refresh}/></ReadingCheckinDialog>}</div>;
}
