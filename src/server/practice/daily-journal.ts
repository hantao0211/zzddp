import {randomUUID} from "node:crypto";
import {z} from "zod";
import {DaySchema} from "../../domain/calendar";
import type {Viewer} from "../../domain/accounts";
import {dailyChangeSchema,updateLogEntries,type DailyJournalView,type TravelEntry} from "../../domain/season-travel";
import type {ReadingStore} from "../reading/store";
import {HomeworkError} from "../homework/store";
import {parsePracticeUpload} from "./upload";

const journalInput=z.object({
 day:DaySchema,rev:z.number().int().nonnegative(),change:dailyChangeSchema,
 photos:z.array(z.object({name:z.string(),image:z.string()})).max(3).default([])
}).strict();

export class DailyJournalStore{
 constructor(private reading:ReadingStore){
  reading.db.exec(`CREATE TABLE IF NOT EXISTS daily_journals(
    day TEXT PRIMARY KEY,rev INTEGER NOT NULL,entries TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS daily_journal_photos(
    id TEXT PRIMARY KEY,day TEXT NOT NULL,sha TEXT NOT NULL,content BLOB NOT NULL,UNIQUE(day,sha));`);
 }
 view(day:string):DailyJournalView{
  DaySchema.parse(day);
  const db=this.reading.db;
  const row=db.prepare("SELECT rev,entries FROM daily_journals WHERE day=?").get(day);
  const adjacent=db.prepare(`SELECT
   (SELECT max(day) FROM daily_journals WHERE day<? AND entries!='[]') AS prev,
   (SELECT min(day) FROM daily_journals WHERE day>? AND entries!='[]') AS next`).get(day,day);
  return {day,today:this.reading.today(),rev:Number(row?.rev??0),entries:JSON.parse(String(row?.entries??"[]")),
    prev:adjacent?.prev?String(adjacent.prev):undefined,next:adjacent?.next?String(adjacent.next):undefined};
 }
 change(raw:unknown,viewer:Viewer){
  const {day,rev,change,photos}=journalInput.parse(raw);
  if(change.type==="erase"&&photos.length)throw new HomeworkError(400,"删除时不能添加照片。");
  const incoming=photos.length?parsePracticeUpload({photos}):[];
  return this.reading.transaction(()=>{
   const current=this.view(day),db=this.reading.db;
   if(current.rev!==rev)throw new HomeworkError(409,"这一天的日志已更新，请刷新后再试。");
   const entries:TravelEntry[]=current.entries;
   const before=new Set(entries.flatMap(e=>e.photos));
   const ids=incoming.map(photo=>{
    const prior=db.prepare("SELECT id FROM daily_journal_photos WHERE day=? AND sha=?").get(day,photo.sha);
    if(prior)return String(prior.id);
    const id=randomUUID();
    db.prepare("INSERT INTO daily_journal_photos VALUES(?,?,?,?)").run(id,day,photo.sha,photo.bytes);
    return id;
   });
   try{updateLogEntries(entries,change,ids,randomUUID,this.reading.now())}
   catch(error){throw new HomeworkError(409,(error as Error).message)}
   const keep=new Set(entries.flatMap(e=>e.photos));
   for(const id of before)if(!keep.has(id))db.prepare("DELETE FROM daily_journal_photos WHERE day=? AND id=?").run(day,id);
   if(incoming.length&&Number(db.prepare("SELECT sum(length(content)) n FROM daily_journal_photos").get()?.n)>500*1024*1024)
    throw new HomeworkError(409,"日常手记照片空间已满，请家长整理。");
   // Keep the revision even when the last entry is removed, so stale writes cannot recreate it.
   db.prepare("INSERT OR REPLACE INTO daily_journals VALUES(?,?,?)").run(day,rev+1,JSON.stringify(entries));
   this.reading.audit(viewer.id,"daily-journal-"+change.type,day+":"+(rev+1));
   return this.view(day);
  });
 }
}
