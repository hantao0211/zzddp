import { z } from "zod";
import { DaySchema } from "./calendar";

export const DEFAULT_OFFER_DAYS = 45;
const ShoppingTiersSchema = z.object({
  widthCents: z.number().int().min(1).max(10000000),
  steps: z.array(z.number().int().min(1).max(100000)).min(2).max(20)
    .refine(values => values.every((v,i) => !i || v > values[i-1]), "各档小脚步需要逐档增加"),
}).strict();
export type ShoppingTiers = z.infer<typeof ShoppingTiersSchema>;
export const OfferFields = {
  tiers: ShoppingTiersSchema.optional(),
  durationMinutes: z.number().int().min(1).max(1440).nullable().optional(),
  offerDays: z.number().int().min(1).max(366).default(DEFAULT_OFFER_DAYS),
  useDays: z.number().int().min(1).max(366).default(45),
  ongoing: z.boolean().default(false),
  monthlyFreeCount: z.number().int().min(0).max(100).default(0),
  kind: z.enum(["fixed", "shopping"]).default("fixed"),
  valueCents: z.number().int().min(1).max(10000000).nullable().default(null),
  rateCents: z.number().int().min(1).max(100000).default(200),
  monthlyBudgetCents: z.number().int().min(1).max(10000000).nullable().default(null),
  monthLimit: z.number().int().min(1).max(100).nullable().default(null),
  yearLimit: z.number().int().min(1).max(1000).nullable().default(null),
};
export const OfferPolicySchema = z.object(OfferFields).strict();
export type OfferPolicy = z.infer<typeof OfferPolicySchema>;
export type RewardUsage = { monthCount:number; yearCount:number; monthCents:number; groupCents:number; remainingCents:number|null; monthFreeCount?:number };
export type RewardContract = OfferPolicy & { title:string; description:string; cost:number; expiresOn:string|null; startsOn:string; version:number; active:boolean; giftMonth?:string; changeReason?:string; changedAt?:string };
export const RedemptionInputSchema = z.object({repeatOf:z.string().min(1).max(80).optional(),id:z.string().uuid(),rewardId:z.string().uuid(),revision:z.string().regex(/^[a-f0-9]{64}$/).optional(),quote:z.string().regex(/^[a-f0-9]{64}$/).optional(),expectedCost:z.number().int().min(0).max(2000000).optional(),amountCents:z.number().int().min(1).max(10000000).optional()}).strict();
export type RedemptionInput = z.infer<typeof RedemptionInputSchema>;
export const addDays = (day:string,days:number) => new Date(Date.parse(day+"T00:00:00Z")+days*86400000).toISOString().slice(0,10);
export const monthEnd = (day:string) => new Date(Date.UTC(Number(day.slice(0,4)),Number(day.slice(5,7)),0)).toISOString().slice(0,10);
export function weekOf(day:string){const date=new Date(day+"T00:00:00Z");return addDays(day,-((date.getUTCDay()+6)%7));}
export const money = (cents:number) => (cents/100).toLocaleString("zh-CN",{maximumFractionDigits:2});
// Round the monthly total only once, even when a tier is split across several orders.
function shoppingTotal(cents:number,rate:number,tiers?:ShoppingTiers){
  if(!tiers)return Math.ceil(cents/rate);
  const {widthCents,steps}=tiers;
  if(cents>widthCents*steps.length || cents<0)throw new RangeError("购物金额超出计价范围");
  let total=0;
  for(const price of steps){
    if(cents<=widthCents)return total+Math.ceil(cents*price/widthCents);
    total+=price;
    cents-=widthCents;
  }
  return total;
}
export function shoppingCost(amount:number,previous:number,rate:number,tiers?:ShoppingTiers){
  return shoppingTotal(previous+amount,rate,tiers)-shoppingTotal(previous,rate,tiers);
}

