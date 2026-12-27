import {completedAt} from "../../domain/reward-timer";
import {z} from "zod";
import type {ReadingStore} from "./store";
import type {ReadingLedgerPage,LedgerEntry,RedemptionReceipt} from "../../domain/reading-ledger";
const Query=z.object({page:z.number().int().min(1).max(1000000),anchor:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional()}).strict();
/** Pin the first row while paging, so newly credited rewards cannot shift old pages. */
export function readingLedgerPage(store:ReadingStore,value:unknown):ReadingLedgerPage{
 const q=Query.parse(value);return store.transaction(()=>{
  const latest=Number(store.db.prepare("SELECT COALESCE(MAX(rowid),0) n FROM ledger").get()!.n),anchor=Math.min(q.anchor??latest,latest),pageSize=10;
  const total=Number(store.db.prepare("SELECT COUNT(*) n FROM ledger WHERE rowid<=?").get(anchor)!.n),pages=Math.max(1,Math.ceil(total/pageSize)),page=Math.min(q.page,pages);
  // Link by the original event key even when the two entries are on different pages.
  // Do not expose internal keys or operator identities.
  const rows=store.db.prepare(`SELECT l.id,l.date,l.points,l.label,l.kind,l.created_at AS createdAt,
    r.id AS orderId,r.reward_title AS title,r.status,r.created_at AS appliedAt,r.updated_at AS updatedAt,
    f.created_at AS refundedAt,f.points AS refundedPoints,
    CASE WHEN f.id IS NOT NULL THEN EXISTS(SELECT 1 FROM audit a WHERE a.action='reward:duplicate-finish-reversed' AND a.target=r.id) END AS corrected
    FROM ledger l
    LEFT JOIN redemptions r ON l.kind IN ('redeem','refund') AND r.id=substr(l.event_key,8)
      AND l.event_key=l.kind||':'||r.id
    LEFT JOIN ledger f ON f.event_key='refund:'||r.id
    WHERE l.rowid<=? ORDER BY l.rowid DESC LIMIT ? OFFSET ?`).all(anchor,pageSize,(page-1)*pageSize);
  const items=rows.map(({orderId,title,status,appliedAt,updatedAt,refundedAt,refundedPoints,corrected,...entry})=>{
   const item={...entry,label:String(entry.label).replaceAll("积分","小脚步")} as LedgerEntry;
   if(orderId){
    const timer=store.shop.timers.view(String(orderId));
    const finishedAt=completedAt({timer,updatedAt:String(updatedAt)},store.now());
    item.receipt={title:String(title),status:status as RedemptionReceipt["status"],appliedAt:String(appliedAt),
     ...(refundedAt?{refundedAt:String(refundedAt),refundedPoints:Number(refundedPoints)}:{}),
     ...(corrected?{duplicateCorrection:true}:{}),
     ...(timer?{timerState:timer.state,finishedByParent:timer.finishedByParent}:{}),
     ...(finishedAt?{finishedAt}:{})};
   }
   return item;
  });
  return{items,page,pageSize,pages,total,anchor};
 });
}
