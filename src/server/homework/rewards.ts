import {summerDay,seasonActive,seasonDayResult,type Season} from "../../domain/season";
import {deadlineMatch} from "../../domain/homework-deadlines";
import {homeworkCompletedAt} from "../../domain/homework-completed-at";
import {homeworkTaskDetail} from "../../domain/homework-task-detail";
import {taskSubmission} from "../../domain/task-submission";
import {shanghaiDay} from "../../domain/homework";
import { record } from "../diagnostics/events";
import { isHomeworkDayComplete } from "../../domain/homework-reward";
import type { HomeworkSnapshot } from "../../domain/homework";
import type { HomeworkStore } from "./store";
import type { ReadingStore } from "../reading/store";

// Both kinds of holiday work are recorded in the same transaction as the daily award.
export function creditSeasonDay(reading:ReadingStore,season:Season,due:string,actor:string){
 const result=seasonDayResult(season,due,reading.today());
 if(!result.complete||!result.points||season.repairs?.[due]!==undefined)return 0;
 return reading.award("homework:"+due,result.actual,result.points,season.calendar.kind+"每日计划奖励 · "+due.slice(5),"homework",actor);
}

/** Recoverable delivery between two private stores. The ledger's unique key is authoritative. */
export class HomeworkRewards {
  private timer?: ReturnType<typeof setInterval>;
  private checked = new Map<string, string>();
  private points?: string;
  readonly startDate: string;
  constructor(private homework: HomeworkStore, private reading: ReadingStore) { this.startDate = reading.enableHomeworkRewards(); }
  vacation(date:string) {
    if(summerDay(date))return true;
    const db=this.reading.db;
    return !!db.prepare("SELECT 1 FROM sqlite_master WHERE name='school_seasons'").get()&&
      !!db.prepare("SELECT 1 FROM school_seasons WHERE json_extract(body,'$.calendar.home')<=? AND json_extract(body,'$.calendar.back')>?").get(date,date);
  }
  tick() {
    const today=this.reading.today();
    const seasons=this.reading.db.prepare("SELECT 1 FROM sqlite_master WHERE name='school_seasons'").get()
      ?this.reading.db.prepare("SELECT body FROM school_seasons").all().map(row=>JSON.parse(String(row.body)) as Season):[];
    const points = JSON.stringify([this.reading.homeworkRewardRules(),this.reading.deadlines.settings().revision,today,seasons.map(s=>[s.id,s.rev])]);
    if (points !== this.points) { this.checked.clear(); this.points = points; }
    const days = this.homework.db.prepare("SELECT date,revision FROM days WHERE date>=? AND date<=? AND status IN ('processed','needs_rescan')").all(this.startDate,today) as { date: string; revision: number }[];
    for (const day of days) {
      const season=seasons.find(s=>seasonActive(s.calendar,day.date));
      if(season||summerDay(day.date))continue;
      const revision = `${day.revision}:${this.homework.completions.revision(day.date)}`;
      if (this.checked.get(day.date) === revision) continue;
      const snapshot = this.homework.snapshot(day.date);
      if (snapshot.pending) continue;
      if (isHomeworkDayComplete(snapshot)) {
        const times=(snapshot.report?.tasks??[]).map(task=>{
          // A parent confirmation records completion, not the actual in-school finish time.
    if(task.schoolCompletion)return NaN;
    if(taskSubmission(task)==="self"||taskSubmission(task)==="receipt"&&task.selfCompletion)return Date.parse(task.selfCompletion?.confirmedAt??"");
          const pages=new Set(homeworkTaskDetail(snapshot,task).homework.photos.map(p=>p.pageId));
          const uploads=snapshot.uploads.filter(u=>u.kind==="homework"&&u.files.some(f=>f.pages.some(p=>pages.has(p.id))));
          return uploads.length?Math.max(...uploads.map(u=>Date.parse(u.createdAt))):NaN;
        });
        const completedAt=times.length&&times.every(Number.isFinite)?Math.max(...times):NaN;
        const receivedAt=homeworkCompletedAt(snapshot),plan=this.reading.deadlines.plan(day.date);
        const onTime=!!plan&&receivedAt<=this.reading.now()&&!!deadlineMatch(day.date,plan.rule,receivedAt);
        this.reading.creditHomework(day.date,day.revision,onTime?{completedAt:receivedAt,backfilled:false}:{completedAt,backfilled:!Number.isFinite(completedAt)||shanghaiDay(completedAt)!==day.date});
        if(!snapshot.dayPlan?.noHomework)this.reading.transaction(()=>this.reading.deadlines.credit(day.date,receivedAt));
      }
      this.checked.set(day.date, revision);
    }
  }
  start() {
    const run = () => { try { this.tick(); } catch { record({ event: "reward.delivery", error: true }); } };
    run(); this.timer = setInterval(run, 5000); this.timer.unref();
  }
  stop() { if (this.timer) clearInterval(this.timer); }
  gardenProgress(snapshot: HomeworkSnapshot) {
    if (snapshot.date !== this.reading.today()) return undefined;
    return {
      homeworkComplete: !snapshot.dayPlan?.noHomework && isHomeworkDayComplete(snapshot),
      readingLogged: this.reading.hasReadingLog(snapshot.date),
      earnedSteps: this.reading.earnedSteps(snapshot.date),
    };
  }
  status(date: string, snapshot?:HomeworkSnapshot) { if(this.vacation(date))return {...this.reading.homeworkRewardStatus(date),eligible:false};
    const timed=this.reading.deadlines.status(date,snapshot&&isHomeworkDayComplete(snapshot)?homeworkCompletedAt(snapshot):undefined);return {...this.reading.homeworkRewardStatus(date),...(timed?{timed}:{})}; }
}
