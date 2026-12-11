"use client";
import {useEffect,useState} from "react";
import {Check,Flame,Gift,Rocket,ChevronRight} from "lucide-react";
import type {ReadingBook,ReadingState} from "@/domain/reading";
import type {BookRewardState} from "@/domain/reading-achievements";
import {accountRequest} from "./account-login";
import {EarningAmount} from "./earning-amount";
import {RewardAmount} from "./reward-amount";
import {BookReviewReward} from "./reading-achievements";
import {ReadingCheckinDialog} from "./reading-checkin-dialog";
import {useRewardInbox} from "./reward-inbox-context";
import styles from "./reading-incentives.module.css";

/** Small prompts at the reading entry; achievement claims remain in Growth. */
export function ReadingDailyIncentive({data}:{data:ReadingState}){
 const credited=data.growth.ledger.some(item=>item.kind==="daily"&&item.date===data.today);
 const next=[...data.rules.milestones].sort((a,b)=>a.days-b.days).find(item=>item.days>data.stats.currentStreak);
 const boost=data.boosts?.rules;
 // Card eligibility also tracks consumed dates on the server. Show its real rule,
 // rather than inventing a countdown from the visible streak after a rule change.
 const cardFirst=boost?.enabled&&(!next||next.days-data.stats.currentStreak>boost.readingDays-data.stats.currentStreak%boost.readingDays);
 return <div className={styles.prompts} aria-label="阅读打卡奖励">
  {credited?<div className={styles.earned}><Check size={16} aria-hidden="true"/>今日打卡奖励已到账</div>:data.rules.dailyPoints>0&&<div className={styles.daily}><span>今天读一读，攒</span><EarningAmount value={data.rules.dailyPoints} date={data.today}/></div>}
  {cardFirst?<div className={styles.next}><Rocket size={16} aria-hidden="true"/><span>每连续阅读{boost.readingDays}天，送1张{boost.hours}小时加速卡</span></div>:next?<div className={styles.next}><Flame size={16} aria-hidden="true"/><span>下一站 · 连续阅读{next.days}天</span><RewardAmount value={next.points}/></div>:null}
 </div>;
}

export function ReadingBookIncentive({book,active,refresh}:{book:ReadingBook;active:boolean;refresh:()=>Promise<void>}){
 const [reward,setReward]=useState<BookRewardState|null>(null),[open,setOpen]=useState(false);
 const inbox=useRewardInbox();
 useEffect(()=>{let alive=true;setReward(null);
  if(book.rewardHistoryOnly||!book.logCount)return;
  accountRequest(`reading/books/${book.id}/reward`,undefined,"GET").then(value=>{if(alive)setReward(value);}).catch(()=>{});
  return()=>{alive=false;};
 },[book.id,book.revision,book.logCount,book.finished,inbox.data]);
 if(!reward||reward.bookId!==book.id||reward.rewardExcluded||!reward.enabled||reward.points<=0)return null;
 const ready=reward.eligible,reviewNeeded=reward.reason==="打星并写下读后感，即可领取";
 if(book.finished&&!reward.claimed&&!ready&&!reviewNeeded&&!open)return null;
 return <>
  {reward.claimed?<div className={styles.bookEarned}><Check size={15} aria-hidden="true"/>读完奖励已领取</div>:book.finished?<button type="button" className={styles.bookAction} onClick={()=>setOpen(true)}><Gift size={16} aria-hidden="true"/><span>{ready?"领取读完奖励":"评价后可领"}</span><RewardAmount value={reward.points}/><ChevronRight size={15} aria-hidden="true"/></button>:<div className={styles.bookHint}><Gift size={16} aria-hidden="true"/><span>读完整本书并评价，可领</span><RewardAmount value={reward.points}/></div>}
  {open&&<ReadingCheckinDialog title={book.title} backText="返回阅读" onBack={()=>setOpen(false)}><BookReviewReward book={book} active={active&&open} refresh={refresh}/></ReadingCheckinDialog>}
 </>;
}
