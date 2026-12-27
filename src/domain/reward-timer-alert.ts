import {rewardTimerRemaining,type RewardTimerView} from "./reward-timer";

type TimedItem={id:string;rewardTitle:string;timer?:RewardTimerView|null};
/** Only announce timers observed running in this page session, never old history. */
export class RewardTimerAlertTracker {
 private running=new Map<string,number>();
 accept(items:TimedItem[],now:number){
  const due:{id:string;title:string}[]=[];
  const present=new Set(items.map(r=>r.id));
  for(const id of this.running.keys())if(!present.has(id))this.running.delete(id);
  for(const item of items){
   const t=item.timer,previous=this.running.get(item.id);
   if(!t||t.finishedByParent||!["running","finished"].includes(t.state)){this.running.delete(item.id);continue;}
   const end=t.endsAt?Date.parse(t.endsAt):NaN;
   const ended=t.state==="finished"||rewardTimerRemaining(t,now)<=0;
   if(ended){
    // A freshly confirmed finished state is authoritative (even if another device ended it).
    if(previous!==undefined)due.push({id:item.id,title:item.rewardTitle});
    this.running.delete(item.id);
   }else if(Number.isFinite(end))this.running.set(item.id,end);
  }
  return due;
 }
 nextDeadline(){return Math.min(Infinity,...this.running.values());}
}
