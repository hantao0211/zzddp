import {z} from "zod";
import {DaySchema} from "./calendar";
import type {RecapPeriod} from "./growth-recap";

export const ReadingAchievementRulesSchema=z.object({
 enabled:z.boolean().default(true),minutesPerDay:z.number().int().min(1).max(720).default(20),
 weekly:z.object({minutes:z.number().int().min(1).max(10080).optional(),days:z.number().int().min(1).max(7),points:z.number().int().min(0).max(1000)}).default({days:7,points:2}),
 monthly:z.object({minutes:z.number().int().min(1).max(44640).optional(),days:z.number().int().min(1).max(28),points:z.number().int().min(0).max(1000)}).default({days:21,points:20}),
 term:z.array(z.object({minutes:z.number().int().min(1).max(300000).optional(),days:z.number().int().min(1).max(100),claimTarget:z.number().int().min(1).max(100).optional(),points:z.number().int().min(1).max(1000)})).max(10)
  .default([{days:15,points:5},{days:30,points:15},{days:50,claimTarget:60,points:20},{days:75,claimTarget:80,points:25},{days:100,points:30}]),
 pagesPerPoint:z.number().int().min(1).max(10000).default(100),
 pace:z.object({baselineSeconds:z.number().positive(),minSeconds:z.number().nonnegative(),maxSeconds:z.number().positive()})
  .default({baselineSeconds:60,minSeconds:30,maxSeconds:120})
}).strict().refine(r=>r.pace.minSeconds<r.pace.baselineSeconds&&r.pace.baselineSeconds<r.pace.maxSeconds&&new Set(r.term.map(t=>t.days)).size===r.term.length&&new Set(r.term.map(t=>t.claimTarget??t.days)).size===r.term.length&&r.term.every((t,i)=>!i||(t.minutes??t.days*r.minutesPerDay)>(r.term[i-1].minutes??r.term[i-1].days*r.minutesPerDay)),{message:"速度范围须满足下限 < 基准 < 上限；学期目标分钟须逐档递增且档位不能重复。"});
export type ReadingAchievementRules=z.infer<typeof ReadingAchievementRulesSchema>;
export type ReadingPace={status:"normal"|"pending"|"verified";reason:"fast"|"slow"|"invalid"|null;pages:number;secondsPerPage:number|null;baselineSeconds:number;minSeconds:number;maxSeconds:number};
export function readingPace(startPage:number,endPage:number,minutes:number,rules:ReadingAchievementRules["pace"],verified=false):ReadingPace {
 const pages=endPage-startPage+1;
 const valid=Number.isSafeInteger(startPage)&&startPage>0&&Number.isSafeInteger(endPage)&&pages>0&&Number.isFinite(minutes)&&minutes>0;
 const secondsPerPage=valid?minutes*60/pages:null;
 const reason=!valid?"invalid":minutes*60<=pages*rules.minSeconds?"fast":minutes*60>=pages*rules.maxSeconds?"slow":null;
 return{status:reason?(verified?"verified":"pending"):"normal",reason,pages:valid?pages:0,secondsPerPage,...rules};
}
export const ReadingPaceVerifySchema=z.object({version:z.number().int().positive(),note:z.string().trim().min(1).max(300)}).strict();
export const BookReviewInputSchema=z.object({revision:z.number().int().nonnegative(),rating:z.number().min(.5).max(5).multipleOf(.5),reflection:z.string().trim().min(1).max(3000)}).strict();
export type BookReview={revision:number;rating:number;reflection:string;updatedAt:string};
export type ReadingAchievement={key:string;title:string;target:number;targetMinutes:number;progress:number;points:number;claimed:boolean;claimedAt:string|null;eligible:boolean};
export type ReadingAchievementState={period:RecapPeriod;start:string;end:string;minutesPerDay:number;days:number;minutes:number;pendingLogs:number;enabled:boolean;items:ReadingAchievement[]};
export type BookRewardState={bookId:string;rewardExcluded:boolean;review:BookReview|null;points:number;pagesPerPoint:number;claimed:boolean;claimedAt:string|null;eligible:boolean;reason:string;pendingLogs:number;enabled:boolean};
export type ReadingRewardReceipt={pointsAdded:number;points:number;alreadyClaimed:boolean;balance:number;claimedAt:string};
export const ReadingAchievementQuerySchema=z.object({period:z.enum(["week","month","term"]),day:DaySchema}).strict();
export const ReadingAchievementClaimSchema=ReadingAchievementQuerySchema.extend({target:z.number().int().min(1).max(100)}).strict();
