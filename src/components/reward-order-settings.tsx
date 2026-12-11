"use client";
import {useState} from "react";
import {ArrowUp,ArrowDown,ListOrdered,Save} from "lucide-react";
import type {Reward} from "@/domain/reading";
import {accountRequest} from "./account-login";
import styles from "./reward-order-settings.module.css";
type Order={revision:string;items:Pick<Reward,"id"|"title"|"active"|"expiresOn">[]};
export function RewardOrderSettings({refresh}:{refresh:(message:string)=>Promise<void>}){
 const [saved,setSaved]=useState<Order|null>(null),[items,setItems]=useState<Order["items"]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const dirty=!!saved&&items.some((item,i)=>item.id!==saved.items[i]?.id);
 async function load(){if(busy)return;setBusy(true);setError("");setNotice("");try{const data:Order=await accountRequest("reading/reward-order",undefined,"GET");setSaved(data);setItems(data.items);}catch(e){setError(e instanceof Error?e.message:"排序暂未加载，请重试。");}finally{setBusy(false);}}
 function move(index:number,delta:number){setItems(old=>{const next=[...old];[next[index],next[index+delta]]=[next[index+delta],next[index]];return next;});setNotice("");}
 async function save(){if(!saved||busy)return;setBusy(true);setError("");try{const data:Order=await accountRequest("reading/reward-order",{revision:saved.revision,ids:items.map(item=>item.id)},"PATCH");setSaved(data);setItems(data.items);setNotice("顺序已保存，商城卡片和列表都会按此排列。");try{await refresh("商品顺序已更新。");}catch{setNotice("顺序已保存，页面暂未刷新，请稍后刷新查看。");}}catch(e){setError(e instanceof Error?e.message:"排序未保存，请重试。");}finally{setBusy(false);}}
 return <details className={styles.panel} onToggle={e=>{if(e.currentTarget.open&&!saved&&!busy)void load();}}><summary><ListOrdered size={18} aria-hidden="true"/>商品排序</summary>
  <p className={styles.hint}>用箭头调整先后，保存后生效。新商品放在末尾，已下架商品保留位置。</p>
  {saved?<><ol className={styles.list}>{items.map((item,index)=><li key={item.id}><span className={styles.number}>{index+1}</span><span className={styles.title}>{item.title}{!item.active&&<small>已下架</small>}</span><div className={styles.actions}><button type="button" className="text-button" aria-label={`上移${item.title}`} disabled={busy||index===0} onClick={()=>move(index,-1)}><ArrowUp size={18}/></button><button type="button" className="text-button" aria-label={`下移${item.title}`} disabled={busy||index===items.length-1} onClick={()=>move(index,1)}><ArrowDown size={18}/></button></div></li>)}</ol>
   {!items.length&&<p>还没有商品，先添加一项奖励吧。</p>}
   <div className={styles.footer}><button className="button primary compact" type="button" disabled={!dirty||busy} onClick={()=>void save()}><Save size={16}/>{busy?"正在保存…":"保存顺序"}</button><button type="button" className="text-button" disabled={!dirty||busy} onClick={()=>{setItems(saved.items);setError("");setNotice("");}}>取消调整</button></div>
  </>:busy&&<p role="status">正在加载商品顺序…</p>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert" className="form-error">{error} <button type="button" className="text-button" disabled={busy} onClick={()=>void load()}>重新加载排序</button></p>}
 </details>;
}
