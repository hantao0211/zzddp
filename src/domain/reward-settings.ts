import {z} from "zod";
const weekly=z.object({goal:z.number().int().min(1).max(10000),points:z.number().int().min(0).max(1000)}).strict();
export const PracticeRewardRulesSchema=z.object({
 firstPoints:z.number().int().min(0).max(100).default(2),
 laterPoints:z.number().int().min(0).max(100).default(1),
 dailyPoints:z.number().int().min(0).max(100).default(5),
 achievementsEnabled:z.boolean().default(true),
 // Legacy question thresholds remain readable; new rewards use completed practice sheets.
 weeklyTasks:z.object({first:weekly.default({goal:5,points:2}),second:weekly.default({goal:10,points:5})}).strict().default({first:{goal:5,points:2},second:{goal:10,points:5}}).refine(v=>v.second.goal>v.first.goal,{message:"第二档完成份数必须大于第一档",path:["second","goal"]}),
 completed:weekly.default({goal:20,points:2}),correct:weekly.default({goal:15,points:1}),
 boost:z.object({enabled:z.boolean(),days:z.number().int().min(2).max(365),hours:z.number().int().min(1).max(24)}).strict().default({enabled:true,days:5,hours:5}),
 repairEnabled:z.boolean().default(true)
}).strict();
export type PracticeRewardRules=z.infer<typeof PracticeRewardRulesSchema>;
