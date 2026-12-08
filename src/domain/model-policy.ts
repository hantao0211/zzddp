import type { GradedQuestion, GradingReading } from "./grading";
import { z } from "zod";

export const reviewModels = ["gpt-6.1-terra", "gpt-6-luna", "gpt-6.1-sol"] as const;
export const ModelPolicySchema = z.object({
  dailyProvider: z.enum(["deepseek", "openai"]).optional(),
  dailyModel: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/),
  reviewProvider: z.enum(["deepseek", "openai"]).optional(),
  reviewModel: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/),
  retryModel: z.enum(reviewModels).optional(),
  monthlyUsd: z.number().min(0).max(1000).multipleOf(0.01),
  retryFailedTasks: z.boolean().optional(),
  dailyQuestions: z.number().int().min(0).max(100),
}).strict().superRefine((policy,ctx) => {
  if ((policy.reviewProvider ?? "openai") === "openai" && !reviewModels.includes(policy.reviewModel as typeof reviewModels[number]))
    ctx.addIssue({code:"custom",path:["reviewModel"],message:"请选择支持的 OpenAI 复核模型。"});
  if (policy.dailyProvider === "openai" && !reviewModels.includes(policy.dailyModel as typeof reviewModels[number]))
    ctx.addIssue({code:"custom",path:["dailyModel"],message:"请选择支持的 OpenAI 日常模型。"});
});
export type ModelPolicy = z.infer<typeof ModelPolicySchema>;
export type ReviewEntry = {
  provider?: "deepseek" | "openai" | null;
  questionKey?: string | null; unavailableReason?: string | null; day: string; title: string; reason: string; model: string; status: string; amount: number; estimate: number | null; outcome: string;
};
export type ModelOverview = {
  budgetFallbackModel?: string; policy: ModelPolicy; usedUsd: number; today: number; recent: ReviewEntry[]; configured: boolean;
};
export type ReviewedQuestion = {
  date: string; subject: string; title: string; pageId: string; archived: boolean; unfinished?: boolean;
  question: GradedQuestion; readings: GradingReading[];
};

export function retryModelFor(policy: ModelPolicy): typeof reviewModels[number] {
  return (policy.reviewProvider ?? "openai") === "openai" ? policy.reviewModel as typeof reviewModels[number] : policy.retryModel ?? "gpt-6.1-terra";
}