export const ACTIVITY_KEYS = ["english-reading","housework","badminton","english-class"] as const;
const ActivityKeySchema = z.union([z.enum(ACTIVITY_KEYS), z.string().uuid()]);
export type ActivityKey = z.infer<typeof ActivityKeySchema>;
export const activityIconLabels = {
  book: "阅读", home: "家务", sport: "运动", screen: "网课",
  pencil: "书写", palette: "绘画", music: "音乐", sparkles: "星光",
} as const;
export type ActivityIconId = keyof typeof activityIconLabels;
const ActivityIconSchema = z.enum(Object.keys(activityIconLabels) as ActivityIconId[]);
export const ActivityRuleSchema=z.object({
 key:ActivityKeySchema,icon:ActivityIconSchema.optional(),weeklyMinutes:z.number().int().min(1).max(10080).optional(),
 title:z.string().trim().min(1).max(60),points:z.number().int().min(0).max(100),enabled:z.boolean(),
 frequency:z.enum(["daily","weekly","once"]).optional(),expiresAt:z.iso.datetime({offset:true}).optional(),
 description:z.string().trim().max(100).optional()
}).strict()
 .refine(r=>r.key!=="housework"||!r.frequency||r.frequency==="daily","家务每天合计一次")
 .refine(r=>!r.weeklyMinutes||r.frequency==="weekly","累计计时仅用于每周活动");
export type ActivityRule=z.infer<typeof ActivityRuleSchema>;
export const DEFAULT_ACTIVITY_RULES:ActivityRule[]=[
 {key:"english-reading",title:"英语课外阅读",points:1,enabled:true},
 {key:"housework",title:"家庭小帮手",points:1,enabled:true},
 {key:"badminton",title:"羽毛球课",points:5,enabled:true},
 {key:"english-class",title:"英语线上课",points:5,enabled:true},
];
export const ActivityRulesSchema=z.object({rules:z.array(ActivityRuleSchema)}).strict().refine(v=>new Set(v.rules.map(r=>r.key)).size===v.rules.length,"活动编号不能重复");
export const ActivityClaimSchema=z.object({id:z.string().uuid(),key:ActivityKeySchema,date:DaySchema,note:z.string().trim().max(300).default("")}).strict();
export type ActivityClaim={id:string;key:ActivityKey;title:string;points:number;date:string;period:string;note:string;status:"pending"|"approved"|"rejected";parentNote:string;createdAt:string;frequency?:"daily"|"weekly"|"once";expiresAt?:string};
export type WeeklyTimer = {
  key:ActivityKey; week:string; version:number; observedAt:number;
  goalMs:number; remainingMs:number; running:boolean;
};
export const ActivityTimerActionSchema=z.object({
  key:ActivityKeySchema,week:DaySchema,version:z.number().int().nonnegative(),
  action:z.enum(["start","pause"])
}).strict();
export type ActivityState={rules:ActivityRule[];timers?:WeeklyTimer[];claims:ActivityClaim[];startOn:string;onceClaims?:{key:ActivityKey;status:"pending"|"approved"}[]};
export const weeklyActivity=(rule:ActivityRule)=>rule.frequency ? rule.frequency==="weekly" : rule.key==="badminton"||rule.key==="english-class";
export const activityPeriod=(rule:ActivityRule,date:string)=>rule.frequency==="once"?"once":weeklyActivity(rule)?weekOf(date):date;
export const ActivityChangeSchema=z.object({before:ActivityRuleSchema.nullable(),after:ActivityRuleSchema.nullable()}).strict()
 .refine(v=>!!(v.before||v.after)&&(!v.before||!v.after||v.before.key===v.after.key),"请选择一项活动");

export const activityExpired=(rule:ActivityRule,now=Date.now())=>!!rule.expiresAt&&Date.parse(rule.expiresAt)<=now;
export function activityStatus(rule:ActivityRule,state:ActivityState,date:string,now=Date.now()):"available"|"pending"|"approved"|"expired" {
 const claim=rule.frequency==="once"?state.onceClaims?.find(c=>c.key===rule.key):undefined;
 const saved=claim??state.claims.find(c=>c.key===rule.key&&c.status!=="rejected"&&activityPeriod(rule,c.date)===activityPeriod(rule,date));
 return saved?.status==="approved"?"approved":saved?.status==="pending"?"pending":activityExpired(rule,now)?"expired":"available";
}
export const activityDeadlineInput=(value:string)=>new Date(Date.parse(value)+8*3600000).toISOString().slice(0,16);
export const activityDeadlineLabel=(rule:Pick<ActivityRule,"expiresAt">)=>rule.expiresAt?activityDeadlineInput(rule.expiresAt).replace("T"," ")+" 截止（北京时间）":"";
