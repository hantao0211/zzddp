import {z} from "zod";

export const RewardTimerActionSchema=z.object({
 requestId:z.string().uuid(),
 action:z.enum(["start","pause","resume","finish"]),
 version:z.number().int().min(0),
}).strict();
export type RewardTimerAction=z.infer<typeof RewardTimerActionSchema>;
export type RewardTimerView={
 state:"waiting"|"ready"|"running"|"paused"|"finished";
 durationMinutes:number;
 remainingMs:number;
 observedAt:string;
 endsAt:string|null;
 version:number;
 canControl:boolean;
 canFinish?:boolean;
 finishedByParent?:boolean;
};
/** Use a server-clock estimate from the latest response, never decrement a persisted counter in the browser. */
export function rewardTimerRemaining(timer:RewardTimerView,now:number){
 return timer.state==="running"&&timer.endsAt?Math.max(0,Math.min(timer.remainingMs,Date.parse(timer.endsAt)-now)):timer.remainingMs;
}
export function timerClock(ms:number){
 const seconds=Math.max(0,Math.ceil(ms/1000)),h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60),s=seconds%60;
 return (h?h+":"+String(m).padStart(2,"0"):String(m).padStart(2,"0"))+":"+String(s).padStart(2,"0");
}
export function rewardTimerLabel(timer:RewardTimerView,now:number){
 const left=rewardTimerRemaining(timer,now);
 if(timer.finishedByParent)return `已用满 ${timer.durationMinutes} 分钟`;
 return timer.state==="waiting"?"等待家长批准":timer.state==="ready"?`待使用 · ${timer.durationMinutes}分钟`:timer.state==="finished"||left<=0?"本次时间已用完":timer.state==="paused"?`已暂停 · 剩余 ${timerClock(left)}`:`使用中 · 剩余 ${timerClock(left)}`;
}

type TimedPurchase={id:string;rewardId?:string;timer?:RewardTimerView|null;updatedAt:string};
export function completedAt(r:Pick<TimedPurchase,"timer"|"updatedAt">,now:number){
 const timer=r.timer;
 if(!timer||rewardTimerRemaining(timer,now)>0)return null;
 return timer.finishedByParent?r.updatedAt:timer.endsAt;
}

// The feed is newest first. A previously issued confirmation cannot authorize
// a different purchase, or follow a countdown across a change of state.
export function repeatPurchase<T extends TimedPurchase>(records:T[],rewardId:string,now:number){
 const day=(ms:number)=>new Date(ms+8*3600000).toISOString().slice(0,10);
 for(const record of records){
  if(record.rewardId!==rewardId||!record.timer)continue;
  const end=completedAt(record,now);
  if(end&&day(Date.parse(end))!==day(now))continue;
  const state=end?"finished":record.timer.state;
  return {record,end,state,confirmation:record.id+":"+state};
 }
 return null;
}
