import {z} from "zod";
import {DaySchema} from "./calendar";
export const PracticeAchievementQuerySchema=z.object({day:DaySchema}).strict();
export const PracticeAchievementClaimSchema=PracticeAchievementQuerySchema.extend({target:z.enum(["completed","correct"])}).strict();
export type PracticeAchievementTarget="completed"|"correct";
export type PracticeAchievementItem={target:PracticeAchievementTarget;title:string;goal:number;progress:number;points:number;claimed:boolean;eligible:boolean};
export type PracticeAchievementState={enabled?:boolean;unit?:"tasks";start:string;end:string;completed:number;correct:number;items:PracticeAchievementItem[]};
