"use client";
import {useRewardTimers,availableUse,RewardTimerBadge,RewardTimerControls,RewardUseDialog} from "./reward-use-timer";
import {completedAt,repeatPurchase} from "@/domain/reward-timer";
import timerStyles from "./reward-use-timer.module.css";
import {RewardOrderSettings} from "./reward-order-settings";
import { NumberInput } from "./number-input";
import { CollectionViewSwitch, useCollectionView } from "./collection-view";
import {useEffect,useRef,useState} from "react";
import {Gift,ShoppingBag,Pencil,Plus,X,Footprints,ChevronRight,History,LockKeyhole,Trash2} from "lucide-react";
import {offerDate, redemptionTime, rewardFrequency, RewardTerms, TermRow} from "./reward-terms";
import {RewardIcon} from "./reward-icon";
import {REWARD_ICONS,defaultRewardIcon,type RewardIconId} from "@/domain/reward-icons";
import {accountRequest} from "./account-login";
import {StepAmount} from "./growth-tokens";
import { GiftOpening } from "./study-tab-illustrations";
import {rewardExpired,type ReadingState,type Reward,type Redemption} from "@/domain/reading";
import {addDays,money,shoppingCost,type RewardContract} from "@/domain/growth-economy";
type Props={data:ReadingState;refresh:(message:string)=>Promise<void>};
const call=(path:string,value?:unknown,method="POST")=>accountRequest("reading/"+path,value,method);
const message=(e:unknown)=>e instanceof Error?e.message:"没有保存，请稍后重试。";
function blocked(r:Reward,data:ReadingState){return rewardExpired(r,data.today)?"本期已到期":r.monthLimit&&(r.usage?.monthCount||0)>=r.monthLimit?"本月次数已用完":r.yearLimit&&(r.usage?.yearCount||0)>=r.yearLimit?"今年名额已用完":r.kind==="shopping"&&r.usage?.remainingCents===0?"本月额度已用完":"";}
function TierQuote({reward,amount}:{reward:Reward;amount:number}){
 const tiers=reward.tiers;
 if(!tiers)return null;
 const {widthCents,steps}=tiers,used=reward.usage.groupCents;
 const purchases=steps.map((_,i)=>Math.max(0,Math.min(used+amount,(i+1)*widthCents)-Math.max(used,i*widthCents)));
 return <div className="tier-quote">
  <p>本月已用 {money(reward.usage.monthCents)} 元 · 剩余 {money(reward.usage.remainingCents??0)} 元</p>
  <strong>每 {money(widthCents)} 元一档，月初重置</strong>
  <ol aria-label="每档所需小脚步">{steps.map((price,i)=>
   <li key={i} className={purchases[i]||(!amount&&Math.floor(used/widthCents)===i)?"tier-current":""}>
    第{i+1}档<b>{price} 步</b>
   </li>
  )}</ol>
  {amount>0&&<p aria-live="polite">本次 {purchases.map((v,i)=>v?`第${i+1}档 ${money(v)} 元`:"").filter(Boolean).join(" ＋ ")}</p>}
  <small>不足一档按比例算，每月累计向上取整。分次买不多扣，取消后按剩余金额重算。</small>
 </div>;
}
function Exchange({reward:r,data,refresh,close,timers}:Props&{reward:Reward;close:()=>void;timers:ReturnType<typeof useRewardTimers>}){
 const prior=r.durationMinutes?repeatPurchase(timers.items,r.id,timers.now):null;
 const [confirmed,setConfirmed]=useState("");
 const needsConfirmation=prior&&confirmed!==prior.confirmation;
 const ref=useRef<HTMLDialogElement>(null),[amount,setAmount]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const request=useRef<{id:string;amountCents?:number}|null>(null),[history,setHistory]=useState<RewardContract[]|null>(null);
 const [loadingHistory,setLoadingHistory]=useState(false);
 async function openHistory(){
  if(loadingHistory)return;
  setError("");setLoadingHistory(true);
  try{const result=await call("rewards/"+r.id+"/history",undefined,"GET");setHistory(result.items);}
  catch(e){setError(message(e));}
  finally{setLoadingHistory(false);}
 }
 const shopping=r.kind==="shopping",amountCents=Math.round(Number(amount)*100);
 const valid=/^\d+(\.\d{1,2})?$/.test(amount)&&amountCents>0;
 const budget=r.usage?.remainingCents??r.monthlyBudgetCents??10000;
 const quoted=valid&&amountCents<=budget;
 const cost=shopping?shoppingCost(quoted?amountCents:0,r.usage?.groupCents||0,r.rateCents||200,r.tiers):(r.nextCost??r.cost);
 const shortfall=cost-data.growth.balance;
 const restriction=blocked(r,data);
 const needsAmount=shopping&&!valid;
 const unavailable=restriction
  || (needsAmount ? (amount ? "请输入大于 0 的金额，最多保留两位小数。" : "请先填写本次购物金额。") : "")
  || (shopping&&amountCents>budget ? "超过本月剩余额度" : "")
  || (shortfall>0 ? `小脚步还不够，还差 ${shortfall} 个小脚步。` : "");
 useEffect(()=>{ref.current?.showModal();return()=>ref.current?.close();},[]);
 async function submit(event:React.FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(busy||unavailable||needsConfirmation)return;
  setBusy(true);
  setError("");
  try{
   const cents=shopping?amountCents:undefined;
   if(!request.current||request.current.amountCents!==cents)request.current={id:crypto.randomUUID(),...(cents===undefined?{}:{amountCents:cents})};
   await call("redemptions",{...request.current,rewardId:r.id,...(prior?{repeatOf:prior.confirmation}:{}),...(r.tiers?{expectedCost:cost}:{}),...(r.revision?{revision:r.revision}:{}),...(r.redemptionQuote?{quote:r.redemptionQuote}:{})});
   await refresh("兑换申请已提交，等待家长确认。");
   close();
  }catch(e){setError(message(e));}finally{setBusy(false);}
 }
 useEffect(()=>{
  const dialog=ref.current,viewport=window.visualViewport;
  if(!shopping||!dialog||!viewport)return;
  const resize=()=>{
   dialog.style.setProperty("--exchange-visible-height",viewport.height+"px");
   dialog.style.setProperty("--exchange-visible-top",viewport.offsetTop+"px");
  };
  resize();
  viewport.addEventListener("resize",resize);
  viewport.addEventListener("scroll",resize);
  return ()=>{viewport.removeEventListener("resize",resize);viewport.removeEventListener("scroll",resize);};
 },[shopping]);
 return <dialog ref={ref} className={shopping?"reading-dialog shopping-exchange":"reading-dialog"} aria-labelledby="exchange-title" onCancel={e=>{e.preventDefault();if(!busy)close();}}>
  <header>
   <h2 id="exchange-title">兑换 · {r.title}</h2>
   <button type="button" className="icon-button" aria-label="关闭兑换" disabled={busy} onClick={close}><X aria-hidden="true"/></button>
  </header>
  <form className={shopping?"shopping-exchange-form":"reading-dialog-body"} onSubmit={submit}>
   {shopping&&<label className="exchange-amount-field">本次实际购物金额（元）<input type="number" inputMode="decimal" placeholder={r.tiers?"填写价格，自动算小脚步":undefined} min="0.01" step="0.01" max={budget/100} value={amount} required disabled={busy||!!restriction} onChange={e=>setAmount(e.target.value)}/></label>}
   <div className={shopping?"reading-dialog-body shopping-exchange-content":undefined}>
    {shopping&&!r.tiers&&<p>每个小脚步对应 {money(r.rateCents||200)} 元；本月还可购物 {money(r.usage?.remainingCents??r.monthlyBudgetCents??0)} 元。</p>}
    {!shopping&&r.monthlyFreeCount>0&&<p>正常价格：每次 {r.cost} 个小脚步。{cost===0&&!restriction?`本次使用月度赠送名额，抵免 ${r.cost} 个小脚步，实际扣除 0 个。`:""}</p>}
    <div className="exchange-totals" aria-live="polite">
     <div>{!shopping&&cost===0?"本次免费":"本次暂扣"}<strong>{shopping&&!quoted?"—":<StepAmount value={cost}/>}</strong></div>
     <div>当前余额<strong><StepAmount value={data.growth.balance}/></strong></div>
    </div>
    {r.tiers&&<TierQuote reward={r} amount={quoted?amountCents:0}/>}
    {error&&<p role="alert" className="form-error">{error}<button type="button" className="text-button" disabled={busy} onClick={()=>{close();void refresh("商城已刷新，请重新查看当前价格。");}}>刷新商城</button></p>}
    {!busy&&unavailable&&<p id="exchange-blocked-reason" className="exchange-unavailable" role="status">
     <LockKeyhole size={16} aria-hidden="true"/>
     <span>{unavailable}</span>
    </p>}
    <div className="exchange-contract">
     <RewardTerms reward={r}/>
     {shopping&&!r.tiers&&<p className="reading-muted">同一期内按本月累计金额扣小脚步，分次购买不多扣。取消时按累计金额重新计算。</p>}
     {!!r.version&&<small className="reading-muted">已兑换的奖励按申请时的约定兑现。</small>}
    </div>
   </div>
    {prior&&<div className={timerStyles.repeat}>
     <strong>{prior.end?`今天 ${redemptionTime(prior.end).split(" ").pop()} 已用完`:`已有一笔${({waiting:"待批准",ready:"待使用",running:"使用中",paused:"已暂停",finished:"已用完"})[prior.state]}`}</strong>
     <p>{prior.record.cost?`已扣 ${prior.record.cost} 个小脚步。`:"上一笔免费。"}{prior.end?"无需补扣。":"可以返回查看原记录。"}</p>
     {!unavailable&&<label><input type="checkbox" checked={!needsConfirmation} disabled={busy} onChange={e=>setConfirmed(e.target.checked?prior.confirmation:"")}/>
       <span>再兑 {r.durationMinutes} 分钟，{cost?`另扣 ${cost} 步`:"使用 1 次赠送名额"}</span>
     </label>}
    </div>}
    <div className="exchange-actions">
     <button type="submit" className="button primary" disabled={busy||!!unavailable||!!needsConfirmation} aria-describedby={!busy&&unavailable?"exchange-blocked-reason":undefined}>
      {busy?"正在申请…":prior?"确认再兑换":!shopping&&cost===0&&!restriction?"免费兑换本次":!shopping?`${cost} 个小脚步兑换`:r.tiers&&quoted?`确认兑换 · ${cost} 步`:"确认申请兑换"}
     </button>
     {!!r.version&&<button type="button" className="button primary plum-action" onClick={openHistory} disabled={loadingHistory||busy} aria-busy={loadingHistory}>
      <History size={17} aria-hidden="true"/>{loadingHistory?"正在读取记录…":"查看约定与更正记录"}
     </button>}
    </div>
  </form>
  {history&&<OfferHistory title={r.title} items={history} close={()=>setHistory(null)}/>}
 </dialog>;
}
export function FamilyRewardShop({data,refresh}:Props) {
 const [selected,setSelected]=useState<Reward|null>(null),[useRewardId,setUseRewardId]=useState<string|null>(null);
 const timers=useRewardTimers(data.redemptions,data.viewer.id);
 const uses=timers.items.filter(r=>availableUse(r)&&!completedAt(r,timers.now));
 const layout=useCollectionView("shop",data.viewer.id,"grid");
 const rewards=data.rewards.filter(r=>r.active&&!rewardExpired(r,data.today));
 return <section className="card" id="family-reward-shop">
  <div className="collection-heading"><h2><GiftOpening />家庭奖励商城</h2>
    {!!rewards.length && <CollectionViewSwitch label="商城显示方式" {...layout}/>}
  </div><p className="reading-muted">选一个小期待，点开查看约定。</p>
  {uses.filter(r=>!rewards.some(item=>item.id===r.rewardId)).map(r=><button key={r.id} className="text-button" onClick={()=>setUseRewardId(r.rewardId!)}>{r.rewardTitle} · <RewardTimerBadge record={r} now={timers.now}/></button>)}
  {timers.syncError&&uses.length>0&&<p className="reading-muted" role="status">{timers.syncError}</p>}
  <div className={layout.view==="grid"?"reading-rewards mall-grid":"journal-item-list shop-list"}>{rewards.map(r=>{
   const status=blocked(r,data);
   const currentUses=uses.filter(item=>item.rewardId===r.id),currentUse=currentUses.find(item=>item.timer?.state==="running")||currentUses.find(item=>item.timer?.state==="paused")||currentUses[0];
   const recent=r.durationMinutes?repeatPurchase(timers.items,r.id,timers.now):null;
   const amount=r.kind==="shopping" ? `本月剩余${money(r.usage?.remainingCents??r.monthlyBudgetCents??0)}元` : r.valueCents ? `最高${money(r.valueCents)}元` : null;
   const tier=r.tiers?Math.min(Math.floor(r.usage.groupCents/r.tiers.widthCents),r.tiers.steps.length-1):0;
   const priceLabel=r.tiers?`第${tier+1}档`:r.kind==="shopping" ? `每${money(r.rateCents||200)}元` : "每次";
   const priceSteps=r.tiers?r.tiers.steps[tier]:r.kind==="shopping" ? 1 : r.cost;
   return <article key={r.id}><button className="mall-item journal-tile" aria-label={`查看${r.title}详情`} aria-describedby={`mall-price-${r.id} mall-terms-${r.id} mall-date-${r.id}`} onClick={()=>currentUse||recent?setUseRewardId(r.id):setSelected(r)}>
    <span className="mall-item-heading journal-tile-heading"><span className="mall-item-icon journal-tile-icon"><RewardIcon icon={r.icon} title={r.title}/></span><h3 className="journal-tile-title">{r.title}</h3></span>
    <strong className="journal-tile-value mall-price" aria-hidden="true">
     <span className="mall-price-label">{priceLabel}</span><span className="reading-token"><Footprints size={18}/><span>×{priceSteps}</span></span>
    </strong>
    <span className="visually-hidden" id={`mall-price-${r.id}`}>{priceLabel}{r.kind==="shopping" && "消耗"}{priceSteps}个小脚步</span>
    <span className="mall-terms" id={`mall-terms-${r.id}`}>
     {!status&&r.kind!=="shopping"&&(r.nextCost??r.cost)===0&&<strong className="mall-availability">本次免费</strong>}
     {r.monthlyFreeCount>0&&!status&&<small className="journal-tile-note">{(r.monthlyFreeRemaining??0)>0?`本月赠送剩余 ${r.monthlyFreeRemaining} 次，月底失效`:"本月赠送已用完"}</small>}
     <span className="mall-frequency">
      {r.tiers?`每${money(r.tiers.widthCents)}元一档`:rewardFrequency(r)}
     </span>
     {amount && <small className="journal-tile-note">{amount}</small>}
     {r.description && <span className="reward-description-preview">{r.description}</span>}
     {status && <small className="mall-availability">{status}</small>}
    </span>
    <span className="mall-item-footer"><span id={`mall-date-${r.id}`}>{currentUse?<><RewardTimerBadge record={currentUse} now={timers.now}/>{currentUses.length>1&&<small> · 共{currentUses.length}笔</small>}</>:recent?<small>{recent.end?"今天已用完 · 查看记录":"已有申请 · 查看记录"}</small>:r.expiresOn
     ? <>申请截止 <time dateTime={r.expiresOn}>{offerDate(r.expiresOn)}</time></>
     : "长期有效"}</span><ChevronRight size={15} aria-hidden="true"/></span>
   </button></article>;
  })}</div>
  {!rewards.length&&<p className="reading-muted">暂时没有可申请的奖励，可以先许个愿，和家长商量。</p>}
  {useRewardId&&<RewardUseDialog title={data.rewards.find(r=>r.id===useRewardId)?.title||timers.items.find(r=>r.rewardId===useRewardId)?.rewardTitle||"兑换使用"} records={timers.items.filter(r=>r.rewardId===useRewardId&&r.timer)} feed={timers} refresh={refresh} close={()=>setUseRewardId(null)} exchange={rewards.some(r=>r.id===useRewardId)?()=>{setSelected(rewards.find(r=>r.id===useRewardId)!);setUseRewardId(null);}:undefined}/>}
  {selected&&<Exchange reward={selected} timers={timers} data={data} refresh={refresh} close={()=>setSelected(null)}/>}
 </section>;
}

