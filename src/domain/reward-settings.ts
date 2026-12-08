import {z} from "zod";
const weekly=z.object({goal:z.number().int().min(1).max(10000),points:z.number().int().min(0).max(1000)}).strict();
export const PracticeRewardRulesSchema=z.object({
 dailyPoints:z.number().int().min(0).max(100).default(2),
 achievementsEnabled:z.boolean().default(true),
 completed:weekly.default({goal:20,points:2}),correct:weekly.default({goal:15,points:1}),
 boost:z.object({enabled:z.boolean(),days:z.number().int().min(2).max(365),hours:z.number().int().min(1).max(24)}).strict().default({enabled:true,days:5,hours:5}),
 repairEnabled:z.boolean().default(true)
}).strict();
export type PracticeRewardRules=z.infer<typeof PracticeRewardRulesSchema>;
