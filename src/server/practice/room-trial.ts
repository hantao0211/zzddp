import {createHash,randomUUID} from "node:crypto";
import type {PracticeGrade,PracticePaper,PracticeSubject} from "../../domain/practice";
import type {RoomTrial} from "../../domain/practice-room";
import {HomeworkError} from "../homework/store";
import {parsePracticeUpload} from "./upload";
import type {PracticeStore} from "./store";

// These samples have no dependency on a child's mistakes, textbook, or profile.
const samples:Record<PracticeSubject,[string,string,string][]>={
  数学:[
    ["36 + 47 = ____","83","先算 36 + 40，再加 7。"],
    ["8 × 7 = ____","56","根据乘法口诀七八五十六。"],
    ["48 本书平均分给 6 个小组，每组分到 ____ 本。","8","48 ÷ 6 = 8（本）。"]
  ],
  语文:[
    ["补全成语：画龙点____。","睛","画龙点睛，最后一字是眼睛的“睛”。"],
    ["选字填空（晴、情）：今天是个大____天。","晴","天气晴朗，用日字旁的“晴”。"],
    ["补全诗句：床前明月光，疑是地上____。","霜","这句出自李白的《静夜思》。"]
  ],
  英语:[
    ["填入 am、is 或 are：I ____ a student.","am","主语是 I，搭配 am。"],
    ["填入 a 或 an：It is ____ apple.","an","apple 的发音以元音开头，前面用 an。"],
    ["写出括号中单词的复数形式：I have two ____ (book).","books","two 表示两个，book 的复数是 books。"]
  ]
};
function sample(subject:PracticeSubject):PracticePaper{
  return {title:"测试练习 · 不计奖励",subject,questions:samples[subject].map(([question,answer,explanation],i)=>({
    id:"q"+(i+1),sourceMistakeIds:[],knowledgePoint:"测试练习",question,answer,explanation,estimatedMinutes:1
  }))};
}
type Trial={hasPhotos:number;id:string;room:string;subject:PracticeSubject;date:string;paper:string;status:"ready"|"queued"|"grading"|"failed"|"graded";
  photos:string|null;fingerprint:string|null;result:string|null;version:number};
type Access={id:string;subjects:string;answers:number;upload:number};
export type TrialImage={fileId:string;mimeType:"image/jpeg";base64:string};

const fingerprintOf=(files:{sha:string}[])=>createHash("sha256").update(files.map(p=>p.sha).sort().join(",")).digest("hex");

