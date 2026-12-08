import {recapRange} from "../../domain/growth-recap";
import type {RewardInbox,RewardDestination} from "../../domain/reward-inbox";
import type {PracticeStore} from "./store";
export function rewardInbox(store:PracticeStore):RewardInbox{
 const reading=store.reading,today=store.today(),items:RewardDestination[]=[];
 const dates=reading.db.prepare("SELECT DISTINCT date FROM active_reading_logs WHERE date<=? ORDER BY date").all(today).map(r=>String(r.date));
 for(const period of ["week","month","term"] as const){
  const periods=new Map(dates.map(day=>{const range=recapRange(period,day);return[range.start,range.end<today?range.end:today];}));
  for(const day of periods.values()){
   const state=reading.achievements.period(period,day),visible=period==="term"?state.items.filter(i=>!i.claimed).sort((a,b)=>a.targetMinutes-b.targetMinutes).slice(0,1):state.items;
   for(const item of visible.filter(i=>i.eligible))items.push({id:item.key,kind:"reading",title:item.title,points:item.points,period,day,status:"claimable"});
  }
 }
 for(const state of store.achievements.available()){
  const item=state.items.find(i=>!i.claimed&&i.points>0);if(item?.eligible)items.push({id:`practice:${state.start}:${item.target}`,kind:"practice",title:item.title,points:item.points,period:"week",day:state.end<today?state.end:today,status:"claimable"});
 }
 for(const row of reading.db.prepare("SELECT id FROM books").all()){
  const book=reading.book(String(row.id));if(book.rewardHistoryOnly||!book.finished)continue;
  const reward=reading.achievements.book(book.id);if(reward.rewardExcluded||reward.claimed||reward.points<=0)continue;
  if(reward.eligible||reward.reason==="打星并写下读后感，即可领取")items.push({id:"book:"+book.id,kind:"book",bookId:book.id,title:`读完《${book.title}》`,points:reward.points,status:reward.eligible?"claimable":"needsReview"});
 }
 const ready=items.filter(i=>i.status==="claimable");return{count:ready.length,points:ready.reduce((sum,i)=>sum+i.points,0),items:items.sort((a,b)=>Number(a.status!=="claimable")-Number(b.status!=="claimable")||(a.day??today).localeCompare(b.day??today))};
}
