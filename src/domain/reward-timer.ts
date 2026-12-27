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
