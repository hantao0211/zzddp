import { z } from "zod";
import { EvidenceSchema } from "./ai-contracts";
import type { WrittenCompletion } from "./written-completion";

export const RECEIPT_COMPLETION_VERSION = "receipt-v1" as const;
export const ReceiptInspectionSchema = z.object({
  documentMatched:z.boolean(),
  scopeComplete:z.boolean(),
  signatures:z.array(z.object({
    label:z.string().trim().min(1).max(120),
    status:z.enum(["present","missing","unclear"]),
    evidence:EvidenceSchema,
  }).strict()).max(20),
}).strict();
export function evaluateReceiptInspection(value:z.infer<typeof ReceiptInspectionSchema>):WrittenCompletion {
  const parts=value.signatures.map(s=>({label:s.label,status:!value.documentMatched||!value.scopeComplete?"unclear" as const:s.status==="present"?"answered" as const:s.status==="missing"?"blank" as const:"unclear" as const,evidence:s.evidence}));
  const status=!value.documentMatched||!value.scopeComplete||!parts.length||parts.some(p=>p.status==="unclear")?"unclear":parts.some(p=>p.status==="blank")?"incomplete":"done";
  const reason=!value.documentMatched?"照片与这项通知回执的对应关系待核对，可查看原图或由家长手动确认。":!value.scopeComplete?"回执或签字位置未完整拍清，可补拍签字处，也可由家长手动确认。":!parts.length?"尚未定位到可检查的签字处，可查看回执或由家长手动确认。":status==="done"?"已看到对应通知回执的签字，本项已完成；不需要抄写或批改通知正文。":status==="incomplete"?"回执签字处可见，尚未看到所需签字；签好后补传照片，也可由家长手动确认。":"签字笔迹尚未看清，可补拍签字处，也可由家长手动确认。";
  return {version:RECEIPT_COMPLETION_VERSION,scopeComplete:value.documentMatched&&value.scopeComplete,status,reason,parts};
}
