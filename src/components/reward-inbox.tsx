"use client";
import {useEffect,useState} from "react";
import {Gift,ChevronRight} from "lucide-react";
import type {ReadingBook} from "@/domain/reading";
import {useRewardInbox} from "./reward-inbox-context";
import {ReadingCheckinDialog} from "./reading-checkin-dialog";
import {BookReviewReward} from "./reading-achievements";
import styles from "./reward-inbox.module.css";
export function RewardInboxBanner({books,refresh}:{books:ReadingBook[];refresh:()=>Promise<void>}){
 const inbox=useRewardInbox(),[bookId,setBookId]=useState<string|null>(null);
 useEffect(()=>{if(inbox.selection?.kind==="book")setBookId(inbox.selection.bookId??null);},[inbox.selection]);
 const data=inbox.data,book=books.find(b=>b.id===bookId);
 if(!data?.items.length&&!inbox.error)return null;
 return <><section className={`${styles.banner} ${!data?.count?styles.reviewOnly:""}`} aria-label="待领取奖励">
 <div className={styles.heading}><Gift size={32}/><div><strong>{data?.count?`有 ${data.count} 项奖励待领取`:data?.items.length?"读完了，留下一点感想吧":"奖励状态待更新"}</strong><p>{data?.count?`可以领取 ${data.points} 个小脚步，看看这次的收获！`:data?.items.length?"完成评分与读后感后，就能领取读完奖励。":"刷新后查看是否有奖励可以领取。"}</p></div></div>
 {inbox.error&&<p role="alert">{inbox.error}<button className="text-button" onClick={()=>void inbox.refresh()}>刷新奖励</button></p>}
 <div className={styles.list}>{data?.items.map(item=><button key={item.id} className={styles.entry} onClick={()=>inbox.open(item)}><span><b>{item.title}</b><small>{item.status==="claimable"?"已达标 · 去领取":"完成书评后可领取"}{item.day?` · ${item.day.slice(5).replace("-","/")}`:""}</small></span><strong>+{item.points} 小脚步</strong><ChevronRight size={18}/></button>)}</div>
 </section>{book&&<ReadingCheckinDialog title={book.title} backText="返回成长" onBack={()=>{setBookId(null);inbox.dismiss();}}><BookReviewReward book={book} active refresh={refresh}/></ReadingCheckinDialog>}</>;
}