const statusText={pending:"等家长确认",approved:"已同意，待使用",fulfilled:"已兑现",rejected:"已取消",expired:"已过使用期"};
export function RedemptionHistory({data,refresh,manage=false}:Props&{manage?:boolean}){const timers=useRewardTimers(data.redemptions,data.viewer.id);const[busy,setBusy]=useState(false),[error,setError]=useState("");async function change(r:Redemption,status:string){if(status!=="approved"&&!confirm(status==="fulfilled"?"确认这份奖励已实际兑现？":"取消后按原约定重算并返还小脚步，确定吗？"))return;setBusy(true);setError("");try{await call("redemptions/"+r.id,{status},"PATCH");await refresh("兑换记录已更新。");}catch(e){setError(message(e));}finally{setBusy(false);}}
 const key="xiaobu-hide-closed-redemptions:"+data.viewer.id;
 const [hideClosed,setHideClosed]=useState(true);
 useEffect(()=>{
   if(manage)return;
   try{setHideClosed(localStorage.getItem(key)!=="false");}catch{setHideClosed(true);}
 },[key,manage]);
 const timed=new Map(timers.items.map(r=>[r.id,r]));
 const all=data.redemptions.map(r=>timed.get(r.id)??r);
 if(manage)all.sort((a,b)=>Number(b.status==="pending")-Number(a.status==="pending"));
 const kept=manage?all:all.filter(r=>r.status!=="rejected"&&r.status!=="expired");
 const closedCount=all.length-kept.length;
 const visible=hideClosed?kept:all;
 const rows=<>
   {error&&<p className="form-error" role="alert">{error}</p>}
   {closedCount>0&&<label className="redemption-history-filter">
     <input type="checkbox" checked={hideClosed} onChange={e=>{
       const checked=e.currentTarget.checked;
       setHideClosed(checked);
       try{localStorage.setItem(key,String(checked));}catch{/* Keep this visit's selection. */}
     }}/>
     <span>隐藏已取消和已过期的记录（{closedCount} 笔）</span>
   </label>}
   {visible.map(r=>{
     const applied=redemptionTime(r.createdAt);
     const activeDeadline=r.status==="approved" && r.useUntil;
     return <article className="redemption-record" key={r.id} data-parent-request={manage&&r.status==="pending"?"shop":undefined} tabIndex={manage&&r.status==="pending"?-1:undefined}>
       <details>
         <summary className="redemption-summary">
           <strong>{r.rewardTitle}</strong>
           <span className="redemption-status">{r.timer?<RewardTimerBadge record={r} now={timers.now}/>:statusText[r.status]}</span>
           <span className="redemption-meta">
             {r.refundedPoints!=null?<span>已返还 {r.refundedPoints} 个小脚步</span>:r.giftMonth?<span>{r.giftMonth} 赠送</span>:<StepAmount value={r.cost}/>}
             <span>{activeDeadline ? "使用截止 "+offerDate(activeDeadline) : "申请于 "+applied}</span>
           </span>
           <ChevronRight className="redemption-chevron" size={16} aria-hidden="true"/>
         </summary>
         {r.timer&&<RewardTimerControls record={r} feed={timers} refresh={refresh}/>}
         <dl className="reward-facts compact redemption-facts">
           <TermRow label="申请时间">{applied}</TermRow>
           {!!r.version&&<TermRow label="兑换约定">第{r.version}版</TermRow>}
           {r.kind==="shopping"&&<TermRow label="实际购物">{money(r.amountCents||0)} 元</TermRow>}
           {!!r.valueCents&&<TermRow label="单次上限">{money(r.valueCents)} 元</TermRow>}
           {r.useUntil ? <TermRow label="使用截止">{offerDate(r.useUntil)}（含当天）</TermRow>
             : !!r.useDays&&r.status==="pending"&&<TermRow label="使用期限">家长同意后 {r.useDays} 天内使用</TermRow>}
           {!r.giftMonth&&typeof r.refundedPoints==="number"&&<TermRow label="已返还">{r.refundedPoints} 个小脚步{r.kind==="shopping"&&"，按当月累计购物金额重算。"}</TermRow>}
           {r.description&&<TermRow label="约定说明">{r.description}</TermRow>}
         </dl>
       </details>
       {manage&&["approved","pending"].includes(r.status)&&<div className="economy-actions">
         {r.status==="pending"&&<button className="button primary" disabled={busy} onClick={()=>void change(r,"approved")}>同意兑换</button>}
         {r.status==="approved"&&!r.timer&&<button className="button primary" disabled={busy} onClick={()=>void change(r,"fulfilled")}>标记已兑现</button>}
         <button className="button primary plum-action" disabled={busy} onClick={()=>void change(r,"rejected")}>取消并结算返还</button>
       </div>}
     </article>;
   })}
   {!visible.length&&<p className="reading-muted">{all.length?"记录已全部隐藏，取消勾选即可查看。":"还没有兑换申请。"}</p>}
 </>;
 const pendingCount=visible.filter(r=>r.status==="pending").length;
 const countText=!all.length?"暂无记录":visible.length===all.length?`共 ${all.length} 笔`:`显示 ${visible.length} 笔`;
 return manage?<section className="card"><h2>兑换审批与兑现</h2><p className="reading-muted">先同意，再实际兑现。使用期从同意当天开始；过期未使用会自动结算返还，已兑现的奖励保留历史。</p>{rows}</section>:<details className="card reading-redemption-history"><summary><Gift size={18}/>兑换记录 · {countText}{pendingCount>0 && `，${pendingCount} 笔待确认`}</summary>{rows}</details>;
}
type Draft={timed:boolean;durationMinutes:number;ongoing:boolean;monthlyFreeCount:number;icon:RewardIconId;correcting:boolean;changeReason:string;id:string;revision?:string;requestId:string;title:string;description:string;cost:number;kind:"fixed"|"shopping"|"tiered";tierWidth:string;tierSteps:string;offerDays:number;useDays:number;expiresOn:string;value:string;rate:string;budget:string;monthLimit:string;yearLimit:string};
const fresh=(today:string):Draft=>({timed:false,durationMinutes:30,ongoing:false,monthlyFreeCount:0,icon:"gift",correcting:false,changeReason:"",id:"",requestId:crypto.randomUUID(),title:"",description:"",cost:10,kind:"fixed",tierWidth:"",tierSteps:"",offerDays:45,useDays:45,expiresOn:addDays(today,44),value:"",rate:"2",budget:"100",monthLimit:"",yearLimit:""});
export function FamilyShopManagement({data,refresh}:Props){const[deletingReward,setDeletingReward]=useState<Reward|null>(null),[removedIds,setRemovedIds]=useState<string[]>([]),[removeNotice,setRemoveNotice]=useState(""),[iconReward,setIconReward]=useState<Reward|null>(null),[draft,setDraft]=useState(()=>fresh(data.today)),[busy,setBusy]=useState(false),[error,setError]=useState(""),[history,setHistory]=useState<{title:string;items:RewardContract[]}|null>(null);const editor=useRef<HTMLDetailsElement>(null);function edit(r:Reward){setDraft({...fresh(data.today),correcting:!rewardExpired(r,data.today),timed:!!r.durationMinutes,durationMinutes:r.durationMinutes||30,id:r.id,icon:r.icon||defaultRewardIcon(r.title),revision:r.revision,title:r.title,description:r.description,cost:r.cost,ongoing:r.ongoing||false,monthlyFreeCount:r.monthlyFreeCount||0,kind:r.tiers?"tiered":r.kind||"fixed",tierWidth:r.tiers?String(r.tiers.widthCents/100):"",tierSteps:r.tiers?.steps.join("、")||"",offerDays:r.offerDays||45,useDays:r.useDays||45,expiresOn:!rewardExpired(r,data.today)&&r.expiresOn?r.expiresOn:addDays(data.today,(r.offerDays||45)-1),value:r.valueCents?String(r.valueCents/100):"",rate:String((r.rateCents||200)/100),budget:String((r.monthlyBudgetCents||10000)/100),monthLimit:r.monthLimit?String(r.monthLimit):"",yearLimit:r.yearLimit?String(r.yearLimit):""});requestAnimationFrame(()=>editor.current?.scrollIntoView({block:"start",behavior:"smooth"}));}
 const field=(key:"tierWidth"|"value"|"rate"|"budget"|"monthLimit"|"yearLimit",label:string,required=false)=><label>{label}<input type="number" min={key.includes("Limit")?1:0.01} max={key.includes("Limit")?100:100000} step={key.includes("Limit")?1:"0.01"} required={required} value={draft[key]} onChange={e=>setDraft({...draft,[key]:e.target.value})}/></label>;
 return <>{deletingReward&&<RewardDeleteDialog reward={deletingReward} close={()=>setDeletingReward(null)} deleted={id=>{setRemovedIds(old=>[...old,id]);setDeletingReward(null);if(draft.id===id)setDraft(fresh(data.today));setRemoveNotice("商品已删除，已有兑换记录和约定保留。");void refresh("商品已删除，已有兑换记录和约定保留。").catch(()=>setRemoveNotice("商品已删除，暂时无法刷新列表，请稍后刷新。"));}}/>}{iconReward&&<RewardIconPicker reward={iconReward} close={()=>setIconReward(null)} saved={async()=>{await refresh("商品图标已更新。");setIconReward(null);}}/>}<section className="card"><h2><ShoppingBag/>家庭商品与本期约定</h2><p className="reading-muted">家长可以编辑奖励说明、价格和期限。填写原因后发布新版本，孩子可查看更正记录；已兑换的奖励始终保留原约定。</p>{removeNotice&&<p className="reading-notice" role="status">{removeNotice}</p>}
  <RewardOrderSettings refresh={refresh}/>
  {data.rewards.filter(r=>!removedIds.includes(r.id)).map(r=>
   <article className="economy-row shop-management-row" key={r.id}>
    <div>
     <strong>{r.title} · {r.tiers?"按月分档计价":r.kind==="shopping" ? `每小脚步${money(r.rateCents||200)}元` : <StepAmount value={r.cost}/>}</strong>
     <dl className="reward-facts compact"><TermRow label="兑换频率">{rewardFrequency(r)}</TermRow><TermRow label="申请截止">{offerDate(r.expiresOn)}{rewardExpired(r,data.today)?" · 已到期":""}{r.version?` · 第${r.version}版`:""}</TermRow></dl>
    </div>
    <div className="economy-actions">
     <button className="button primary plum-action" aria-label={`更换${r.title}图标`} onClick={()=>setIconReward(r)}><RewardIcon icon={r.icon} title={r.title} size={16}/>换图标</button>
     {rewardExpired(r,data.today)
      ? <button className="button primary" onClick={()=>edit(r)}>开新一期</button>
      : <button className="button primary" aria-label="编辑商品约定" onClick={()=>edit(r)}><Pencil size={15}/>编辑</button>}
     {!!r.version&&<button className="text-button" aria-label="历期约定" onClick={async()=>{setError("");try{const v=await call("rewards/"+r.id+"/history",undefined,"GET");setHistory({title:r.title,items:v.items});}catch(e){setError(message(e));}}}>历史</button>}
     <button className="text-button reading-delete-link" aria-label={`删除${r.title}`} disabled={busy} onClick={()=>{setError("");setDeletingReward(r);}}><Trash2 size={15} aria-hidden="true"/>删除</button>
    </div>
   </article>
  )}
  <details ref={editor} open={!!draft.id}><summary><Plus size={18}/>{draft.correcting?"更正本期约定":draft.id?"设置新一期约定":"上架新商品"}</summary><form onSubmit={async e=>{e.preventDefault();setBusy(true);setError("");try{const cents=(v:string)=>Math.round(Number(v)*100);const tiers=draft.kind==="tiered"?{widthCents:cents(draft.tierWidth),steps:draft.tierSteps.trim().split(/[,，、\s]+/).map(Number)}:undefined;
   if(tiers&&(tiers.steps.length<2||tiers.steps.length>20||tiers.steps.some((n,i)=>!Number.isInteger(n)||n<1||n>100000||(i>0&&n<=tiers.steps[i-1]))))throw new Error("请填写 2 到 20 档逐档增加的整数小脚步，用顿号隔开。");
   await call("rewards"+(draft.id?"/"+draft.id:""),{title:draft.title,icon:draft.icon,description:draft.description,cost:draft.kind==="fixed"?draft.cost:1,active:true,durationMinutes:draft.kind==="fixed"&&draft.timed?draft.durationMinutes:null,offerDays:draft.offerDays,useDays:draft.useDays,expiresOn:draft.ongoing?null:draft.expiresOn,ongoing:draft.ongoing,monthlyFreeCount:draft.kind==="fixed"?draft.monthlyFreeCount:0,kind:tiers?"shopping":draft.kind,tiers,valueCents:draft.kind==="fixed"&&draft.value?cents(draft.value):null,rateCents:cents(draft.rate),monthlyBudgetCents:tiers?tiers.widthCents*tiers.steps.length:draft.kind==="shopping"?cents(draft.budget):null,monthLimit:draft.monthLimit?Number(draft.monthLimit):null,yearLimit:draft.yearLimit?Number(draft.yearLimit):null,requestId:draft.requestId,...(draft.changeReason.trim()?{changeReason:draft.changeReason.trim()}:{}),...(draft.revision?{revision:draft.revision}:{})},draft.id?"PATCH":"POST");setDraft(fresh(data.today));await refresh("约定已保存，孩子可查看当前版本，旧兑换按原约定兑现。");}catch(e){setError(message(e));}finally{setBusy(false);}}}><label>商品名称<input value={draft.title} maxLength={80} required onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
   <label>奖励说明（选填）<textarea value={draft.description} rows={2} maxLength={500} placeholder="例如：Switch 游戏只能在非上学日玩。" onChange={e=>setDraft({...draft,description:e.target.value})}/></label>
   <IconChoices value={draft.icon} change={icon=>setDraft({...draft,icon})}/><div className="reading-fields"><label>兑换方式<select value={draft.kind} onChange={e=>setDraft({...draft,kind:e.target.value as Draft["kind"]})}><option value="fixed">固定小脚步商品</option><option value="shopping">按购物金额扣小脚步</option><option value="tiered">按月累计分档计价</option></select></label>{draft.kind==="fixed"?<label>所需小脚步<NumberInput min={1} max={100000} required value={draft.cost} onValueChange={value=>setDraft({...draft,cost:value})}/></label>:draft.kind==="tiered"?field("tierWidth","每档金额（元）",true):field("rate","每小脚步对应金额（元）",true)}</div>
   {draft.kind==="tiered"&&<label>各档所需小脚步（用顿号分隔）<input required value={draft.tierSteps} onChange={e=>setDraft({...draft,tierSteps:e.target.value})}/><small>每月额度为每档金额乘以档数，月初重置。</small></label>}
   {draft.kind==="fixed"&&<fieldset><legend>使用计时</legend><label className="reading-checkbox"><input type="checkbox" checked={draft.timed} onChange={e=>setDraft({...draft,timed:e.target.checked})}/>按时长使用，显示倒计时</label>{draft.timed&&<><label className="admin-amount">每次使用时长（分钟）<NumberInput min={1} max={1440} required value={draft.durationMinutes} onValueChange={durationMinutes=>setDraft({...draft,durationMinutes})}/></label><p className="reading-muted">家长批准后，点“开始使用”才计时。可暂停／继续；每笔兑换独立计时。修改只影响新申请，已有兑换保留原时长。</p></>}</fieldset>}{draft.kind==="fixed"&&<label>每月免费次数（计入每月总次数）<NumberInput min={0} max={100} required value={draft.monthlyFreeCount} onValueChange={monthlyFreeCount=>setDraft({...draft,monthlyFreeCount})}/></label>}<label><input type="checkbox" checked={draft.ongoing} onChange={e=>setDraft({...draft,ongoing:e.target.checked})}/>长期上架，持续按月计算名额</label><div className="admin-pair admin-shop-limits">{draft.kind==="tiered"?null:draft.kind==="shopping"?field("budget","每月购物额度（元）",true):field("value","单次金额上限（元，选填）")}{field("monthLimit","每月最多次数（选填）")}{field("yearLimit","每年最多次数（选填）")}</div><div className="reading-fields"><label>本期上架天数<NumberInput min={1} max={366} disabled={draft.ongoing} required={!draft.ongoing} value={draft.offerDays} onValueChange={value=>setDraft({...draft,offerDays:value,expiresOn:Number.isInteger(value)&&value>=1&&value<=366?addDays(data.today,value-1):draft.expiresOn})}/></label><label>申请截止<input type="date" min={data.today} disabled={draft.ongoing} required={!draft.ongoing} value={draft.expiresOn} onChange={e=>{const day=e.target.value;if(day)setDraft({...draft,expiresOn:day,offerDays:Math.max(1,Math.round((Date.parse(day)-Date.parse(data.today))/86400000)+1)});}}/></label><label>使用期限（天，家长同意后起算）<NumberInput min={1} max={366} required value={draft.useDays} onValueChange={value=>setDraft({...draft,useDays:value})}/></label></div>{draft.id&&<label>更正原因{draft.correcting?"（必填）":"（选填）"}<textarea required={draft.correcting} maxLength={500} value={draft.changeReason} onChange={e=>setDraft({...draft,changeReason:e.target.value})} placeholder="例如：原来把所需小脚步填错了，已和孩子说明。"/></label>}<p className="reading-muted">两种期限默认45天。次数限制可留空，大餐不要求每月兑换；填写的是上限。保存后仅影响之后的新申请，已兑换的价格和使用期不变；旧申请若需调整，可先取消返还再按新约定申请。月／年已用名额不会清零。赠送名额月底未兑换即失效、不累计；已兑换的使用期按申请时约定。</p><div className="economy-actions"><button className="button primary" disabled={busy}>{draft.correcting?"发布更正版本":"确认约定并上架"}</button>{draft.id&&<button type="button" className="text-button" onClick={()=>setDraft(fresh(data.today))}>取消编辑</button>}</div></form></details>{error&&<p role="alert" className="form-error">{error}<button type="button" className="text-button" disabled={busy} onClick={()=>void refresh("商城已刷新，请重新查看当前价格。")}>刷新商城</button></p>}</section>{history&&<OfferHistory title={history.title} items={history.items} close={()=>setHistory(null)}/>}<RedemptionHistory data={data} refresh={refresh} manage/></>;
}
function OfferHistory({title,items,close}:{title:string;items:RewardContract[];close:()=>void}){const ref=useRef<HTMLDialogElement>(null);useEffect(()=>{ref.current?.showModal();return()=>ref.current?.close();},[]);return <dialog ref={ref} className="reading-dialog" aria-label={`${title} · 历期约定`} onCancel={e=>{e.preventDefault();e.stopPropagation();close();}}><header><h2>{title} · 历期约定</h2><button className="icon-button" aria-label="关闭历期约定" onClick={close}><X/></button></header><div className="reading-dialog-body">{items.map(v=><article className="economy-row" key={v.version}><div><strong>第{v.version}版 · {v.tiers?"按月分档计价":v.kind==="shopping"?`每小脚步${money(v.rateCents)}元`:`${v.cost}个小脚步`}</strong><RewardTerms reward={v} history/></div></article>)}</div></dialog>;}