// Keep one reusable sheet per grant in a separate table. It never enters
// practice_tasks, practice_results, source selection, or reward settlement.
export class RoomTrials{
  constructor(private store:PracticeStore){}
  private get db(){return this.store.db;}
  private get(row:Access){
    const t=this.db.prepare("SELECT id,room,subject,date,paper,status,fingerprint,result,version,photos IS NOT NULL AS hasPhotos FROM room_trials WHERE room=?").get(row.id) as Trial|undefined;
    if(t&&JSON.parse(row.subjects).includes(t.subject))return t;
  }
  open(row:Access){
    const existing=this.get(row);
    if(!existing){
      const subjects:PracticeSubject[]=JSON.parse(row.subjects);
      const subject=subjects.includes("数学")?"数学":subjects[0];
      this.db.prepare("INSERT OR REPLACE INTO room_trials(room,id,subject,date,paper) VALUES(?,?,?,?,?)")
        .run(row.id,randomUUID(),subject,this.store.today(),JSON.stringify(sample(subject)));
    }
    return this.view(row)!;
  }
  view(row:Access):RoomTrial|undefined{
    const t=this.get(row);
    if(!t)return;
    const paper=JSON.parse(t.paper) as PracticePaper;
    const result:PracticeGrade|undefined=t.result&&row.upload?JSON.parse(t.result):undefined;
    return {id:t.id,subject:t.subject,title:paper.title,date:t.date,
      state:t.status==="graded"?"done":t.status==="failed"?"failed":t.status==="ready"?"ready":"submitted",
      photoVersion:row.upload&&t.hasPhotos?t.version:undefined,
      needsOriginal:result&&!t.hasPhotos?true:undefined,
      results:result?.answers.map((a,i)=>({question:paper.questions[i].question,verdict:a.verdict,
        studentAnswer:a.studentAnswer,...(row.answers?{answer:paper.questions[i].answer,explanation:paper.questions[i].explanation}:{})}))};
  }
  document(row:Access,id:string){
    const t=this.get(row);
    if(t?.id===id)return {id,date:t.date,paper:JSON.parse(t.paper) as PracticePaper};
  }
  original(row:Access,id:string,version:number){
    const t=this.get(row);
    if(!row.upload||t?.id!==id||!t.hasPhotos||t.version!==version)throw new HomeworkError(403,"答卷已变化，请刷新托班小练习页面。");
    const data=this.db.prepare("SELECT photos FROM room_trials WHERE room=? AND id=? AND version=?").get(row.id,id,version)!;
    const images=JSON.parse(String(data.photos)) as TrialImage[];
    return {photos:images.map(p=>({id:p.fileId,image:p.base64})),result:t.status==="graded"?t.result:null};
  }
  // Older trials kept a hash and the grade but discarded the image bytes.
  // Only reattach an exact match. A multi-page hash cannot prove page order.
  restore(row:Access,id:string,value:unknown){
    const t=this.get(row);
    if(!row.upload||t?.id!==id||t.hasPhotos||!t.result||t.status!=="graded")
      throw new HomeworkError(409,"当前测试卷无需补回照片，请刷新托班小练习页面。");
    const files=parsePracticeUpload(value);
    if(fingerprintOf(files)!==t.fingerprint)
      throw new HomeworkError(409,"和上次提交的照片不一致。请选择当时的原照片，保留原有批改结果。");
    const grade=JSON.parse(t.result) as PracticeGrade;
    const ids=new Set(grade.answers.flatMap(a=>a.evidenceIds));
    const images:TrialImage[]=files.map(p=>({
      fileId:files.length===1&&ids.size===1?[...ids][0]:randomUUID(),
      mimeType:"image/jpeg",base64:p.bytes.toString("base64")
    }));
    this.db.prepare("UPDATE room_trials SET photos=? WHERE room=? AND id=? AND version=? AND photos IS NULL")
      .run(JSON.stringify(images),row.id,id,t.version);
  }
  submit(row:Access,id:string,value:unknown){
    const t=this.get(row);
    if(t?.id!==id||!row.upload)throw new HomeworkError(403,"请检查测试卷和上传权限。");
    if(t.status==="queued"||t.status==="grading")throw new HomeworkError(409,"测试卷正在批改，无需重复提交。");
    const files=parsePracticeUpload(value);
    const fingerprint=fingerprintOf(files);
    if(t.status==="graded"&&fingerprint===t.fingerprint)throw new HomeworkError(409,"这份测试答卷已有批改结果，无需重复上传。");
    const images:TrialImage[]=files.map(p=>({fileId:randomUUID(),mimeType:"image/jpeg",base64:p.bytes.toString("base64")}));
    this.db.prepare("UPDATE room_trials SET status='queued',photos=?,fingerprint=?,result=NULL,version=version+1 WHERE id=?")
      .run(JSON.stringify(images),fingerprint,id);
  }
  check(id:string){
    const today=this.store.today();
    if(!this.db.prepare(`SELECT 1 FROM room_trials t JOIN practice_rooms r ON r.id=t.room
      WHERE t.id=? AND t.status='grading' AND r.revoked=0 AND r.upload=1 AND r.starts<=? AND r.ends>=?
        AND EXISTS (SELECT 1 FROM json_each(r.subjects) WHERE value=t.subject)`).get(id,today,today))
      throw new HomeworkError(403,"测试练习授权已变更。");
  }
  async tick(grade:(job:{id:string;subject:PracticeSubject;paper:PracticePaper;images:TrialImage[];version:number})=>Promise<PracticeGrade>){
    const job=this.db.prepare(`UPDATE room_trials SET status='grading' WHERE room=(
      SELECT room FROM room_trials WHERE status='queued' ORDER BY rowid LIMIT 1) RETURNING *`).get() as Trial|undefined;
    if(!job)return false;
    try{
      this.check(job.id);
      const result=await grade({id:job.id,subject:job.subject,paper:JSON.parse(job.paper),images:JSON.parse(job.photos!),version:job.version});
      this.check(job.id);
      this.db.prepare("UPDATE room_trials SET status='graded',result=? WHERE id=? AND version=?")
        .run(JSON.stringify(result),job.id,job.version);
    }catch(e){
      this.db.prepare("UPDATE room_trials SET status='failed',photos=NULL WHERE id=? AND version=?").run(job.id,job.version);
      throw e;
    }
    return true;
  }
}
