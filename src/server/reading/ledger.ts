import {z} from "zod";
import type {ReadingStore} from "./store";
import type {ReadingLedgerPage,LedgerEntry} from "../../domain/reading-ledger";
const Query=z.object({page:z.number().int().min(1).max(1000000),anchor:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional()}).strict();
/** Pin the first row while paging, so newly credited rewards cannot shift old pages. */
export function readingLedgerPage(store:ReadingStore,value:unknown):ReadingLedgerPage{
 const q=Query.parse(value);return store.transaction(()=>{
  const latest=Number(store.db.prepare("SELECT COALESCE(MAX(rowid),0) n FROM ledger").get()!.n),anchor=Math.min(q.anchor??latest,latest),pageSize=10;
  const total=Number(store.db.prepare("SELECT COUNT(*) n FROM ledger WHERE rowid<=?").get(anchor)!.n),pages=Math.max(1,Math.ceil(total/pageSize)),page=Math.min(q.page,pages);
  const rows=store.db.prepare("SELECT id,date,points,label,kind FROM ledger WHERE rowid<=? ORDER BY rowid DESC LIMIT ? OFFSET ?").all(anchor,pageSize,(page-1)*pageSize) as LedgerEntry[];
  return{items:rows.map(r=>({...r,label:r.label.replaceAll("积分","小脚步")})),page,pageSize,pages,total,anchor};
 });
}
