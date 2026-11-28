import { z } from "zod";

export const reviewModels = ["gpt-6.1-terra", "gpt-6-luna", "gpt-6.1-sol"] as const;
export const ModelPolicySchema = z.object({
  dailyModel: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/),
  reviewModel: z.enum(reviewModels),
  monthlyUsd: z.number().min(0).max(1000).multipleOf(0.01),
  dailyQuestions: z.number().int().min(0).max(100),
}).strict();
export type ModelPolicy = z.infer<typeof ModelPolicySchema>;
export type ReviewEntry = {
  day: string; title: string; reason: string; model: string; status: string; amount: number; estimate: number | null; outcome: string;
};
export type ModelOverview = {
  policy: ModelPolicy; usedUsd: number; today: number; recent: ReviewEntry[]; configured: boolean;
};
