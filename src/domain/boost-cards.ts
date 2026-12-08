import {z} from "zod";

export const BoostRulesSchema=z.object({enabled:z.boolean(),readingDays:z.number().int().min(2).max(365),hours:z.number().int().min(1).max(24)}).strict();
export type BoostRules=z.infer<typeof BoostRulesSchema>;
export type BoostCard={source?:"reading"|"practice";id:string;earnedOn:string;hours:number;activatedAt:string|null;expiresAt:string|null};
export type BoostState={rules:BoostRules|null;serverNow:string;available:number;active:BoostCard|null;cards:BoostCard[]};
/** An internal, server-derived completion time, never an HTTP request parameter. */
export type AwardTiming={completedAt:number;backfilled?:boolean};
