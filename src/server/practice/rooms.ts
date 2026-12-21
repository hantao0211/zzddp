import { createHash, randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { DaySchema } from "../../domain/calendar";
import { PracticeSubjectSchema, type PracticeSubject, type PracticeGrade } from "../../domain/practice";
import {partLabel} from "../../domain/practice-parts";
import {practiceRates} from "../../domain/practice-room";
import type { TeacherRoom, RoomAdmin, RoomSheet, RoomPaperView } from "../../domain/practice-room";
import { isParent, type Viewer } from "../../domain/accounts";
import { HomeworkError } from "../homework/store";
import type { PracticeStore, PracticeRow } from "./store";
import { checkRoomSlot } from "./room-schema";
import { readRoomPassword, roomLinkProof, saveRoomPassword } from "./room-password";
import type { ParentRequests } from "../../domain/parent-requests";
import { practiceRewardRules } from "../reading/reward-settings";
import { RoomTrials } from "./room-trial";
import { paperContent } from "./paper-content";

const derive = promisify(scrypt);
const token = () => randomBytes(24).toString("hex");
const digest = (value:string) => createHash("sha256").update(value).digest("hex");
const pin = z.string().regex(/^\d{6}$/);
const invite = z.string().regex(/^[a-f0-9]{48}$/);
const id = z.string().uuid();
const amount = z.number().int().min(1).max(500);
const settings = z.object({
  name:z.string().trim().min(1).max(40), starts:DaySchema, ends:DaySchema,
  subjects:z.array(PracticeSubjectSchema).min(1).max(3), answers:z.boolean(), upload:z.boolean()
}).strict();
const adminSchema = z.discriminatedUnion("action", [
  settings.extend({action:z.literal("create"),total:amount,password:pin.optional()}),
  settings.extend({action:z.literal("edit"),id,total:z.number().int().nonnegative().optional(),previousTotal:z.number().int().nonnegative().optional()}),
  z.object({action:z.literal("reveal"),id}).strict(),
  z.object({action:z.literal("reset"),id,password:pin.optional(),request:id.optional()}).strict(),
  z.object({action:z.literal("add"),id,amount,request:id.optional(),nonce:id}).strict(),
  z.object({action:z.literal("deny"),id,request:id}).strict(),
  z.object({action:z.literal("revoke"),id}).strict(),
  z.object({action:z.literal("share"),id,task:id,enabled:z.boolean()}).strict()
]);
type Grant = {id:string;name:string;starts:string;ends:string;invite:string;hash:string;revoked:number;
  subjects:string;total:number;revision:number;answers:number;upload:number};
const forbidden=()=>new HomeworkError(403,"授权无效或已到期，请联系家长。");
const stale=()=>new HomeworkError(409,"申请状态已变，请刷新后查看。");
const limited=()=>new HomeworkError(429,"操作过于频繁，请稍后再试。");
function sheet(r:PracticeRow,store:PracticeStore):RoomSheet {
 const {expired,expiresOn}=store.submissionWindow(r);
 return {expiresOn,
  id:r.id,date:r.date,subject:r.subject,title:r.paper ? JSON.parse(r.paper).title : "",
  state:!r.paper ? r.status==="failed"?"failed":"preparing" :
    expired?"expired":r.version===0?"ready":
    r.status==="queued"||r.status==="grading"?"submitted":
    r.rewarded!==null?"done":r.status==="failed"?"gradingFailed":
    r.status==="graded"?"review":"submitted"
 };
}

function blankStatus(row: PracticeRow) {
  if (row.status !== "graded" || row.rewarded !== null || !row.result || !row.paper) return;
  const {answers} = JSON.parse(row.result) as PracticeGrade;
  const hasUncertain = answers.some(a => a.verdict === "uncertain" || a.parts?.some(p=>p.verdict==="uncertain"));
  const blank = answers.find(a => a.verdict === "blank" || a.parts?.some(p=>p.verdict==="blank"));
  if (!blank) return;
  const index = JSON.parse(row.paper).questions.findIndex((q: {id:string}) => q.id === blank.questionId);
  if (index < 0) return;
  const part = blank.parts?.find(p => p.verdict === "blank");
  return {firstBlank:"第" + (index + 1) + "题" + (part ? partLabel(part) : ""),hasUncertain};
}

export class PracticeRooms {
  readonly trials:RoomTrials;
  constructor(readonly store:PracticeStore){this.trials=new RoomTrials(store);}
  get db(){return this.store.db;}
  get now(){return this.store.reading.now();}
  private grant(id:string){
    const row=this.db.prepare("SELECT * FROM practice_rooms WHERE id=? AND revoked=0").get(id) as Grant|undefined;
    if(!row)throw forbidden();
    return row;
  }
  private active(row:Grant){
    if(row.starts>this.store.today()||row.ends<this.store.today()||row.revoked)throw forbidden();
    return row;
  }
  private limit(key:string,max:number,seconds:number){
    this.db.prepare("DELETE FROM room_attempts WHERE until<=?").run(this.now);
    const hits=this.db.prepare(`INSERT INTO room_attempts VALUES(?,?,1)
      ON CONFLICT(key) DO UPDATE SET hits=hits+1 RETURNING hits`).get(digest(key),this.now+seconds*1000)!;
    if(Number(hits.hits)>max)throw limited();
  }
  private audit(actor:string,action:string,target:string){
    this.db.prepare("INSERT INTO practice_audit VALUES(?,?,?,?,?)").run(randomUUID(),actor,"room:"+action,target,this.store.time());
  }
  private findInvite(code:string){
    const row=this.db.prepare("SELECT * FROM practice_rooms WHERE invite=? AND revoked=0").get(code) as Grant|undefined;
    if(!row||row.ends<this.store.today())throw forbidden();
    return row;
  }
  quickLink(viewer:Viewer,value:unknown){
    if(!isParent(viewer))throw forbidden();
    const room=z.object({id}).strict().parse(value).id;
    return this.store.homework.transaction(()=>{
      const row=this.grant(room);
      if(row.ends<this.store.today())throw forbidden();
      const proof=roomLinkProof(this.store.homework,room,true);
      this.audit(viewer.id,"link",room);
      return {proof};
    });
  }
  async login(value:unknown,ip:string){
    const input=z.union([z.object({invite,password:pin}).strict(),
      z.object({invite,id,proof:z.string().regex(/^[a-f0-9]{64}$/)}).strict()]).parse(value);
    this.limit("ip:"+ip,20,600);
    const row=this.active(this.findInvite(input.invite));
    let current=row;
    if("proof" in input){
      const expected=roomLinkProof(this.store.homework,row.id,false);
      if(input.id!==row.id||!expected||!timingSafeEqual(Buffer.from(input.proof,"hex"),Buffer.from(expected,"hex")))
        throw new HomeworkError(401,"免输链接已失效，请使用新链接或输入托班密码。");
    }else{
      this.limit("login:"+row.id,8,600);
      const hash=await derive(input.password,row.id,32) as Buffer;
      current=this.active(this.grant(row.id));
      if(!timingSafeEqual(hash,Buffer.from(current.hash,"hex")))throw new HomeworkError(401,"密码不正确，请向家长核实。");
    }
    const session=token(),expires=Date.parse(current.ends+"T00:00:00+08:00")+86400000;
    this.db.prepare("DELETE FROM room_sessions WHERE expires<=?").run(this.now);
    this.db.prepare("INSERT INTO room_sessions VALUES(?,?,?)").run(digest(session),row.id,expires);
    this.audit("room:"+row.id,"login",row.id);
    return {session,expires,room:this.state(current)};
  }
  logout(session:string){this.db.prepare("DELETE FROM room_sessions WHERE digest=?").run(digest(session));}
  identity(session:string){
    const r=this.db.prepare("SELECT room FROM room_sessions WHERE digest=? AND expires>?").get(digest(session),this.now);
    if(!r)throw new HomeworkError(401,"请重新输入授权密码。");
    return this.active(this.grant(String(r.room)));
  }
  request(kind:"password"|"quota",value:string,ip:string){
    const row=kind==="password"?this.findInvite(invite.parse(value)):this.identity(value);
    if(this.db.prepare("SELECT 1 FROM room_requests WHERE room=? AND kind=? AND decision IS NULL").get(row.id,kind))return;
    this.limit("request:"+ip+kind,8,3600);
    this.limit("request:"+row.id+kind,1,300);
    this.db.prepare("INSERT INTO room_requests VALUES(?,?,?,?,NULL,NULL)").run(randomUUID(),row.id,kind,this.store.time());
  }
  state(row:Grant):TeacherRoom{
    const rows=this.db.prepare(`SELECT t.*,s.request,u.actor AS submitter FROM room_sheets s JOIN practice_tasks t ON t.id=s.task LEFT JOIN practice_submissions u ON u.practice_id=t.id AND u.version=t.version
      WHERE s.room=? ORDER BY t.rowid DESC`).all(row.id) as (PracticeRow&{request:string|null;submitter:string|null})[];
    const subjects:PracticeSubject[]=JSON.parse(row.subjects);
    const reserved=rows.filter(r=>r.request&&!r.paper&&r.status!=="failed").length;
    const used=rows.filter(r=>r.request&&r.paper).length;
    const pending=!!this.db.prepare("SELECT 1 FROM room_requests WHERE room=? AND kind='quota' AND decision IS NULL").get(row.id);
    const rewardRules=practiceRates(practiceRewardRules(this.store.reading));
    return {offer:this.store.rewards.offer(),rewardRules,dailyPoints:rewardRules.dailyPoints,id:row.id,name:row.name,starts:row.starts,ends:row.ends,subjects,answers:!!row.answers,upload:!!row.upload,
      total:row.total,reserved,available:row.total-used-reserved,revision:row.revision,pending:pending?"quota":null,
      sheets:rows.filter(r=>subjects.includes(r.subject)).map(r=>{
        const ownUpload = row.upload && r.submitter === "room:"+row.id;
        return {...sheet(r,this.store),shared:!r.request,photoVersion:ownUpload?r.version:undefined,
          ...(ownUpload?blankStatus(r):undefined)};
      })};
  }
  pendingRequests(viewer:Viewer):ParentRequests{
    if(!isParent(viewer))throw forbidden();
    const room=this.db.prepare(`SELECT count(*) FILTER(WHERE kind='quota') AS quota,
      count(*) FILTER(WHERE kind='password') AS password
      FROM room_requests q JOIN practice_rooms r ON r.id=q.room
      WHERE decision IS NULL AND r.revoked=0 AND r.ends>=?`).get(this.store.today())!;
    const rewards=this.store.reading.db.prepare(`SELECT
      (SELECT count(*) FROM redemptions WHERE status='pending') AS shop,
      (SELECT count(*) FROM wishes WHERE status='pending') AS wishes,
      (SELECT count(*) FROM activity_claims WHERE status='pending') AS activities`).get()!;
    const season=this.store.reading.db.prepare("SELECT 1 FROM sqlite_master WHERE name='school_seasons'").get()
      ? this.store.reading.db.prepare("SELECT body FROM school_seasons").all().reduce((n,row)=>{
        const s=JSON.parse(String(row.body)) as import("../../domain/season").Season;
        return n+Number(!!s.proposed)+s.tasks.filter(t=>t.pending).length+Object.values(s.stamps).filter(t=>!t.approved&&!t.returned).length;
      },0):0;
    return {...(season?{season}:{}),quota:Number(room.quota),password:Number(room.password),shop:Number(rewards.shop),
      wishes:Number(rewards.wishes),activities:Number(rewards.activities)};
  }
  pendingCount(viewer:Viewer){
    if(!isParent(viewer))throw forbidden();
    return Number(this.db.prepare(`SELECT COUNT(*) n FROM room_requests q JOIN practice_rooms r ON r.id=q.room
      WHERE decision IS NULL AND revoked=0 AND ends>=?`).get(this.store.today())!.n);
  }
  recommend(session:string){
    const state=this.state(this.identity(session));
    const subjects=state.subjects.filter(s=>!state.sheets.some(t=>t.subject===s&&t.state==="preparing"));
    const weights=subjects.map(subject=>{
      const weight=this.store.selectSources(subject)[0]?.weight;
      return {subject,weight,unused:state.sheets.some(s=>s.subject===subject&&s.state==="ready")};
    }).filter(x=>x.weight!==undefined).sort((a,b)=>Number(a.unused)-Number(b.unused)||b.weight!-a.weight!);
    if(!weights.length)throw new HomeworkError(409,"当前暂无可推荐的新练习，请先看看已有题单。");
    return {subject:weights[0].subject};
  }
  admin(viewer:Viewer):RoomAdmin{
    if(!isParent(viewer))throw forbidden();
    const rooms=(this.db.prepare(`SELECT r.*,p.room IS NOT NULL AS saved FROM practice_rooms r
      LEFT JOIN room_passwords p ON p.room=r.id ORDER BY r.rowid DESC`).all() as (Grant&{saved:number})[])
      .map(row=>({...this.state(row),invite:row.invite,revoked:!!row.revoked,canRevealPassword:!!row.saved&&!row.revoked}));
    const requests=this.db.prepare(`SELECT q.id,q.room,q.kind,q.created FROM room_requests q JOIN practice_rooms r ON r.id=q.room
      WHERE decision IS NULL AND revoked=0 AND ends>=? ORDER BY q.rowid DESC`).all(this.store.today()) as RoomAdmin["requests"];
    const family=(this.db.prepare("SELECT * FROM practice_tasks WHERE room_slot='' AND paper IS NOT NULL ORDER BY rowid DESC LIMIT 60").all() as PracticeRow[]).map(r=>sheet(r,this.store));
    return {rooms,requests,today:this.store.today(),family};
  }
  async manage(viewer:Viewer,value:unknown){
    if(!isParent(viewer))throw forbidden();
    const v=adminSchema.parse(value);
    const room=v.action==="create"?randomUUID():v.id;
    if(v.action==="reveal"){
      const password=readRoomPassword(this.store.homework,room,this.grant(room).hash);
      this.audit(viewer.id,v.action,room);
      return {id:room,password};
    }
    const password=v.action==="create"||v.action==="reset"?v.password??String(randomInt(100000,1000000)):undefined;
    const hash=password?(await derive(password,room,32) as Buffer).toString("hex"):null;
    this.store.homework.transaction(()=>{
      if(v.action!=="create")this.grant(room);
      if("request" in v&&v.request){
        const change=this.db.prepare(`UPDATE room_requests SET decision=?,actor=? WHERE id=? AND room=? AND decision IS NULL
          AND (kind=? OR ?='deny')`).run(v.action,viewer.id,v.request,room,v.action==="reset"?"password":"quota",v.action);
        if(!change.changes)throw stale();
      }
      if(v.action==="create"||v.action==="edit"){
        if(v.ends<v.starts||v.ends<this.store.today())throw new HomeworkError(400,"结束日期不能早于今天或开始日期。");
        const fields=[v.name,v.starts,v.ends,JSON.stringify([...new Set(v.subjects)]),Number(v.answers),Number(v.upload)];
        if(v.action==="create")this.db.prepare(`INSERT INTO practice_rooms
          (name,starts,ends,subjects,answers,upload,id,invite,hash,total) VALUES(?,?,?,?,?,?,?,?,?,?)`).run(...fields,room,token(),hash,v.total);
        else {
          const current=this.grant(room);
          const total=v.total??current.total;
          if(v.total!==undefined&&v.previousTotal!==current.total)throw stale();
          if(total>Math.max(500,current.total))throw new HomeworkError(400,"一次最多设置 500 份。");
          if(total<current.total){
            const used=current.total-this.state(current).available;
            if(total<used)throw new HomeworkError(409,`已出题和正在出题共 ${used} 份，最大出题份数不能低于 ${used} 份。`);
          }
          this.db.prepare("UPDATE practice_rooms SET name=?,starts=?,ends=?,subjects=?,answers=?,upload=?,total=?,revision=revision+1 WHERE id=?").run(...fields,total,room);
          this.db.prepare("DELETE FROM room_trials WHERE room=? AND (subject NOT IN (SELECT value FROM json_each(?)) OR (?=0 AND version>0))")
            .run(room,JSON.stringify(v.subjects),Number(v.upload));
        }
      }else if(v.action==="reset"){
        this.db.prepare("UPDATE practice_rooms SET hash=? WHERE id=?").run(hash,room);
      }else if(v.action==="add"){
        if(!v.request&&!this.db.prepare("INSERT OR IGNORE INTO room_requests VALUES(?,?, 'quota',?,'add',?)").run(v.nonce,room,this.store.time(),viewer.id).changes)throw stale();
        this.db.prepare("UPDATE practice_rooms SET total=total+? WHERE id=?").run(v.amount,room);
      }else if(v.action==="revoke"){
        this.db.prepare("UPDATE practice_rooms SET revoked=1 WHERE id=?").run(room);
        this.db.prepare("DELETE FROM room_passwords WHERE room=?").run(room);
        this.db.prepare("DELETE FROM room_trials WHERE room=?").run(room);
      }else if(v.action==="share"){
        const task=this.store.row(v.task);
        if(task.room_slot||!task.paper||!JSON.parse(this.grant(room).subjects).includes(task.subject))throw forbidden();
        if(v.enabled)this.store.requireActive(task);
        if(v.enabled)this.db.prepare("INSERT OR IGNORE INTO room_sheets VALUES(?,?,NULL)").run(room,v.task);
        else this.db.prepare("DELETE FROM room_sheets WHERE room=? AND task=? AND request IS NULL").run(room,v.task);
        this.db.prepare("UPDATE practice_rooms SET revision=revision+1 WHERE id=?").run(room);
      }
      if(password&&hash)saveRoomPassword(this.store.homework,room,hash,password);
      if(v.action==="reset"||v.action==="revoke"){
        this.db.prepare("DELETE FROM room_sessions WHERE room=?").run(room);
        this.db.prepare("DELETE FROM room_links WHERE room=?").run(room);
      }
      this.audit(viewer.id,v.action+(v.action==="add"?":"+v.amount:""),room);
    });
    return {id:room,password};
  }
  generate(session:string,value:unknown){
    const input=z.object({subject:PracticeSubjectSchema,request:id,revision:z.number().int().nonnegative(),confirmed:z.boolean()}).strict().parse(value);
    return this.store.homework.transaction(()=>{
      const row=this.identity(session);
      const state=this.state(row);
      if(!state.subjects.includes(input.subject))throw forbidden();
      const existing=this.db.prepare("SELECT task FROM room_sheets WHERE room=? AND request=?").get(row.id,input.request);
      if(existing)return String(existing.task);
      if(state.revision!==input.revision)throw stale();
      const same=state.sheets.filter(s=>s.subject===input.subject);
      const current=same.find(s=>s.state==="preparing");
      if(current)return current.id;
      if(!input.confirmed&&same.some(s=>s.state==="ready"))throw new HomeworkError(409,"已有未使用的同科练习，请先确认是否要出新卷。");
      if(!checkRoomSlot(this.store.homework,row.id,this.store.today()))throw new HomeworkError(409,"额度已用完，请向家长申请追加。");
      const failures=this.db.prepare(`SELECT COUNT(*) n FROM room_sheets s JOIN practice_tasks t ON t.id=s.task
        WHERE s.room=? AND t.status='failed' AND t.paper IS NULL AND t.updated_at>?`)
        .get(row.id,new Date(this.now-600000).toISOString());
      if(Number(failures?.n)>=3)throw new HomeworkError(429,"连续出题失败，请十分钟后再试或联系家长。");
      const task=this.store.enqueuePractice(input.subject,"room:"+row.id,row.id);
      this.db.prepare("INSERT INTO room_sheets VALUES(?,?,?)").run(row.id,task,input.request);
      this.db.prepare("UPDATE practice_rooms SET revision=revision+1 WHERE id=?").run(row.id);
      this.audit("room:"+row.id,"generate",task);
      return task;
    });
  }
  access(session:string,task:string,permission?:"upload"|"answers"){
    const row=this.identity(session);
    if(permission&&!row[permission])throw forbidden();
    if(!this.db.prepare("SELECT 1 FROM room_sheets WHERE room=? AND task=?").get(row.id,task))throw forbidden();
    const item=this.store.row(task);
    if(!JSON.parse(row.subjects).includes(item.subject)||!item.paper)throw forbidden();
    this.store.requireActive(item);
    return {row,item};
  }
  document(session:string,task:string,answers:boolean){
    const row=this.identity(session);
    if(answers&&!row.answers)throw forbidden();
    const trial=this.trials.document(row,task);
    if(trial)return {...trial,trial:true};
    const {item}=this.access(session,task,answers?"answers":undefined);
    return {id:item.id,date:item.date,paper:paperContent(item,answers),trial:false};
  }
  original(session:string,task:string,version:number,pagesOnly=false):RoomPaperView{
    const grant=this.identity(session);
    if(!grant.upload)throw forbidden();
    const data=this.trials.document(grant,task)?this.trials.original(grant,task,version):this.formalPhotos(session,task,version,pagesOnly);
    // Never include expected answers, source questions, paths or other attempts.
    const result:PracticeGrade|null=data.result?JSON.parse(data.result):null;
    return {photos:data.photos,answers:result?.answers.map(({questionId,verdict,mark,parts})=>({
      questionId,verdict,mark,
      ...(parts?.length ? {parts:parts.map(({sub,blank,verdict,mark})=>({sub,blank,verdict,mark}))} : {})
    }))??[]};
  }
  originalPage(session:string,task:string,version:number,photo:string){
    const {photos}=this.formalPhotos(session,task,version,true);
    if(!photos.some(p=>p.id===photo))throw forbidden();
    return this.store.photo(photo).bytes;
  }
  private formalPhotos(session:string,task:string,version:number,pagesOnly:boolean){
    const {item,row}=this.access(session,task,"upload");
    if(item.version!==version||!this.db.prepare("SELECT 1 FROM practice_submissions WHERE practice_id=? AND version=? AND actor=?")
      .get(task,version,"room:"+row.id))throw forbidden();
    const photos=this.store.currentPhotos(item).map(({id})=>pagesOnly?{id}:{id,image:this.store.photo(id).bytes.toString("base64")});
    return {photos,result:item.status==="graded"?item.result:null};
  }
  restore(session:string,task:string,value:unknown){
    const grant=this.identity(session);
    if(!grant.upload||!this.trials.document(grant,task))throw forbidden();
    this.limit("restore:"+grant.id,10,600);
    this.trials.restore(grant,task,value);
  }
  allowSubmit(session:string,task:string){
    const row=this.identity(session);
    if(!row.upload)throw forbidden();
    if(!this.trials.document(row,task))this.access(session,task,"upload");
  }
  submit(session:string,task:string,value:unknown){
    const grant=this.identity(session);
    if(this.trials.document(grant,task)){
      if(!grant.upload)throw forbidden();
      this.store.homework.transaction(()=>{
        this.trials.submit(grant,task,value);
        this.limit("trial:"+grant.id,3,600);
      });
      return;
    }
    const {row,item}=this.access(session,task,"upload");
    if(item.version>0)throw new HomeworkError(409,"已有答卷，补交或更换照片请联系家长。");
    const actor="room:"+row.id;
    this.store.submit(task,value,{id:actor,role:"child",username:actor,name:"托班"});
    this.audit(actor,"submit",task);
  }
}