function IconChoices({value,change,disabled=false}:{value:RewardIconId;change:(id:RewardIconId)=>void;disabled?:boolean}){return <fieldset className="reward-icon-choices"><legend>商品图标</legend>{REWARD_ICONS.map(v=><button key={v.id} type="button" aria-label={v.label} aria-pressed={value===v.id} disabled={disabled} onClick={()=>change(v.id)}><RewardIcon icon={v.id}/><span>{v.label}</span></button>)}</fieldset>;}
function RewardIconPicker({reward,close,saved}:{reward:Reward;close:()=>void;saved:()=>Promise<void>}){const ref=useRef<HTMLDialogElement>(null),[icon,setIcon]=useState(reward.icon||defaultRewardIcon(reward.title)),[busy,setBusy]=useState(false),[error,setError]=useState("");useEffect(()=>{ref.current?.showModal();return()=>ref.current?.close();},[]);return <dialog ref={ref} className="reading-dialog" aria-label={`更换${reward.title}图标`} onCancel={e=>{e.preventDefault();e.stopPropagation();if(!busy)close();}}><header><h2>给“{reward.title}”选图标</h2><button className="icon-button" aria-label="关闭图标选择" disabled={busy} onClick={close}><X/></button></header><div className="reading-dialog-body"><IconChoices value={icon} change={setIcon} disabled={busy}/>{error&&<p role="alert" className="form-error">{error}</p>}<button className="button primary" disabled={busy} onClick={async()=>{setBusy(true);setError("");try{await call(`rewards/${reward.id}/icon`,{icon},"PATCH");await saved();}catch(e){setError(message(e));}finally{setBusy(false);}}}>{busy?"正在保存…":"保存图标"}</button></div></dialog>;}

