import {canRetryPractice,previousPracticeDraft} from "./generation";
import {attachPracticeRounds,practicePassKey} from "./grading";
import {parsePracticeUpload} from "./upload";
import { installPracticeRooms, checkRoomSlot } from "./room-schema";
import {PracticeAchievements} from "./achievements";
import {shanghaiDay} from "../../domain/homework";
import { ExamMilestones } from "./milestones";
import {createHash,randomUUID} from "node:crypto";
import {mkdirSync,writeFileSync,readFileSync,unlinkSync} from "node:fs";
import {join} from "node:path";
import {HomeworkError,type HomeworkStore} from "../homework/store";
import type {ReadingStore} from "../reading/store";
import {isParent,type Viewer} from "../../domain/accounts";
import {PracticeSubjectSchema,LearningScopeSchema,inferLearningScope,emptyRetestStats,practiceWeight,hasSlipEvidence,practicePriority,rotatePracticeSources,type PracticeSubject,type LearningScope,type PracticeCandidate,type RetestStats,type PracticePaper,type PracticeGrade,type PracticeView,type PracticeStatus} from "../../domain/practice";
import {studentProfile} from "../reading/student-profile";
import {PracticeRewards} from "./rewards";
import {z} from "zod";
export type PracticeRow={room_slot?:string;id:string;date:string;subject:PracticeSubject;scope:"curricular";status:PracticeStatus;stage:string;note:string;profile:string;sources:string;paper:string|null;result:string|null;attempts:number;version:number;actor:string;reward_day:string|null;rewarded:number|null;created_at:string;updated_at:string};
import {MistakeAnalysis} from "./mistake-analysis";
import {Assessments} from "./assessments";
import type {ExamMeta,Observation} from "../../domain/assessment";
export class PracticeStore{
 readonly achievements:PracticeAchievements;
 readonly exams:Assessments; readonly analysis:MistakeAnalysis;
 readonly rewards:PracticeRewards;readonly directory:string;
 readonly milestones:ExamMilestones;
 constructor(readonly homework:HomeworkStore,readonly reading:ReadingStore){this.directory=join(homework.directory,"practice");mkdirSync(this.directory,{recursive:true,mode:0o700});this.rewards=new PracticeRewards(reading);homework.db.exec(`
 CREATE TABLE IF NOT EXISTS mistake_review_marks(mistake_id TEXT PRIMARY KEY,original TEXT NOT NULL,misses TEXT NOT NULL,actor TEXT NOT NULL,updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS learning_scopes(mistake_id TEXT PRIMARY KEY,scope TEXT NOT NULL,actor TEXT NOT NULL,updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS practice_tasks(id TEXT PRIMARY KEY,date TEXT NOT NULL,subject TEXT NOT NULL,scope TEXT NOT NULL DEFAULT 'curricular',status TEXT NOT NULL,stage TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',profile TEXT NOT NULL,sources TEXT NOT NULL,paper TEXT,result TEXT,attempts INTEGER NOT NULL DEFAULT 0,version INTEGER NOT NULL DEFAULT 0,actor TEXT NOT NULL,reward_day TEXT,rewarded INTEGER,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(date,subject,scope));
 CREATE TABLE IF NOT EXISTS practice_photos(id TEXT PRIMARY KEY,practice_id TEXT NOT NULL,sha TEXT NOT NULL,name TEXT NOT NULL,bytes INTEGER NOT NULL,created_at TEXT NOT NULL,UNIQUE(practice_id,sha));
 CREATE TABLE IF NOT EXISTS practice_results(practice_id TEXT NOT NULL,question_id TEXT NOT NULL,version INTEGER NOT NULL,subject TEXT NOT NULL,scope TEXT NOT NULL,sources TEXT NOT NULL,result TEXT NOT NULL,date TEXT NOT NULL,PRIMARY KEY(practice_id,question_id));
 CREATE TABLE IF NOT EXISTS practice_submissions(practice_id TEXT NOT NULL,version INTEGER NOT NULL,photos TEXT NOT NULL,actor TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(practice_id,version));
 CREATE TABLE IF NOT EXISTS practice_audit(id TEXT PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS practice_manual_reviews(id TEXT PRIMARY KEY,practice_id TEXT NOT NULL,question_id TEXT NOT NULL,before_result TEXT,after_result TEXT,reason TEXT NOT NULL,actor TEXT NOT NULL,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS practice_history(practice_id TEXT NOT NULL,version INTEGER NOT NULL,result TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(practice_id,version));
 CREATE TABLE IF NOT EXISTS practice_mistakes(id TEXT PRIMARY KEY,practice_id TEXT NOT NULL,question_id TEXT NOT NULL,subject TEXT NOT NULL,scope TEXT NOT NULL,question TEXT NOT NULL,answer TEXT NOT NULL,knowledge TEXT NOT NULL,parents TEXT NOT NULL,date TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1);
 UPDATE practice_tasks SET status='failed',note='服务重启，原题和答卷已保留，请重试。' WHERE status IN ('generating','grading');`);installPracticeRooms(homework);this.exams=new Assessments(this);this.milestones=new ExamMilestones(this);this.analysis=new MistakeAnalysis(this);this.achievements=new PracticeAchievements(this);}
 get db(){return this.homework.db;}today(){return this.reading.today();}time(){return this.reading.time();}
 // While a published sheet has no submission, updated_at is its publication
 // timestamp (including a late successful retry). The request date can be older.
 submissionWindow(row:Pick<PracticeRow,"version"|"status"|"updated_at"|"date"> & {paper:string|null|number}){
  if(!row.paper||row.version!==0||row.status!=="ready")return {expired:false,expiresOn:undefined};
  const issued=Date.parse(row.updated_at);
  const day=Number.isFinite(issued)?shanghaiDay(issued):row.date;
  const expiresOn=new Date(Date.parse(day)+13*86400000).toISOString().slice(0,10);
  return {expiresOn,expired:this.today()>expiresOn};
 }
 requireActive(row:PracticeRow){
  if(this.submissionWindow(row).expired)throw new HomeworkError(409,"这份小练习已过期，出卷后 14 天内未交卷。请使用新题单。");
 }
 row(id:string){const row=this.db.prepare("SELECT * FROM practice_tasks WHERE id=?").get(id) as PracticeRow|undefined;if(!row)throw new HomeworkError(404,"没有找到这份小练习。");return row;}
 scope(id:string,text:string){const r=this.db.prepare("SELECT scope FROM learning_scopes WHERE mistake_id=?").get(id) as {scope:LearningScope}|undefined;return r?.scope||inferLearningScope(text);}
 classify(id:string,value:unknown,viewer:Viewer){if(!isParent(viewer))throw new HomeworkError(403,"请家长确认课内或课外归属。");const scope=LearningScopeSchema.parse(value);if(!this.candidates().some(c=>c.id===id))throw new HomeworkError(404,"错题已更新，请刷新后分类。");this.homework.transaction(()=>{this.db.prepare("INSERT INTO learning_scopes VALUES(?,?,?,?) ON CONFLICT(mistake_id) DO UPDATE SET scope=excluded.scope,actor=excluded.actor,updated_at=excluded.updated_at").run(id,scope,viewer.id,this.time());this.db.prepare("INSERT INTO practice_audit VALUES(?,?,?,?,?)").run(randomUUID(),viewer.id,"classify-mistake:"+scope,id,this.time());});return{saved:true};}
 // Compare confirmed misses against the snapshot at review time. Replaying a
 // grade or correcting an old misgrade cannot by itself reopen a reviewed item.
 reviewStates(items:PracticeCandidate[]){
  const misses=new Map(items.map(item=>[item.id,[] as string[]]));
  if(items.length){
   const rows=this.db.prepare("SELECT practice_id,question_id,version,sources FROM practice_results WHERE json_extract(result,'$.verdict')='wrong' ORDER BY practice_id,question_id").all();
   for(const row of rows){
    const key=JSON.stringify([row.practice_id,row.question_id,row.version]);
    for(const id of new Set(JSON.parse(String(row.sources)) as string[]))misses.get(id)?.push(key);
   }
  }
  const get=this.db.prepare("SELECT original,misses FROM mistake_review_marks WHERE mistake_id=?");
  const hash=(values:unknown[])=>createHash("sha256").update(JSON.stringify(values)).digest("hex");
  return new Map(items.map(item=>{
   const original=hash([item.origin,item.id,item.occurrences,item.lastDate,item.question,item.answer]);
   const current=misses.get(item.id)!;
   const saved=get.get(item.id);
   const past=new Set<string>(saved?JSON.parse(String(saved.misses)):[]);
   const reviewAgain=!!saved&&(saved.original!==original||current.some(key=>!past.has(key)));
   return [item.id,{original,misses:JSON.stringify(current),view:{reviewed:!!saved&&!reviewAgain,reviewAgain,reviewStamp:hash([original,current])}}];
  }));
 }
 markReviewed(value:unknown,viewer:Viewer){
  const {items,reviewed}=z.object({reviewed:z.boolean(),items:z.array(z.object({id:z.string().min(1).max(200),stamp:z.string().regex(/^[a-f0-9]{64}$/)})).min(1).max(5000)}).parse(value);
  return this.homework.transaction(()=>{
   const ids=new Set(items.map(item=>item.id));
   const states=this.reviewStates(this.candidates().filter(item=>ids.has(item.id)));
   const save=this.db.prepare("INSERT OR REPLACE INTO mistake_review_marks(mistake_id,original,misses,actor,updated_at) VALUES(?,?,?,?,?)");
   const remove=this.db.prepare("DELETE FROM mistake_review_marks WHERE mistake_id=?");
   for(const {id,stamp} of items){
    const state=states.get(id);
    if(!state||stamp!==state.view.reviewStamp)throw new HomeworkError(409,"错题或复测结果有更新，请重新打开专项复习本。");
    if(reviewed)save.run(id,state.original,state.misses,viewer.id,this.time());
    else remove.run(id);
   }
   return {reviewed};
  });
 }
 private retestIndex(){
  type Round="pass"|"miss"|"pending";
  const index=new Map<string,{stats:RetestStats;rounds:Map<string,Round>}>();
  const rows=this.db.prepare("SELECT practice_id,date,scope,sources,result FROM practice_results ORDER BY date,rowid").all() as {practice_id:string;date:string;scope:LearningScope;sources:string;result:string}[];
  for(const r of rows){
   const {verdict}=JSON.parse(r.result) as PracticeGrade["answers"][number];
   for(const id of new Set(JSON.parse(r.sources) as string[])){
    const key=r.scope+":"+id;
    const entry=index.get(key)??{stats:emptyRetestStats(),rounds:new Map<string,Round>()};
    index.set(key,entry);
    const s=entry.stats;
    s[verdict]++;
    if(verdict==="correct"||verdict==="wrong")s.attempts++;
    const previous=entry.rounds.get(r.practice_id);
    const round=verdict==="wrong"||previous==="miss"?"miss":
      verdict!=="correct"||previous==="pending"?"pending":"pass";
    entry.rounds.set(r.practice_id,round);
    s.lastDate=r.date;s.lastVerdict=verdict;
   }
  }
  const out=new Map<string,RetestStats>();
  for(const [key,{stats:s,rounds}] of index){
   s.rounds=rounds.size;
   for(const round of rounds.values()){
    if(round==="pass"){s.passedRounds++;s.consecutivePasses++;s.consecutiveWrongRounds=0;}
    if(round==="miss"){s.consecutivePasses=0;s.consecutiveWrongRounds=(s.consecutiveWrongRounds??0)+1;}
   }
   s.passRate=s.attempts?Math.round(s.correct/s.attempts*100):null;
   out.set(key,s);
  }
  return out;
 }
 stats(id:string,scope:LearningScope):RetestStats{return this.retestIndex().get(scope+":"+id)||emptyRetestStats();}
 candidates(subject?: PracticeSubject): PracticeCandidate[] {
  const retests = this.retestIndex();
  const rows = this.db.prepare(`SELECT m.*, s.scope AS saved_scope,
    (SELECT COUNT(*) FROM grading_occurrences WHERE mistake_id=m.id) AS occurrences
    FROM grading_mistakes m
    LEFT JOIN learning_scopes s ON s.mistake_id=m.id
    WHERE m.status='verified' AND m.subject IN ('语文','数学','英语') AND (? IS NULL OR m.subject=?)`)
    .all(subject ?? null, subject ?? null) as {
      id: string; subject: PracticeSubject; title: string; payload: string; occurrences: number;
      first_date: string; last_date: string; page_id: string; saved_scope: LearningScope | null;
    }[];
  const origins = this.homework.scopes.forMistakes(rows);
  const out: PracticeCandidate[] = [];
  for (const row of rows) {
    const { task, upload } = origins.get(row.id) ?? {};
    const confirmed = task?.confirmed ? task : upload?.confirmed ? upload : undefined;
    const archivedScope = inferLearningScope(row.title);
    const inferred = archivedScope === "unknown" ? task?.scope ?? "unknown" : archivedScope;
    const scope = row.saved_scope ?? confirmed?.scope ?? inferred;
    const scopeSource = row.saved_scope ? undefined : confirmed ?? task ?? upload;
    const question = JSON.parse(row.payload);
    const stats = retests.get(scope + ":" + row.id) ?? emptyRetestStats();
    const familySupplement = row.page_id==="" && question.familySupplement===true;
    const occurrences = familySupplement ? 1 : row.occurrences;
    const weight = practiceWeight({ occurrences, lastDate: row.last_date, stats }, this.today());
    out.push({ id: row.id, subject: row.subject, title: row.title, question: question.question,
      answer: question.expectedAnswer, knowledgePoints: question.knowledgePoints ?? [], occurrences, ...(familySupplement ? {familySupplement:true} : {}),
      lastDate: row.last_date, scope, scopeSource, assignmentTitle: task?.title, stats, weight, slipHint:hasSlipEvidence(question), origin: "homework" });
  }
  // Old practice_mistakes only resolve historical source chains. Retests
  // affect their original mistakes, never create new notebook candidates.
  const exams=this.db.prepare(`SELECT q.id,q.payload,p.id pageId,e.metadata,s.scope FROM exam_questions q
    JOIN exam_pages p ON p.id=q.page_id JOIN active_exams e ON e.id=p.exam_id LEFT JOIN learning_scopes s ON s.mistake_id=q.id
    WHERE q.verdict='wrong' AND (? IS NULL OR json_extract(e.metadata,'$.subject')=?)`).all(subject??null,subject??null);
  for(const row of exams){
    const meta=JSON.parse(String(row.metadata)) as ExamMeta, q=JSON.parse(String(row.payload)) as Observation;
    const scope=(row.scope??meta.scope??"unknown") as LearningScope,id=String(row.id);
    const stats=retests.get(scope+":"+id)??emptyRetestStats();
    out.push({id,slipHint:hasSlipEvidence(q),pageId:String(row.pageId),origin:"exam",subject:meta.subject??"科目待补充",title:meta.title??"已批试卷",question:q.question,answer:q.expectedAnswer,knowledgePoints:q.knowledgePoints,occurrences:1,lastDate:meta.date??"",scope,stats,weight:practiceWeight({occurrences:1,lastDate:meta.date??this.today(),stats},this.today())});
  }
  return out;
 }
 selectSources(subject:PracticeSubject){
  const candidates=this.candidates(subject);
  const {byId,analysis,edits}=this.analysis.query(candidates,new URLSearchParams(),subject,"curricular");
  const frequency=new Map(analysis.focus.map(f=>[f.name,f.sources]));
  const pool=candidates.filter(c=>c.scope==="curricular").map(c=>{
    const points=byId.get(c.id)?.tags.knowledge.filter(k=>k!=="待分类")??c.knowledgePoints;
    const repeated=Math.min(3,Math.max(0,(frequency.get(points[0])??1)-1));
    const weight=practicePriority(c.weight+repeated,c,edits.get(c.id)?.tags.cause);
    const {slipHint,...source}=c;
    return {...source,knowledgePoints:points,weight};
  });
  // Shared assignments live in practice_tasks only once. Reserve queued jobs
  // too, so a batch of classroom requests cannot draw the same originals.
  const rows=this.db.prepare(`SELECT paper,sources,status,version,updated_at,date FROM practice_tasks
    WHERE subject=? AND scope='curricular' AND
    (paper IS NOT NULL OR (stage='generation' AND status IN ('queued','generating')))
    ORDER BY rowid DESC LIMIT 16`).all(subject) as PracticeRow[];
  const history=rows.filter(row=>!this.submissionWindow(row).expired).map(row=>{
    const ids=row.paper?(JSON.parse(row.paper) as PracticePaper).questions.flatMap(q=>q.sourceMistakeIds):
      (JSON.parse(row.sources) as PracticeCandidate[]).map(c=>c.id);
    return new Set(this.sourceChain(ids));
  });
  return rotatePracticeSources(pool,history);
 }
 create(subjectInput:unknown,viewer:Viewer){
  const subject=PracticeSubjectSchema.parse(subjectInput);
  return this.homework.transaction(()=>{
    const existing=this.db.prepare("SELECT id FROM practice_tasks WHERE date=? AND subject=? AND scope='curricular' ORDER BY rowid DESC LIMIT 1").get(this.today(),subject);
    return this.view(existing ? String(existing.id) : this.enqueuePractice(subject,viewer.id));
  });
 }
 // Called under the same write transaction as the room allocation.
 enqueuePractice(subject:PracticeSubject,actor:string,room=""){
  const profile=studentProfile(this.reading);
  if(!profile)throw new HomeworkError(409,"请家长先补充年级和学期，避免超范围出题。");
  const sources=this.selectSources(subject);
  if(!sources.length)throw new HomeworkError(409,"还没有可用的课内错题。请先确认错题归属；课外和待分类的题不会混进来。");
  const id=randomUUID();
  this.db.prepare("INSERT INTO practice_tasks(id,date,subject,status,stage,profile,sources,actor,created_at,updated_at,room_slot) VALUES(?,?,?,'queued','generation',?,?,?,?,?,?)")
   .run(id,this.today(),subject,JSON.stringify(profile),JSON.stringify(sources),actor,this.time(),this.time(),room?id:"");
  return id;
 }
 view(id:string,nextPoints=this.rewards.next(this.today()),showSolutions=false):PracticeView{
  const r=this.row(id),p=r.paper?JSON.parse(r.paper) as PracticePaper:null;
  const {expired,expiresOn}=this.submissionWindow(r);
  const result:PracticeGrade|null=r.result?JSON.parse(r.result):null;
  const photos=this.currentPhotos(r).map(({id,name})=>({id,name}));
  if(p && r.status==="graded" && result?.answers.some(a=>a.verdict==="uncertain")){
    const cache=this.db.prepare("SELECT result FROM analysis_cache WHERE key=?");
    attachPracticeRounds(result,p,photos.map(photo=>photo.id),pass=>{
      const row=cache.get(practicePassKey(r,pass));
      return row ? String(row.result) : undefined;
    },showSolutions);
  }
  return{id:r.id,date:r.date,expiresOn,subject:r.subject,scope:"curricular",status:expired?"expired":r.status,stage:r.stage,note:r.note,attempts:r.attempts,paper:p?{title:p.title,subject:p.subject,questions:p.questions.map(({answer:_a,explanation:_e,...q})=>q)}:null,result,photos,rewarded:Math.max(0,r.rewarded??0),rewardSettled:r.rewarded!==null&&r.rewarded>=0,rewardPoints:expired||!p?0:nextPoints,rewardEligible:!!p&&!expired&&r.rewarded===null&&nextPoints>0,retryAllowed:canRetryPractice(r),sources:(JSON.parse(r.sources) as PracticeCandidate[]).map(s=>{const root=this.db.prepare("SELECT page_id FROM grading_mistakes WHERE id=?").get(s.id) as {page_id:string}|undefined;const derived=this.db.prepare("SELECT r.result FROM practice_mistakes m JOIN practice_results r ON r.practice_id=m.practice_id AND r.question_id=m.question_id WHERE m.id=?").get(s.id) as {result:string}|undefined;const photo=derived?(JSON.parse(derived.result).evidenceIds as string[])[0]:null;return{id:s.id,title:s.title,question:s.question,knowledgePoints:s.knowledgePoints,photoUrl:s.origin==="exam"?"/assistant-api/learning/practice/exam-pages/"+s.pageId+"/photo":root?.page_id?"/assistant-api/learning/pages/"+encodeURIComponent(root.page_id)+"?size=screen":photo?"/assistant-api/learning/practice/photos/"+photo:null};}),profileLabel:(()=>{const profile=JSON.parse(r.profile);return `${profile.grade}年级第${profile.semester}学期`;})()};}
 list(showSolutions=false){this.syncRewards();const nextPoints=this.rewards.next(this.today());return(this.db.prepare("SELECT id FROM practice_tasks ORDER BY date DESC,rowid DESC LIMIT 60").all() as {id:string}[]).map(r=>this.view(r.id,nextPoints,showSolutions));}
 photos(id:string){return this.db.prepare("SELECT id,name,sha,bytes FROM practice_photos WHERE practice_id=? ORDER BY rowid").all(id) as {id:string;name:string;sha:string;bytes:number}[];}
 currentPhotos(row:PracticeRow){const submission=this.db.prepare("SELECT photos FROM practice_submissions WHERE practice_id=? AND version=?").get(row.id,row.version) as {photos:string}|undefined;const ids=submission?JSON.parse(submission.photos) as string[]:[];return this.photos(row.id).filter(p=>ids.includes(p.id));}
 photo(id:string){const r=this.db.prepare("SELECT id,practice_id,bytes FROM practice_photos WHERE id=?").get(id) as {id:string;practice_id:string;bytes:number}|undefined;if(!r)throw new HomeworkError(404,"答卷照片不存在。");return{...r,bytes:readFileSync(join(this.directory,id+".jpg"))};}
 submit(id:string,value:unknown,viewer:Viewer,allowCompleted=false){const parsed=parsePracticeUpload(value),hashes=parsed.map(p=>p.sha),written:string[]=[];try{return this.homework.transaction(()=>{const r=this.row(id);this.requireActive(r);const previous=this.photos(id),current=this.currentPhotos(r);if(hashes.length===current.length&&hashes.every(h=>current.some(p=>p.sha===h)))return this.view(id);if(hashes.some(sha=>this.db.prepare("SELECT id FROM practice_photos WHERE sha=? AND practice_id<>?").get(sha,id)))throw new HomeworkError(409,"这张答卷已用于另一份练习，请核对题单，不会重复批改。");if(!r.paper||!["ready","graded","failed"].includes(r.status))throw new HomeworkError(409,"练习尚未准备好，或正在批改，请稍等。");if(!allowCompleted&&r.status==="graded"&&r.result){const result=JSON.parse(r.result) as PracticeGrade;if(result.scopeComplete&&result.answers.every(a=>!["uncertain","blank"].includes(a.verdict)))throw new HomeworkError(409,"这份练习已完成批改，可查看结果，不会重复发奖励。");}if(previous.length+hashes.filter(h=>!previous.some(p=>p.sha===h)).length>12)throw new HomeworkError(409,"每份练习最多保留12张历史答卷照片，请选完整清晰的页面。");if((this.db.prepare("SELECT COALESCE(SUM(bytes),0) AS n FROM practice_photos").get() as {n:number}).n+parsed.filter(p=>!previous.some(v=>v.sha===p.sha)).reduce((n,p)=>n+p.bytes.length,0)>200*1024*1024)throw new HomeworkError(507,"答卷照片空间已满，已有记录保留，请家长整理。");for(const p of parsed){if(previous.some(v=>v.sha===p.sha))continue;const photoId=randomUUID();writeFileSync(join(this.directory,photoId+".jpg"),p.bytes,{flag:"wx",mode:0o600});written.push(photoId);this.db.prepare("INSERT INTO practice_photos VALUES(?,?,?,?,?,?)").run(photoId,id,p.sha,p.name,p.bytes.length,this.time());}this.db.prepare("UPDATE practice_tasks SET status='queued',stage='grading',note='',attempts=0,version=version+1,reward_day=CASE WHEN rewarded IS NULL THEN ? ELSE reward_day END,updated_at=? WHERE id=?").run(this.today(),this.time(),id);const photoIds=this.photos(id).filter(p=>hashes.includes(p.sha)).map(p=>p.id);this.db.prepare("INSERT INTO practice_submissions VALUES(?,?,?,?,?)").run(id,r.version+1,JSON.stringify(photoIds),viewer.id,this.time());return this.view(id);});}catch(e){for(const photo of written)unlinkSync(join(this.directory,photo+".jpg"));throw e;}}
 claim(){return this.homework.transaction(()=>{const r=this.db.prepare("SELECT * FROM practice_tasks WHERE status='queued' AND (attempts<2 OR (stage='generation' AND room_slot='' AND paper IS NULL AND attempts=2)) ORDER BY rowid LIMIT 1").get() as PracticeRow|undefined;if(!r)return;this.db.prepare("UPDATE practice_tasks SET status=?,attempts=attempts+1,updated_at=? WHERE id=?").run(r.stage==="grading"?"grading":"generating",this.time(),r.id);return{...r,attempts:r.attempts+1};});}
 savePaper(row:PracticeRow,paper:PracticePaper){this.db.prepare("UPDATE practice_tasks SET status='ready',paper=?,note='',updated_at=? WHERE id=?").run(JSON.stringify(paper),this.time(),row.id);}
 sourceChain(ids:string[]):string[]{const found=new Set<string>(),visit=(id:string)=>{if(found.has(id)||found.size>=100)return;found.add(id);const r=this.db.prepare("SELECT parents FROM practice_mistakes WHERE id=?").get(id) as {parents:string}|undefined;if(r)for(const parent of JSON.parse(r.parents) as string[])visit(parent);};for(const id of ids)visit(id);return [...found];}
 saveGrade(row:PracticeRow,result:PracticeGrade,manual?:{questionId:string;before:unknown;after:unknown;reason:string;actor:string}){const paper=JSON.parse(row.paper!) as PracticePaper,complete=result.scopeComplete&&result.answers.length===paper.questions.length&&result.answers.every(a=>["correct","wrong"].includes(a.verdict)&&a.studentAnswer.trim()&&a.evidenceIds.length);this.homework.transaction(()=>{if(manual)this.db.prepare("INSERT INTO practice_manual_reviews VALUES(?,?,?,?,?,?,?,?)").run(randomUUID(),row.id,manual.questionId,JSON.stringify(manual.before),JSON.stringify(manual.after),manual.reason,manual.actor,this.time());this.db.prepare("INSERT OR IGNORE INTO practice_history VALUES(?,?,?,?)").run(row.id,row.version,JSON.stringify(result),this.time());for(const q of paper.questions){const answer=result.answers.find(a=>a.questionId===q.id)!;this.db.prepare("INSERT INTO practice_results VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(practice_id,question_id) DO UPDATE SET version=excluded.version,result=excluded.result,date=excluded.date").run(row.id,q.id,row.version,row.subject,"curricular",JSON.stringify(this.sourceChain(q.sourceMistakeIds)),JSON.stringify(answer),row.reward_day||this.today());}this.db.prepare("UPDATE practice_tasks SET status='graded',result=?,note=?,updated_at=?,rewarded=CASE WHEN ? AND rewarded IS NULL THEN -1 ELSE rewarded END WHERE id=?").run(JSON.stringify(result),result.note,this.time(),Number(complete),row.id);});this.syncRewards();}
 fail(row:PracticeRow,note:string){this.db.prepare("UPDATE practice_tasks SET status='failed',note=?,updated_at=? WHERE id=?").run(note,this.time(),row.id);}
 retry(id:string,viewer:Viewer){if(!isParent(viewer))throw new HomeworkError(403,"请家长重试未完成的处理。");const r=this.row(id);if(!canRetryPractice(r))throw new HomeworkError(409,"没有可重试的任务，或已达到尝试上限。题目与原件保留。");if(r.stage==="generation"){
   if(r.room_slot){
     const room=this.db.prepare("SELECT room FROM room_sheets WHERE task=? AND request IS NOT NULL").get(id);
     if(!room||!checkRoomSlot(this.homework,String(room.room),this.today()))throw new HomeworkError(409,"托班授权已失效或暂无剩余额度。");
   }
   const saved=previousPracticeDraft(this,r.id,r.attempts);
   const original=JSON.parse(r.sources) as PracticeCandidate[];
   const current=saved?new Set(this.candidates(r.subject).filter(c=>c.scope==="curricular").map(c=>c.id)):null;
   const sources=current&&original.every(s=>current.has(s.id))?original:this.selectSources(r.subject),profile=studentProfile(this.reading);if(!sources.length||!profile)throw new HomeworkError(409,"请先确认可用的课内错题和学习档案，再重试出题。");this.db.prepare("UPDATE practice_tasks SET sources=?,profile=? WHERE id=?").run(JSON.stringify(sources),JSON.stringify(profile),id);}this.db.prepare("UPDATE practice_tasks SET status='queued',note='' WHERE id=?").run(id);return this.view(id);}
 manualComplete(id:string,reason:string,viewer:Viewer){if(!isParent(viewer))throw new HomeworkError(403,"请家长确认孩子实际完成。");const row=this.row(id);if(!row.paper||!this.currentPhotos(row).length)throw new HomeworkError(409,"请先提交这份练习的实际答卷照片。");if(row.status==="queued"||row.status==="grading")throw new HomeworkError(409,"正在批改，请完成后再确认。");if(row.rewarded!==null&&row.rewarded>=0)return this.view(id);this.homework.transaction(()=>{this.db.prepare("INSERT INTO practice_manual_reviews VALUES(?,?,?,?,?,?,?,?)").run(randomUUID(),id,"completion",null,null,reason,viewer.id,this.time());this.db.prepare("UPDATE practice_tasks SET rewarded=-1 WHERE id=? AND rewarded IS NULL").run(id);});this.syncRewards();return this.view(id);}
 reviewAnswer(id:string,questionId:string,value:unknown,viewer:Viewer){if(!isParent(viewer))throw new HomeworkError(403,"批改更正需要家长核对。");const input=z.object({verdict:z.enum(["correct","wrong","blank","uncertain"]),studentAnswer:z.string().max(2500),expectedAnswer:z.string().max(1500),reason:z.string().trim().min(1).max(500)}).strict().parse(value),row=this.row(id);if(row.status!=="graded"||!row.result)throw new HomeworkError(409,"请先等待批改完成。");const result=JSON.parse(row.result) as PracticeGrade,prior=result.answers.find(a=>a.questionId===questionId);if(!prior)throw new HomeworkError(404,"没有找到这道题。");if(["correct","wrong"].includes(input.verdict)&&(!input.studentAnswer.trim()||!input.expectedAnswer.trim()))throw new HomeworkError(400,"确认对错时，请填写实际作答和核对后的参考答案。");const answer={...prior,parts:undefined,verdict:input.verdict,studentAnswer:input.studentAnswer,expectedAnswer:input.expectedAnswer,confidence:"high" as const,explanation:"家长核对："+input.reason};result.answers=result.answers.map(a=>a.questionId===questionId?answer:a);result.note=result.answers.some(a=>a.verdict==="uncertain"||a.verdict==="blank")?"部分题目已由家长核对，仍有待确认或未作答的题。":"家长已核对更正本次结果。";this.saveGrade(row,result,{questionId,before:prior,after:answer,reason:input.reason,actor:viewer.id});return this.view(id);}

 syncRewards(){for(const r of this.db.prepare("SELECT * FROM practice_tasks WHERE rewarded=-1").all() as PracticeRow[]){const submission=this.db.prepare("SELECT created_at FROM practice_submissions WHERE practice_id=? AND version=?").get(r.id,r.version);const completedAt=submission?Date.parse(String(submission.created_at)):NaN;const points=this.rewards.credit(r.id,r.subject,r.reward_day!,r.actor,{completedAt,backfilled:!Number.isFinite(completedAt)||shanghaiDay(completedAt)!==r.reward_day});this.db.prepare("UPDATE practice_tasks SET rewarded=? WHERE id=? AND rewarded=-1").run(points,r.id);}}
}
