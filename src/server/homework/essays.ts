import { createHash } from "node:crypto";
import { EssayPageSchema,EssayQueueSchema,EssaySaveSchema,isEssayTask,type EssayPage,type EssayView } from "../../domain/essay";
import { ExtractedHomeworkSchema } from "../../domain/homework";
import { homeworkTaskDetail } from "../../domain/homework-task-detail";
import { HomeworkError,type HomeworkStore } from "./store";
import type { HomeworkExecution } from "./execution";
import type { ImagePipeline } from "./images";
const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
type Saved={token:string;date:string;task_id:string;status:EssayView["status"];payload:string;parts:string;revision:number;request_id:string;actor:string;error:string};
type Text={title:string;body:string;complete:boolean;notes:string[];confirmed:boolean};
const empty=(title:string):Text=>({title,body:"",complete:false,notes:[],confirmed:false});
function combine(parts:EssayPage[],fallback:string,expected:number):Text{
 const body=parts.map(p=>p.body.trim()).filter(Boolean).join("\n\n");
 return {title:parts.find(p=>p.title.trim())?.title||fallback,body:body.slice(0,60000),complete:parts.length===expected&&parts.every(p=>p.complete&&p.body.trim())&&body.length<=60000,notes:[...new Set(parts.flatMap(p=>p.notes))].slice(0,30).concat(body.length>60000?["正文过长，当前文字稿尚未覆盖全文。"]:[]),confirmed:false};
}
export class HomeworkEssays{
 constructor(private store:HomeworkStore){
  store.db.exec(`CREATE TABLE IF NOT EXISTS essay_documents(token TEXT PRIMARY KEY,date TEXT NOT NULL,task_id TEXT NOT NULL,status TEXT NOT NULL,payload TEXT NOT NULL,parts TEXT NOT NULL DEFAULT '[]',revision INTEGER NOT NULL DEFAULT 0,request_id TEXT NOT NULL,actor TEXT NOT NULL,error TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS essay_edits(token TEXT NOT NULL,revision INTEGER NOT NULL,payload TEXT NOT NULL,actor TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(token,revision));
   UPDATE essay_documents SET status='failed',error='上次整理中断，已保存原图和读出的文字，可继续整理。' WHERE status='running';`);
 }
 private sources(date:string,taskId:string){
  const snapshot=this.store.snapshot(date),task=snapshot.report?.tasks.find(t=>t.id===taskId);
  if(!task||!isEssayTask(task))throw new HomeworkError(404,"当前清单没有这篇作文，请重新打开作业。");
  const detail=homeworkTaskDetail(snapshot,task),ids=new Set(detail.homework.photos.map(p=>p.pageId));
  const pages=[...snapshot.uploads].sort((a,b)=>a.createdAt.localeCompare(b.createdAt)).filter(u=>u.kind==="homework").flatMap(u=>u.files.filter(f=>f.stored).flatMap(f=>f.pages.filter(p=>ids.has(p.id)).map(p=>({id:p.id,fileId:f.id,uploadId:u.id,number:p.number}))));
  const token=hash(["essay-v1",date,task.id,task.title,task.requirement,pages.map(p=>[p.id,this.store.db.prepare("SELECT sha256 FROM files WHERE id=?").get(p.fileId)?.sha256])]);
  const fallback=task.title.replace(/^.*?《([^》]+)》.*$/,"$1");
  return {task,pages,token,fallback};
 }
 private recognizedParts(source:ReturnType<HomeworkEssays["sources"]>){
  const parts:EssayPage[]=[];
   const expectedTitle=(source.task.title+" "+source.task.requirement).match(/《([^》]+)》/)?.[1]?.trim();
   for(const page of source.pages){
    const raw=this.store.db.prepare("SELECT result FROM submitted_uploads WHERE id=?").get(page.uploadId)?.result;
    const parsed=raw?ExtractedHomeworkSchema.safeParse(JSON.parse(String(raw))):null;
    const p=parsed?.success?parsed.data.pages.find(p=>p.fileId===page.id):undefined;
    if(p?.essay?.verbatim&&p.content.trim()&&(!expectedTitle||!p.essay.title.trim()||p.essay.title.replace(/^[《“「]|[》”」]$/g,"").trim()===expectedTitle))parts.push({pageId:page.id,title:p.essay.title,body:p.content,complete:p.readable&&p.essay.complete,notes:p.essay.notes});
   }
  return parts;
 }
 private row(token:string){return this.store.db.prepare("SELECT * FROM essay_documents WHERE token=?").get(token) as Saved|undefined;}
 view(date:string,taskId:string):EssayView{
  const source=this.sources(date,taskId),row=this.row(source.token);let text=empty(source.fallback),status:EssayView["status"]="missing",done=0;
  if(row){text=JSON.parse(row.payload);status=row.status;done=(JSON.parse(row.parts) as EssayPage[]).length;}
  else if(source.pages.length){
   const parts=this.recognizedParts(source);
   if(parts.length){text=combine(parts,source.fallback,source.pages.length);done=parts.length;status="ready";}
  }
  if(status==="missing")text.notes=[source.pages.length?"当前识别记录还没有作文原文，可从已保存原图整理。":"还没有对应的作文原图，补传后可整理全文。"];
  const canPrepare=source.pages.length>0&&!text.confirmed&&(!text.body||done<source.pages.length||!text.complete)&&!text.notes.some(n=>n.includes("正文过长"));
  if(!text.confirmed&&["none","partial"].includes(source.task.coverage)){text.complete=false;text.notes=[...text.notes,"原作业记录提示照片覆盖不完整，请核对是否还有续页，或由家长核对文字稿。"];}
  if(row?.error)text.notes=[row.error,...text.notes];
  return {date,taskId,token:source.token,textVersion:hash([source.token,row?.revision??0,text]),revision:row?.revision??0,...text,canPrepare,status,pages:source.pages.length,done};
 }
 queue(raw:unknown,actor:string){
  const input=EssayQueueSchema.parse(raw);
  return this.store.transaction(()=>{
   const current=this.view(input.date,input.taskId);if(current.token!==input.token)throw new HomeworkError(409,"作文原图或归属有更新，请重新打开。");
   if(!current.pages)throw new HomeworkError(409,"请先补传这篇作文的原图。");
   const row=this.row(current.token);
   if(current.complete||!current.canPrepare||row?.request_id===input.requestId||row&&["queued","running"].includes(row.status))return current;
   const source=this.sources(input.date,input.taskId),parts:EssayPage[]=row?JSON.parse(row.parts):this.recognizedParts(source);
   const retained=parts.filter(p=>p.complete&&p.body.trim()),text=combine(retained,source.fallback,source.pages.length),time=new Date(this.store.now()).toISOString();
   this.store.db.prepare("INSERT INTO essay_documents(token,date,task_id,status,payload,parts,revision,request_id,actor,created_at,updated_at) VALUES(?,?,?,'queued',?,?,0,?,?,?,?) ON CONFLICT(token) DO UPDATE SET status='queued',payload=excluded.payload,parts=excluded.parts,request_id=excluded.request_id,actor=excluded.actor,error='',updated_at=excluded.updated_at")
    .run(current.token,input.date,input.taskId,JSON.stringify(text),JSON.stringify(retained),input.requestId,actor,time,time);
   return this.view(input.date,input.taskId);
  });
 }
 save(raw:unknown,actor:string){
  const input=EssaySaveSchema.parse(raw);
  return this.store.transaction(()=>{
   const current=this.view(input.date,input.taskId);if(current.token!==input.token||current.textVersion!==input.textVersion)throw new HomeworkError(409,"作文原图或文字稿刚有更新，请刷新后核对。");
   if(!current.pages)throw new HomeworkError(409,"请先关联作文原图，再保存核对稿。");
   const row=this.row(current.token),revision=(row?.revision??0)+1,text:Text={title:input.title,body:input.body,complete:true,notes:[],confirmed:true},time=new Date(this.store.now()).toISOString();
   this.store.db.prepare("INSERT INTO essay_edits(token,revision,payload,actor,created_at) VALUES(?,?,?,?,?)").run(current.token,revision,JSON.stringify({before:current,after:text}),actor,time);
   this.store.db.prepare("INSERT INTO essay_documents(token,date,task_id,status,payload,parts,revision,request_id,actor,created_at,updated_at) VALUES(?,?,?,'ready',?,'[]',?,'manual',?,?,?) ON CONFLICT(token) DO UPDATE SET status='ready',payload=excluded.payload,revision=excluded.revision,actor=excluded.actor,error='',updated_at=excluded.updated_at")
    .run(current.token,input.date,input.taskId,JSON.stringify(text),revision,actor,time,time);
   return this.view(input.date,input.taskId);
  });
 }
 async tick(execution:HomeworkExecution,pipeline:ImagePipeline){
  const row=this.store.db.prepare("SELECT * FROM essay_documents WHERE status='queued' ORDER BY rowid LIMIT 1").get() as Saved|undefined;if(!row)return false;
  const claimed=this.store.db.prepare("UPDATE essay_documents SET status='running' WHERE token=? AND status='queued'").run(row.token);if(!claimed.changes)return false;
  try{
   const source=this.sources(row.date,row.task_id);if(source.token!==row.token)throw new HomeworkError(409,"作文归属或原图已更新，旧整理已停止。");
   const parts=JSON.parse(row.parts) as EssayPage[],next=source.pages.find(p=>!parts.some(part=>part.pageId===p.id));
   if(!next)throw new HomeworkError(409,"这份文字稿需要重新核对，请刷新作文详情。");
   const page=this.store.db.prepare("SELECT id,file_id,number FROM pages WHERE id=?").get(next.id) as import('./store').PageRow;
   const ai=execution.forJob(undefined,()=>{const latest=this.row(row.token);if(this.sources(row.date,row.task_id).token!==row.token||latest?.status!=="running"||latest.revision!==row.revision)throw new HomeworkError(409,"作文原图或文字稿已经更新，本次旧整理已停止。");},{date:row.date,title:"作文原文整理："+source.task.title,pageId:next.id});
   const result=await ai.run("transcribe_essay",EssayPageSchema,{pageId:next.id,taskTitle:source.task.title,requirement:source.task.requirement,pageNumber:source.pages.indexOf(next)+1,totalPages:source.pages.length},()=>pipeline.images([page]));
   if(result.pageId!==next.id)throw new HomeworkError(422,"返回的作文页与原图不一致，请重试。");
   if(this.sources(row.date,row.task_id).token!==row.token)throw new HomeworkError(409,"整理期间原图有更新，请重新打开这篇作文。");
   parts.push(result);const ordered=source.pages.flatMap(p=>parts.filter(part=>part.pageId===p.id)),text=combine(ordered,source.fallback,source.pages.length);
   this.store.db.prepare("UPDATE essay_documents SET status=?,payload=?,parts=?,error='',updated_at=? WHERE token=? AND revision=? AND status='running'")
    .run(ordered.length===source.pages.length?"ready":"queued",JSON.stringify(text),JSON.stringify(ordered),new Date(this.store.now()).toISOString(),row.token,row.revision);
  }catch(e){
   this.store.db.prepare("UPDATE essay_documents SET status='failed',error=?,updated_at=? WHERE token=? AND revision=? AND status='running'")
    .run(e instanceof HomeworkError?e.message:"这次未能完整整理作文。原图和已读出的页仍保留，可继续整理。",new Date(this.store.now()).toISOString(),row.token,row.revision);
  }
  return true;
 }
}
