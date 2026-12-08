import { z } from "zod";
import { DaySchema } from "./calendar";

export const DeadlineTierSchema = z.object({
  dayOffset: z.number().int().min(0).max(60),
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  points: z.number().int().min(1).max(100),
}).strict();
export const HomeworkDeadlineRuleSchema = z.object({
  id: z.string().uuid(), name: z.string().trim().min(1).max(60), enabled: z.boolean(),
  kind: z.enum(["weekly", "dates"]), weekday: z.number().int().min(0).max(6),
  startsOn: DaySchema, endsOn: DaySchema.nullable(),
  tiers: z.array(DeadlineTierSchema).min(1).max(5),
}).strict().superRefine((r, ctx) => {
  if (r.endsOn && r.endsOn < r.startsOn || r.kind === "dates" && !r.endsOn)
    ctx.addIssue({code:"custom",message:"指定日期须填写有效的起止日期。"});
  r.tiers.forEach((t,i) => {
    const last=r.tiers[i-1];
    if(last && (last.dayOffset*1440+minutes(last.time)>=t.dayOffset*1440+minutes(t.time) || last.points<t.points))
      ctx.addIssue({code:"custom",message:"截止时间须依次推后，较晚完成的奖励不能更高。"});
  });
});
export const HomeworkDeadlineSettingsSchema = z.object({
  revision: z.number().int().min(0), rules: z.array(HomeworkDeadlineRuleSchema).max(20),
}).strict().superRefine(({rules},ctx)=>{
  if(new Set(rules.map(r=>r.id)).size!==rules.length)ctx.addIssue({code:"custom",message:"规则编号不能重复。"});
  const active=rules.filter(r=>r.enabled);
  for(let i=0;i<active.length;i++)for(const b of active.slice(i+1)){
    const a=active[i];
    if(a.kind!==b.kind || a.kind==="weekly"&&a.weekday!==b.weekday)continue;
    if(a.startsOn<=(b.endsOn??"2099-12-31")&&b.startsOn<=(a.endsOn??"2099-12-31"))
      ctx.addIssue({code:"custom",message:"同类规则的适用日期有重叠，请调整日期或暂停其中一条。"});
  }
});
export type HomeworkDeadlineRule=z.infer<typeof HomeworkDeadlineRuleSchema>;
export type HomeworkDeadlineSettings=z.infer<typeof HomeworkDeadlineSettingsSchema>;
export type DeadlineSettingsView=HomeworkDeadlineSettings & {effectiveOn:string|null;today:string};
export type HomeworkDeadlineStatus={name:string;state:"open"|"waiting"|"earned"|"expired"|"unknown";points:number;deadline:string|null;completedAt?:string;tiers:{deadline:string;points:number}[]};
function minutes(time:string){const [h,m]=time.split(":").map(Number);return h*60+m;}
export function deadlineDay(date:string,offset:number){return new Date(Date.parse(date+"T00:00:00Z")+offset*86400000).toISOString().slice(0,10);}
export function deadlineTiers(date:string,rule:HomeworkDeadlineRule){return rule.tiers.map(t=>({points:t.points,deadline:deadlineDay(date,t.dayOffset)+"T"+t.time+":00+08:00"}));}
export function deadlineRule(date:string,rules:HomeworkDeadlineRule[]){
  const matches=rules.filter(r=>r.enabled&&date>=r.startsOn&&(!r.endsOn||date<=r.endsOn)&&(r.kind==="dates"||new Date(date+"T00:00:00Z").getUTCDay()===r.weekday));
  return matches.find(r=>r.kind==="dates")??matches[0];
}
export function deadlineMatch(date:string,rule:HomeworkDeadlineRule,completedAt:number){
  if(!Number.isSafeInteger(completedAt)||completedAt<Date.parse(date+"T00:00:00+08:00"))return undefined;
  return deadlineTiers(date,rule).find(t=>completedAt<Date.parse(t.deadline));
}
