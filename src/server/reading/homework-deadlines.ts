import { isParent, type Viewer } from "../../domain/accounts";
import { DaySchema } from "../../domain/calendar";
import { deadlineDay, deadlineMatch, deadlineRule, deadlineTiers, HomeworkDeadlineSettingsSchema, type HomeworkDeadlineRule, type HomeworkDeadlineStatus, type DeadlineSettingsView } from "../../domain/homework-deadlines";
import { HomeworkError } from "../homework/store";
import type { ReadingStore } from "./store";

type Version={id:number;effective_on:string;rules:string};
export class HomeworkDeadlines {
  constructor(private store:ReadingStore){store.db.exec(`
    CREATE TABLE IF NOT EXISTS homework_deadline_versions(id INTEGER PRIMARY KEY AUTOINCREMENT,effective_on TEXT NOT NULL,rules TEXT NOT NULL,created_at TEXT NOT NULL,actor TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS homework_deadline_awards(date TEXT PRIMARY KEY,version INTEGER NOT NULL,rule TEXT NOT NULL,deadline TEXT NOT NULL,completed_at INTEGER NOT NULL,points INTEGER NOT NULL,created_at TEXT NOT NULL);
  `);}
  settings():DeadlineSettingsView{
    const row=this.store.db.prepare("SELECT * FROM homework_deadline_versions ORDER BY id DESC LIMIT 1").get() as Version|undefined;
    return {revision:row?.id??0,rules:row?JSON.parse(row.rules):[],effectiveOn:row?.effective_on??null,today:this.store.today()};
  }
  save(value:unknown,viewer:Viewer){
    if(!isParent(viewer))throw new HomeworkError(403,"请家长设置限时完成加奖。");
    const input=HomeworkDeadlineSettingsSchema.parse(value),s=this.store;
    return s.transaction(()=>{
      if(input.revision!==this.settings().revision)throw new HomeworkError(409,"规则已更新，请重新读取后再保存。");
      s.db.prepare("INSERT INTO homework_deadline_versions(effective_on,rules,created_at,actor) VALUES(?,?,?,?)").run(deadlineDay(s.today(),1),JSON.stringify(input.rules),s.time(),viewer.id);
      s.audit(viewer.id,"homework-deadlines","next-day");return this.settings();
    });
  }
  plan(date:string){
    DaySchema.parse(date);
    const row=this.store.db.prepare("SELECT * FROM homework_deadline_versions WHERE effective_on<=? ORDER BY id DESC LIMIT 1").get(date) as Version|undefined;
    const rule=row?deadlineRule(date,JSON.parse(row.rules)):undefined;
    return row&&rule?{version:row.id,rule}:null;
  }
  /** Caller owns the transaction; the unique date keeps the two tiers exclusive. */
  credit(date:string,completedAt:number){
    const s=this.store,plan=this.plan(date);
    if(!plan||date>s.today()||completedAt>s.now())return 0;
    const tier=deadlineMatch(date,plan.rule,completedAt);if(!tier)return 0;
    const added=s.db.prepare("INSERT OR IGNORE INTO homework_deadline_awards VALUES(?,?,?,?,?,?,?)").run(date,plan.version,JSON.stringify(plan.rule),tier.deadline,completedAt,tier.points,s.time());
    if(!added.changes)return 0;
    const points=s.award("homework-deadline:"+date,date,tier.points,plan.rule.name+" · 限时完成加奖","homework","system",{completedAt,backfilled:false});
    s.audit("system","homework-deadline-awarded",date);return points;
  }
  status(date:string,completedAt?:number):HomeworkDeadlineStatus|undefined{
    const s=this.store;
    const earned=s.db.prepare("SELECT * FROM homework_deadline_awards WHERE date=?").get(date) as {rule:string;points:number;deadline:string;completed_at:number}|undefined;
    if(earned){const rule=JSON.parse(earned.rule) as HomeworkDeadlineRule;const bonus=s.db.prepare("SELECT bonus_points FROM boost_awards WHERE event_key=?").get("homework-deadline:"+date);return{name:rule.name,state:"earned",points:earned.points+Number(bonus?.bonus_points??0),deadline:earned.deadline,completedAt:new Date(earned.completed_at).toISOString(),tiers:deadlineTiers(date,rule)};}
    const plan=this.plan(date);if(!plan)return;
    const tiers=deadlineTiers(date,plan.rule);
    const eligible=completedAt!==undefined&&completedAt<=s.now()?deadlineMatch(date,plan.rule,completedAt):undefined;
    const upcoming=tiers.find(t=>s.now()<Date.parse(t.deadline));
    return {name:plan.rule.name,state:eligible?"waiting":completedAt!==undefined&&!Number.isFinite(completedAt)?"unknown":upcoming?"open":"expired",points:eligible?.points??upcoming?.points??0,deadline:eligible?.deadline??upcoming?.deadline??null,tiers};
  }
}
