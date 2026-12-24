import { helpText, HELP_MESSAGE } from "./homework-help";
import { isMemoTrackingPart } from "./memo-assignment";
import { z } from "zod";
import { taskSubmission } from "./task-submission";
import { EvidenceSchema } from "./ai-contracts";
import { isCorrectionSignTask, isReceiptTask, usesCorrectionInspection } from "./submission-policy";

export const WrittenPartSchema = z.object({
  label: z.string().min(1).max(200),
  status: z.enum(["answered", "blank", "unclear", "needs_help"]),
  evidence: EvidenceSchema,
}).strict();
export const WrittenRecheckSchema = z.object({ parts: z.array(WrittenPartSchema).min(1).max(160) }).strict();
export const WrittenInspectionSchema = z.object({
  scopeComplete: z.boolean(),
  reason: z.string().min(1).max(1500),
  parts: z.array(WrittenPartSchema).max(160),
}).strict();
export const WRITTEN_COMPLETION_VERSION = "written-v2" as const;
export const CORRECTION_COMPLETION_VERSION = "correction-v1" as const;
export const CorrectionCheckSchema = z.object({
  label:z.string().min(1).max(200),
  scope:z.enum(["required","excluded","unclear"]),
  exclusionLocation:z.enum(["question_number","question_text","explicit_requirement","none","unclear"]),
  scopeEvidence:z.string().max(300),
  original:z.enum(["answered","blank","unclear"]),
  mark:z.enum(["correct","wrong","none","unclear"]),
  originalEvidence:z.string().max(300),
  correction:z.enum(["present","missing","not_needed","unclear"]),
  correctionEvidence:z.string().max(300),
  correctionPage:EvidenceSchema.nullable(),
  evidence:EvidenceSchema,
}).strict();
export const CorrectionInspectionSchema=z.object({scopeComplete:z.boolean(),reason:z.string().min(1).max(1500),checks:z.array(CorrectionCheckSchema).max(160)}).strict();
export function correctionInspectionReason(parts:z.infer<typeof WrittenPartSchema>[],scopeComplete:boolean){
  if(!scopeComplete)return "本次订正范围尚未完整对应，需要核对相关照片。";
  if(parts.some(p=>p.status==="blank"))return "仍有本次要求的订正未见补写，具体题目见下方；不代表原题未作答。";
  if(parts.some(p=>p.status==="unclear"))return "部分原答、订正或取消范围仍待核对，具体位置见下方。";
  if(!parts.length)return "尚未定位到可核对的订正要求，请核对本次范围；暂不自动确认整项完成。";
  return "本次范围内已看到订正或原答无需订正；已核实取消的题已排除，不要求另起一行誊写。";
}
/** Facts are kept in the analysis cache. Only actual requirements become parts. */
export function normalizeCorrectionInspection(value:z.infer<typeof CorrectionInspectionSchema>):z.infer<typeof WrittenInspectionSchema>{
  const parts=value.checks.flatMap(check=>{
    if(check.scope==="excluded" && ["question_number","question_text","explicit_requirement"].includes(check.exclusionLocation) && check.scopeEvidence.trim())return [];
    let status:"answered"|"blank"|"unclear"="unclear";
    if(check.scope==="required"){
      if(check.mark==="correct"){
        if(check.original==="answered" && check.originalEvidence.trim())status="answered";
      }
      else if(check.correction==="present" && check.correctionEvidence.trim() && check.correctionPage)status="answered";
      else if(check.mark==="wrong" && check.original!=="unclear" && check.originalEvidence.trim() && check.correction==="missing")status="blank";
      else if(check.original==="answered" && check.originalEvidence.trim() && check.mark==="none" && check.correction==="not_needed")status="answered";
    }
    return [{label:check.label,status,evidence:check.evidence}];
  });
  return {scopeComplete:value.scopeComplete,reason:correctionInspectionReason(parts,value.scopeComplete),parts};
}
export function correctionCheckEvidence(checks:z.infer<typeof CorrectionCheckSchema>[]){return checks.flatMap(check=>[check.evidence,...(check.correctionPage?[check.correctionPage]:[])]);}
export function writtenInspectionVersion(task:{title?:string;requirement?:string}){return usesCorrectionInspection(task)?CORRECTION_COMPLETION_VERSION:WRITTEN_COMPLETION_VERSION;}
export function writtenInspectionCachePrefix(task:{title:string;requirement:string},single=false){
  if(usesCorrectionInspection(task))return single?"written-completion:correction-single-v1:":"written-completion:correction-v1:";
  return single?"written-completion:single-page-v1:":isCorrectionSignTask(task)?"written-completion:correction-sign-v1:":"written-completion:v2:";
}
export const WrittenCompletionSchema = z.object({
  version: z.enum([WRITTEN_COMPLETION_VERSION,CORRECTION_COMPLETION_VERSION,"receipt-v1"]).optional(),
  scopeComplete: z.boolean().optional(),
  status: z.enum(["done", "incomplete", "unclear", "missing"]),
  reason: z.string().max(1500),
  parts: z.array(WrittenPartSchema).max(160),
}).strict();
export type WrittenCompletion = z.infer<typeof WrittenCompletionSchema>;
export function readWrittenCompletion(env: Record<string, string | undefined> = process.env) {
  if (env.ASSISTANT_WRITTEN_COMPLETION === undefined || env.ASSISTANT_WRITTEN_COMPLETION === "0") return false;
  if (env.ASSISTANT_WRITTEN_COMPLETION !== "1") throw new Error("Invalid written completion setting");
  return true;
}
export function isWrittenTask(task: { format: string; title?: string; requirement?: string }) { return !isReceiptTask(task) && (task.format === "written" || (task.format === "other" && taskSubmission({title:task.title||"",requirement:task.requirement||"",format:task.format}) === "written")); }
export function needsWrittenCompletionUpdate(task: { format: string; title?: string; requirement?: string; writtenCompletion?: { version?: string } | null }, enabled?: boolean) { return !!enabled && isWrittenTask(task) && (!task.writtenCompletion || task.writtenCompletion.version !== writtenInspectionVersion(task)); }
export function writtenCompletionLabel(value?: WrittenCompletion | null) {
  if (!value) return null;
  if (value.status==="done" && value.parts.some(p => p.status === "needs_help")) return "已做完 · 有题需要讲解";
  return value.status === "done" ? "已做完（未批改）" : value.status === "incomplete" ? value.parts.every(p => p.status === "blank") ? "未做" : "未做完" : value.status === "missing" ? "未找到对应照片" : "AI未判清";
}
export function evaluateWrittenInspection(value: z.infer<typeof WrittenInspectionSchema>, coverage: string, requirement = ""): WrittenCompletion {
  const parts = value.parts.filter(p => !isMemoTrackingPart(p.label, requirement));
  if (parts.length !== value.parts.length) {
    const blank = parts.filter(p => p.status === "blank");
    const reason = blank.length ? "尚有未填写的作答处：" + blank.map(p => p.label).join("、") :
      parts.some(p => p.status === "unclear") ? "部分作答看不清，具体位置见下方。" :
      !parts.length || !value.scopeComplete ? "现有记录不足以确认整项作业已做完。" :
      `作业照片中检查的${parts.length}处均已作答。`;
    value = { ...value, parts, reason: reason.slice(0, 1500) };
  }
  const checked = value.parts.map(part=>part.status==="needs_help" && !helpText(part.evidence.excerpt)
    ? {...part,status:"unclear" as const} : part);
  const help = checked.some(p=>p.status==="needs_help");
  const status = checked.some(p => p.status === "blank") ? "incomplete" : !checked.length || !value.scopeComplete || coverage !== "complete" || checked.some(p => p.status === "unclear") ? "unclear" : "done";
  value = {...value,parts:checked,reason:help && status==="done" ? HELP_MESSAGE : value.reason};
  return { version: WRITTEN_COMPLETION_VERSION, scopeComplete: value.scopeComplete, parts: value.parts, status, reason: status === "unclear" && coverage !== "complete" ? "指定作业范围的照片还不完整，不能判断整项是否写完。" : value.reason };
}
export function evaluateTaskInspection(value:z.infer<typeof WrittenInspectionSchema>,task:{title:string;requirement:string;coverage:string}):WrittenCompletion{
  return {...evaluateWrittenInspection(value,task.coverage,task.requirement),version:writtenInspectionVersion(task)};
}
