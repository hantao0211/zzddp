import { z } from "zod";
import { DaySchema } from "./calendar";
import type { DailyReport } from "./homework";
import {isReceiptTask} from "./submission-policy";
export const EssayMarkerSchema=z.object({title:z.string().trim().max(200),verbatim:z.boolean(),complete:z.boolean(),notes:z.array(z.string().max(300)).max(10)});
export const EssayPageSchema=z.object({pageId:z.string(),title:z.string().trim().max(200),body:z.string().max(12000),complete:z.boolean(),notes:z.array(z.string().max(300)).max(10)});
export type EssayPage=z.infer<typeof EssayPageSchema>;
export type EssayView={date:string;taskId:string;token:string;textVersion:string;revision:number;title:string;body:string;complete:boolean;notes:string[];confirmed:boolean;canPrepare:boolean;status:"missing"|"queued"|"running"|"ready"|"failed";pages:number;done:number};
const locator={date:DaySchema,taskId:z.string().min(1).max(180)};
export const EssayQuerySchema=z.object(locator).strict();
export const EssayQueueSchema=z.object({...locator,token:z.string().regex(/^[a-f0-9]{64}$/),requestId:z.string().uuid()}).strict();
export const EssaySaveSchema=z.object({...locator,token:z.string().regex(/^[a-f0-9]{64}$/),textVersion:z.string().regex(/^[a-f0-9]{64}$/),title:z.string().trim().min(1).max(200),body:z.string().trim().min(1).max(60000)}).strict();
export function isEssayTask(task:DailyReport["tasks"][number]){
 if(isReceiptTask(task))return false;
 if(task.format==="oral"||task.format==="reading"||task.format==="other"&&!task.evidence.length)return false;
 const text=[task.title,task.requirement,...task.evidence.map(e=>e.excerpt)].join(" ");
 if(/^(?:背诵|朗读|阅读|复习|预习)(?:作文|习作)/.test(task.title))return false;
 return /作文|习作|小练笔|写话|日记|周记|读后感|观后感|看图写|写一篇|续写|\b(?:essay|composition|writing)\b/iu.test(text);
}
export function essayPlainText(value:Pick<EssayView,"title"|"body">){return value.title.trim()+"\n\n"+value.body.trim();}
const escape=(s:string)=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
export function essayDocument(value:Pick<EssayView,"title"|"body"|"date"|"confirmed"|"notes">){
 return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${escape(value.title)}</title><style>@page{size:A4;margin:20mm 22mm;@bottom-center{content:counter(page);font-size:9pt;color:#777}}body{font-family:"Noto Serif CJK SC","WenQuanYi Zen Hei",serif;font-size:12pt;line-height:1.9;color:#222;background:#fff}h1{text-align:center;font-size:20pt;line-height:1.4;margin:0 0 8mm}p{white-space:pre-wrap;overflow-wrap:anywhere;orphans:3;widows:3;margin:0 0 3mm;text-indent:2em}.meta{text-align:center;font-size:9pt;color:#777;margin-bottom:8mm}.notes{font-size:9pt;color:#555;border-top:1px solid #ddd;padding-top:4mm;margin-top:8mm;white-space:pre-wrap}</style><h1>${escape(value.title)}</h1><div class="meta">${escape(value.date)} · ${value.confirmed?"家长核对稿":"原图识读稿"}</div>${value.body.split(/\n\s*\n|\n/).map(p=>p.trim()?`<p>${escape(p)}</p>`:"").join("")}${!value.confirmed||value.notes.length?`<div class="notes">${escape([!value.confirmed?"文字由原图识读，请对照原稿核对；错别字、拼音和无法辨认的标记按识读结果保留。":"",...value.notes].filter(Boolean).join("\n"))}</div>`:""}</html>`;
}