function RewardDeleteDialog({reward,close,deleted}:{reward:Reward;close:()=>void;deleted:(id:string)=>void}){
 const ref=useRef<HTMLDialogElement>(null),lock=useRef(false),alive=useRef(true),[busy,setBusy]=useState(false),[error,setError]=useState("");
 useEffect(()=>{alive.current=true;ref.current?.showModal();return()=>{alive.current=false;ref.current?.close();};},[]);
 async function remove(){if(lock.current)return;lock.current=true;setBusy(true);setError("");try{await call("rewards/"+reward.id,{revision:reward.revision},"DELETE");if(alive.current)deleted(reward.id);}catch(e){if(alive.current)setError(message(e));}finally{lock.current=false;if(alive.current)setBusy(false);}}
 return <dialog ref={ref} className="reading-dialog" aria-labelledby="reward-delete-title" onCancel={e=>{e.preventDefault();e.stopPropagation();if(!lock.current)close();}}><header><h2 id="reward-delete-title"><Trash2 size={22} aria-hidden="true"/>删除这个商品？</h2><button className="icon-button" disabled={busy} aria-label="关闭商品删除确认" onClick={close}><X/></button></header><div className="reading-dialog-body"><h3>{reward.title}</h3><p>{reward.kind==="shopping"?`每个小脚步对应${money(reward.rateCents)}元`:<StepAmount value={reward.cost}/>}</p>{reward.description&&<p>{reward.description}</p>}<dl className="reward-facts compact"><TermRow label="申请截止">{offerDate(reward.expiresOn)}</TermRow></dl><p>删除后，商品将从商城和家长商品列表中移除，不能再申请兑换。</p><p>已有兑换记录、小脚步和履约约定保留，已申请的奖励仍可继续确认、兑现或取消。</p>{error&&<p className="form-error" role="alert">{error}</p>}<div className="reading-record-actions"><button className="button secondary" disabled={busy} onClick={close}>保留商品</button><button className="button primary danger" disabled={busy} onClick={()=>void remove()}>{busy?"正在删除…":"确认删除"}</button></div></div></dialog>;
}
