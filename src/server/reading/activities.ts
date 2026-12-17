import type { ReadingStore } from "./store";
import { isParent,type Viewer } from "../../domain/accounts";
import { ActivityChangeSchema,ActivityClaimSchema,ActivityRulesSchema,DEFAULT_ACTIVITY_RULES,activityPeriod,weeklyActivity,activityExpired,addDays,type ActivityClaim,type ActivityRule,type ActivityState } from "../../domain/growth-economy";
import { HomeworkError } from "../homework/store";

export class Activities {
 constructor(private store:ReadingStore){store.db.exec(`CREATE TABLE IF NOT EXISTS activity_claims(id TEXT PRIMARY KEY,key TEXT NOT NULL,period TEXT NOT NULL,data TEXT NOT NULL,status TEXT NOT NULL,actor TEXT NOT NULL,created_at TEXT NOT NULL);
 CREATE UNIQUE INDEX IF NOT EXISTS activity_once ON activity_claims(key,period) WHERE status IN ('pending','approved');`);}
 private rules():ActivityRule[]{
  const row=this.store.db.prepare("SELECT value FROM settings WHERE key='activity_rules'").get() as {value:string}|undefined;
  return row?ActivityRulesSchema.parse(JSON.parse(row.value)).rules:structuredClone(DEFAULT_ACTIVITY_RULES);
 }
 state():ActivityState{
  const {store:s}=this,rules=this.rules(),start=s.db.prepare("SELECT value FROM settings WHERE key='activity_start'").get() as {value:string}|undefined;
  const onceKeys=new Set(rules.filter(r=>r.frequency==="once").map(r=>r.key));
  const onceClaims=(s.db.prepare("SELECT key,CASE WHEN SUM(status='approved')>0 THEN 'approved' ELSE 'pending' END AS status FROM activity_claims WHERE status IN ('pending','approved') GROUP BY key").all() as NonNullable<ActivityState["onceClaims"]>).filter(c=>onceKeys.has(c.key));
  return{rules,startOn:start?.value||s.today(),onceClaims,claims:(s.db.prepare("SELECT id FROM activity_claims WHERE status='pending' OR id IN (SELECT id FROM activity_claims ORDER BY CASE WHEN status='pending' THEN 0 ELSE 1 END,rowid DESC LIMIT 200) ORDER BY CASE WHEN status='pending' THEN 0 ELSE 1 END,rowid DESC").all() as {id:string}[]).map(r=>this.claim(r.id))};
 }
 claim(id:string):ActivityClaim{const row=this.store.db.prepare("SELECT data,status FROM activity_claims WHERE id=?").get(id) as {data:string;status:ActivityClaim["status"]}|undefined;if(!row)throw new HomeworkError(404,"没有找到这次活动。");const claim={...JSON.parse(row.data),status:row.status} as ActivityClaim;const bonus=this.store.db.prepare("SELECT bonus_points FROM boost_awards WHERE event_key=?").get("activity:"+id);return{...claim,...(bonus?{points:claim.points+Number(bonus.bonus_points)}:{})};}
 private save(rules:ActivityRule[], viewer:Viewer){
  const current=this.rules();
  for(const rule of rules){
   const before=current.find(r=>r.key===rule.key);
   if(rule.expiresAt&&rule.expiresAt!==before?.expiresAt&&activityExpired(rule,this.store.now()))throw new HomeworkError(400,"请选择未来的截止时间。");
   if(before?.frequency==="once"&&rule.frequency!=="once"&&this.store.db.prepare("SELECT 1 FROM activity_claims WHERE key=? AND status IN ('pending','approved') LIMIT 1").get(rule.key))throw new HomeworkError(409,"这项一次性任务已经提交，不能改为重复任务；请新建活动。");
  }
  this.store.db.prepare("INSERT INTO settings VALUES('activity_rules',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify({rules}));
  this.store.audit(viewer.id,"activity-rules","growth");
  return {rules};
 }
 // Older clients send all four presets together. Never let that form replace a changed catalogue.
 setRules(value:unknown,viewer:Viewer){
  if(!isParent(viewer))throw new HomeworkError(403,"活动奖励需要家长设置。");
  const {rules}=ActivityRulesSchema.parse(value);
  return this.store.transaction(()=>{
   const current=this.rules();
   if(current.length!==rules.length||current.some(r=>!rules.some(v=>v.key===r.key)))throw new HomeworkError(409,"活动列表已更新，请刷新后再试。");
   return this.save(rules.map(r=>({...current.find(v=>v.key===r.key),...r})),viewer);
  });
 }
 changeRule(value:unknown,viewer:Viewer){
  if(!isParent(viewer))throw new HomeworkError(403,"活动奖励需要家长设置。");
  const {before,after}=ActivityChangeSchema.parse(value);
  const key=(before||after)!.key;
  return this.store.transaction(()=>{
   const rules=this.rules(), current=rules.find(r=>r.key===key)??null;
   if(JSON.stringify(current)===JSON.stringify(after))return {rules};
   if(JSON.stringify(current)!==JSON.stringify(before))throw new HomeworkError(409,"这项活动已更新，请刷新后再试。");
   if(after&&rules.some(r=>r.key!==key&&r.title===after.title))throw new HomeworkError(409,"已有同名活动，请换一个名称。");
   if(!current&&after){
    if(DEFAULT_ACTIVITY_RULES.some(r=>r.key===key)||this.store.db.prepare("SELECT 1 FROM audit WHERE action='delete-activity-rule' AND target=?").get(key))throw new HomeworkError(409,"请重新新增活动。");
    return this.save([...rules,after],viewer);
   }
   if(!after)this.store.audit(viewer.id,"delete-activity-rule",key);
   return this.save(after?rules.map(r=>r.key===key?after:r):rules.filter(r=>r.key!==key),viewer);
  });
 }
 submit(value:unknown,viewer:Viewer){const v=ActivityClaimSchema.parse(value),s=this.store;return s.transaction(()=>{
  const old=s.db.prepare("SELECT actor,data FROM activity_claims WHERE id=?").get(v.id) as {actor:string;data:string}|undefined;
  if(old){const claim=this.claim(v.id);if(old.actor!==viewer.id||claim.key!==v.key||claim.date!==v.date||claim.note!==v.note)throw new HomeworkError(409,"这次提交与原记录不同，请刷新。");return claim;}
  const state=this.state(),rule=state.rules.find(r=>r.key===v.key);
  if(!rule?.enabled||!rule.points)throw new HomeworkError(409,"这项活动的奖励暂时关闭了。");
  if(activityExpired(rule,s.now()))throw new HomeworkError(409,"这项活动已过期，不能再提交；截止前提交的记录仍可由家长确认。");
  if(v.date>s.today()||v.date<addDays(s.today(),-7)||v.date<state.startOn)throw new HomeworkError(400,"可以记录今天或最近7天内实际完成的活动，不能提前打卡。");
  s.db.prepare("INSERT OR IGNORE INTO settings VALUES('activity_start',?)").run(state.startOn);
  const period=activityPeriod(rule,v.date);
  if(rule.frequency==="once"&&s.db.prepare("SELECT id FROM activity_claims WHERE key=? AND status IN ('pending','approved') LIMIT 1").get(v.key))throw new HomeworkError(409,"这项一次性任务已经记录过了。");
  if(rule.frequency!=="once"&&s.db.prepare("SELECT id FROM activity_claims WHERE key=? AND json_extract(data,'$.date') BETWEEN ? AND ? AND status IN ('pending','approved')").get(v.key,period,weeklyActivity(rule)?addDays(period,6):period))throw new HomeworkError(409,"这项活动本期已经记录过了。");
  const claim:ActivityClaim={...v,title:rule.title,points:rule.points,period,status:isParent(viewer)?"approved":"pending",parentNote:"",createdAt:s.time(),frequency:rule.frequency??(weeklyActivity(rule)?"weekly":"daily"),...(rule.expiresAt?{expiresAt:rule.expiresAt}:{})};
  s.db.prepare("INSERT INTO activity_claims VALUES(?,?,?,?,?,?,?)").run(v.id,v.key,rule.frequency==="once"?"once":(weeklyActivity(rule)?"week:":"day:")+period,JSON.stringify(claim),claim.status,viewer.id,claim.createdAt);
  if(isParent(viewer))s.award("activity:"+v.id,v.date,rule.points,rule.title,"activity",viewer.id,{completedAt:s.now(),backfilled:v.date!==s.today()});
  s.audit(viewer.id,"activity:"+claim.status,v.id);return this.claim(v.id);
 });}
 decide(id:string,status:"approved"|"rejected",note:string,viewer:Viewer){if(!isParent(viewer))throw new HomeworkError(403,"请家长确认这次活动。");const s=this.store;return s.transaction(()=>{const claim=this.claim(id);if(claim.status===status)return claim;if(claim.status!=="pending")throw new HomeworkError(409,"这次活动已处理，请刷新查看。");const updated={...claim,status,parentNote:note};s.db.prepare("UPDATE activity_claims SET status=?,data=? WHERE id=?").run(status,JSON.stringify(updated),id);if(status==="approved")s.award("activity:"+id,claim.date,claim.points,claim.title,"activity",viewer.id,{completedAt:Date.parse(claim.createdAt),backfilled:claim.date!==new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(claim.createdAt))});s.audit(viewer.id,"activity:"+status,id);return this.claim(id);});}
}
