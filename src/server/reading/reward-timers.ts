import type {ReadingStore} from "./store";
import {isParent,type Viewer} from "../../domain/accounts";
import type {Redemption} from "../../domain/reading";
import {RewardTimerActionSchema,type RewardTimerView} from "../../domain/reward-timer";
import {HomeworkError} from "../homework/store";

type Row={redemption_id:string;total_ms:number;remaining_ms:number;running_since:string|null;version:number};
type Purchase={id:string;actor:string;status:Redemption["status"];data:string|null};
export class RewardTimers{
 constructor(private store:ReadingStore){store.db.exec(`
 CREATE TABLE IF NOT EXISTS reward_use_timers(redemption_id TEXT PRIMARY KEY,total_ms INTEGER NOT NULL,remaining_ms INTEGER NOT NULL,running_since TEXT,version INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS reward_use_timer_actions(request_id TEXT PRIMARY KEY,redemption_id TEXT NOT NULL,actor_id TEXT NOT NULL,action TEXT NOT NULL,version INTEGER NOT NULL,created_at TEXT NOT NULL);
 `);}
 private purchase(id:string){return this.store.db.prepare("SELECT r.id,r.actor,r.status,c.data FROM redemptions r LEFT JOIN redemption_contracts c ON c.redemption_id=r.id WHERE r.id=?").get(id) as Purchase|undefined;}
 private row(id:string){return this.store.db.prepare("SELECT * FROM reward_use_timers WHERE redemption_id=?").get(id) as Row|undefined;}
 view(id:string,viewer?:Viewer):RewardTimerView|null{
  const p=this.purchase(id);if(!p||!p.data||p.status==="expired"||p.status==="rejected")return null;
  const minutes=JSON.parse(p.data).durationMinutes as number|undefined;
  if(!Number.isInteger(minutes)||!minutes||minutes<1)return null;
  const r=this.row(id),now=this.store.now(),canControl=!!viewer&&(isParent(viewer)||viewer.id===p.actor);
  // Previously fulfilled purchases are history, never invent a fresh timer for them.
  if(!r&&p.status==="fulfilled")return null;
  const endsAt=r?.running_since?new Date(Date.parse(r.running_since)+r.remaining_ms).toISOString():null;
  const remainingMs=r?Math.max(0,Math.min(r.remaining_ms,r.remaining_ms-(r.running_since?Math.max(0,now-Date.parse(r.running_since)):0))):minutes*60000;
  return {state:!r?p.status==="pending"?"waiting":"ready":remainingMs===0?"finished":r.running_since?"running":"paused",durationMinutes:minutes,remainingMs,observedAt:new Date(now).toISOString(),endsAt,version:r?.version??0,canControl,
    ...(isParent(viewer)&&remainingMs>0?{canFinish:true}:{}),
    ...(r?.remaining_ms===0&&!r.running_since?{finishedByParent:true}:{})};
 }
 change(id:string,value:unknown,viewer:Viewer){
  const input=RewardTimerActionSchema.parse(value),s=this.store;
  if(input.action==="finish"&&!isParent(viewer))throw new HomeworkError(403,"只有家长可以补记已用满。");
  s.shop.expire();
  return s.transaction(()=>{
   const p=this.purchase(id);if(!p)throw new HomeworkError(404,"兑换记录不存在。");
   if(!isParent(viewer)&&p.actor!==viewer.id)throw new HomeworkError(403,"只能操作自己的兑换计时，请家长处理其他兑换。");
   const previous=s.db.prepare("SELECT * FROM reward_use_timer_actions WHERE request_id=?").get(input.requestId) as {redemption_id:string;actor_id:string;action:string;version:number}|undefined;
   if(previous){if(previous.redemption_id!==id||previous.actor_id!==viewer.id||previous.action!==input.action||previous.version!==input.version)throw new HomeworkError(409,"计时请求与原操作不一致，请刷新后重试。");return{timer:this.view(id,viewer)};}
   const current=this.view(id,viewer);if(!current)throw new HomeworkError(409,"这笔兑换不能开始计时，请查看原约定与当前状态。");
   if(current.version!==input.version)throw new HomeworkError(409,"计时状态已在其他页面更新，请刷新后操作。");
   const row=this.row(id),now=s.time();
   if(input.action==="finish"){
    if(!current.canFinish||current.state==="finished")throw new HomeworkError(409,"本次时间已用完。");
    if(p.status==="pending")s.shop.approveWithin(id,viewer.id);
    // Record the whole entitlement as consumed, without inventing a start time.
    if(row){
     s.db.prepare("UPDATE reward_use_timers SET remaining_ms=0,running_since=NULL,version=version+1 WHERE redemption_id=?").run(id);
    }else{
     s.db.prepare("INSERT INTO reward_use_timers VALUES(?,?,0,NULL,1)").run(id,current.durationMinutes*60000);
    }
    s.db.prepare("UPDATE redemptions SET status='fulfilled',updated_at=? WHERE id=?").run(now,id);
   }else if(input.action==="start"){
    if(p.status!=="approved"||row)throw new HomeworkError(409,"需要家长先批准，且每笔兑换只能开始一次。");
    s.db.prepare("INSERT INTO reward_use_timers VALUES(?,?,?,?,1)").run(id,current.remainingMs,current.remainingMs,now);
    // The time entitlement has been delivered. Existing cancellation/expiry must never refund used time.
    s.db.prepare("UPDATE redemptions SET status='fulfilled',updated_at=? WHERE id=?").run(now,id);
   }else{
    if(!row||p.status!=="fulfilled"||current.state==="finished")throw new HomeworkError(409,"本次计时尚未开始或时间已用完。");
    if(input.action==="pause"&&current.state!=="running"||input.action==="resume"&&current.state!=="paused")throw new HomeworkError(409,"计时状态已变化，请刷新后操作。");
    s.db.prepare("UPDATE reward_use_timers SET remaining_ms=?,running_since=?,version=version+1 WHERE redemption_id=?").run(current.remainingMs,input.action==="resume"?now:null,id);
    s.db.prepare("UPDATE redemptions SET updated_at=? WHERE id=?").run(now,id);
   }
   s.db.prepare("INSERT INTO reward_use_timer_actions VALUES(?,?,?,?,?,?)").run(input.requestId,id,viewer.id,input.action,input.version,now);
   s.audit(viewer.id,"reward-timer:"+input.action,id);return{timer:this.view(id,viewer)};
  });
 }
}
