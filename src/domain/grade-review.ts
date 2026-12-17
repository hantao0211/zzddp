import { z } from "zod";
import type {GradingReading} from "./grading";

export const GradeReviewSchema = z.object({
  verdict: z.enum(["wrong", "correct", "record"]),
  original: z.string().trim().max(600),
  expected: z.string().trim().max(600),
  correction: z.string().trim().max(600),
  evidence: z.string().trim().min(1).max(600),
});
export type GradeReview = Omit<z.infer<typeof GradeReviewSchema>,"verdict"> & {
  verdict:z.infer<typeof GradeReviewSchema>["verdict"]|"blank"|"feedback";
  adoptedStage?:GradingReading["stage"];
  readingFingerprint?:string;
  familyRuleTrigger?: string;
  memoryNotice?: string;
};
export type GradePreview = GradeReview & { id: string; label: string; applied: boolean };
