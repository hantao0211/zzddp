import type { ExtractedHomework } from "../../domain/homework";
import type { PageRow } from "./store";
import { AIRecoveryError, AIServiceError } from "../ai/provider";

type Page = ExtractedHomework["pages"][number];
type Batch = { pages: PageRow[]; key: string; saved?: Page[] };

// The original reader grouped six pages by offset. A smaller batch must
// never reuse that offset alone, especially after a withdrawal or a retry.
export function extractionBatches(pages:PageRow[], legacyKey:(offset:number, group:PageRow[])=>string,
  cached:(key:string)=>ExtractedHomework|undefined){
  const batches:Batch[]=[];
  for(let offset=0;offset<pages.length;offset+=6){
    const group=pages.slice(offset,offset+6);
    const key=legacyKey(offset,group);
    const prior=cached(key);
    if(prior && prior.pages.length===group.length && group.every(p=>prior.pages.some(r=>r.fileId===p.id))){
      batches.push({pages:group,key,saved:orderedExtraction(group,prior)});
      continue;
    }
    for(let index=0;index<group.length;index+=2){
      const pair=group.slice(index,index+2);
      batches.push({pages:pair,key:"extract-pair:v1:"+key+":"+pair.map(p=>p.id).join(",")});
    }
  }
  return batches;
}

export function orderedExtraction(batch:PageRow[],value:ExtractedHomework){
  const byId=new Map(value.pages.map(p=>[p.fileId,p]));
  if(value.pages.length!==batch.length||byId.size!==batch.length||batch.some(p=>!byId.has(p.id)))
    throw new AIServiceError("INVALID_PAGES", true, "AI页面识别未完整，正在重试。");
  return batch.map(p=>byId.get(p.id)!);
}

export function recoveryNote(error:AIRecoveryError,done:number,total:number){
  const codes=[error.primaryCode,error.secondaryCode];
  const reason=codes.some(c=>c.endsWith("TIMEOUT"))?"识别超时":
    codes.some(c=>c.endsWith("NETWORK_ERROR"))?"识别服务连接中断":
    codes.includes("INCOMPLETE_RESPONSE")?"识别结果不完整":"识别暂未完成";
  return reason+"，已识别 "+done+"/"+total+" 页。原件已保存，可重试剩余页面。";
}
