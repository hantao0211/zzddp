import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recapRange } from "../src/domain/growth-recap";
import { HomeworkStore } from "../src/server/homework/store";
import { ReadingStore } from "../src/server/reading/store";
import { PracticeStore } from "../src/server/practice/store";
import { growthRecap } from "../src/server/practice/growth-recap";

test("成长小结跨年周、闰月及学期界线连续",()=>{
  assert.deepEqual(recapRange("week","2027-01-01"),{start:"2026-12-28",end:"2027-01-03",next:"2027-01-04",previous:"2026-12-27"});
  assert.equal(recapRange("month","2024-02-29").end,"2024-02-29");
  assert.equal(recapRange("term","2027-01-31").start,"2026-09-01");
  assert.equal(recapRange("term","2027-02-01").end,"2027-08-31");
});

test("小结只统计期间有效作答，部分卷已判题计入正确率，签名和存疑排除，阅读去重并排除删除与兑换",()=>{
  const dir=mkdtempSync(join(tmpdir(),"recap-"));
  const homework=new HomeworkStore(join(dir,"learning")),reading=new ReadingStore(join(dir,"reading"));
  try {
    const store=new PracticeStore(homework,reading), date="2026-11-25";
    const q=(verdict:string)=>({label:"1",question:"计算。",verdict,kind:"objective"});
    const put=homework.db.prepare("INSERT INTO grading_runs(id,date,primary_page_id,source,active,status,result,created_at,updated_at) VALUES(?,?,'p',?,?,'done',?,'','')");
    function run(id:string,day:string,active:number,scopeComplete:boolean,questions:unknown[]){
      put.run(id,day,JSON.stringify({subject:"数学"}),active,JSON.stringify({scopeComplete,questions}));
    }
    run("latest",date,1,true,[q("correct"),q("wrong"),q("passedWithNote"),q("blank"),{...q("wrong"),label:"家长签名",question:"请家长签名。"}]);
    run("partial",date,1,false,[q("correct"),q("wrong")]);
    run("old",date,0,true,[q("wrong")]);run("previous","2026-10-30",1,true,[q("wrong")]);
    const log=reading.db.prepare(`INSERT INTO logs(id,book_id,version,date,start_page,end_page,minutes,summary,chapter,reflection,excerpt,actor_id,backfilled,created_at,updated_at,review_status,input_hash)
      VALUES(?,'book',1,?,1,3,10,'','','','','a',0,'','','done','')`);
    for(const [id,day] of [["a",date],["b",date],["c","2026-11-24"],["deleted",date],["prior","2026-10-31"]])log.run(id,day);
    reading.db.prepare("INSERT INTO deleted_reading_logs VALUES('deleted',1,'a','')").run();
    reading.db.prepare("INSERT INTO audit VALUES('mark','a','book-status:finished','book','2026-11-30T20:00:00Z')").run();
    reading.award("earned",date,4,"","daily","a");reading.award("redeem:done",date,-3,"","redeem","a");
    const result=growthRecap(store,"2026-11-01","2026-11-30");
    assert.deepEqual(result.subjects,[{subject:"数学",judged:4,correct:2,denominator:4,partialJudged:2,pending:1}]);
    assert.deepEqual({...result.reading},{books:1,minutes:30,days:2,finished:0});
    assert.deepEqual(result.dailyMinutes.map(r=>({...r})),[{date:"2026-11-24",minutes:10},{date,minutes:20}]);
    const redeem=reading.db.prepare("INSERT INTO redemptions VALUES(?, 'card','电影',?,?, 'child',?,?)");
    redeem.run("done",3,"fulfilled",date,date);
    reading.db.prepare("UPDATE ledger SET created_at=? WHERE event_key IN ('earned','redeem:done')").run(date);
    reading.award("before","2026-08-29",6,"活动","activity","child");
    reading.db.prepare("UPDATE ledger SET created_at='2026-08-29' WHERE event_key='before'").run();
    reading.db.prepare("INSERT INTO wishes(id,title,description,actor_id,status,created_at,updated_at) VALUES('wish','去野餐','','child','approved',?,?)").run(date,date);
    reading.db.prepare("INSERT INTO audit VALUES('wish-approved','parent','wish:approved','wish',?)").run(date);
    const week=growthRecap(store,"2026-11-23",date,"week");
    assert.equal(week.spent,3);assert.equal(week.previousBalance,6);assert.equal(week.balance,7);
    assert.match(week.wish!,/去野餐/);
    assert.equal(growthRecap(store,"2026-09-01",date,"term").previousTerm,null);
    reading.award("past","2026-02-02",5,"阅读","daily","child");
    const term=growthRecap(store,"2026-09-01",date,"term");
    assert.deepEqual(term.previousTerm,{start:"2026-02-01",end:"2026-04-27",earned:5,spent:0});
    assert.equal(result.steps,4);
    homework.db.prepare("INSERT INTO exams VALUES('exam',?,?, '')").run(JSON.stringify({date,subject:"英语"}),date);
    homework.db.exec("INSERT INTO exam_pages(id,exam_id,number,sha,bytes,status,coverage) VALUES('page','exam',1,'x',4,'done','complete')");
    homework.db.prepare("INSERT INTO exam_questions VALUES('one','page',?,'wrong',1)").run(JSON.stringify(q("wrong")));
    homework.db.prepare(`INSERT INTO practice_tasks(id,date,subject,status,stage,profile,sources,result,version,actor,created_at,updated_at)
      VALUES('practice',?,'英语','graded','grading','{}','[]',?,2,'a','','')`).run(date,JSON.stringify({scopeComplete:true}));
    const answer=homework.db.prepare("INSERT INTO practice_results VALUES('practice',?,?,'英语','curricular','[]',?,?)");
    answer.run("new",2,JSON.stringify(q("correct")),date);answer.run("old",1,JSON.stringify(q("wrong")),date);
    const english=()=>growthRecap(store,date,date).subjects.find(s=>s.subject==="英语");
    assert.deepEqual(english(),{subject:"英语",judged:2,denominator:2,correct:1,partialJudged:0,pending:0});
    homework.db.exec("UPDATE exam_pages SET coverage='partial'");
    assert.equal(english()?.denominator,2);assert.equal(english()?.partialJudged,1);
    homework.db.exec("UPDATE exams SET metadata='{}'");
    assert.equal(english()?.judged,1);
    assert.equal(growthRecap(store,"2026-12-01","2026-12-31").reading.finished,0);
  } finally {homework.close();reading.close();rmSync(dir,{recursive:true,force:true});}
});

test("书架补录按实际读完时间归期，月份不猜到某一周",()=>{
  const dir=mkdtempSync(join(tmpdir(),"recap-finish-"));
  const reading=new ReadingStore(join(dir,"reading"),()=>Date.UTC(2026,10,27));
  const homework=new HomeworkStore(join(dir,"learning"));
  try {
    const store=new PracticeStore(homework,reading);
    const old=reading.addBook({title:"旧书",shelfStatus:"finished"},"actor");
    const metadata={title:old.title,revision:old.revision};
    const corrected=reading.editBook(old.id,{...metadata,finishedOn:"2026-07"},"actor");
    reading.editBook(old.id,{title:"旧书修订名",revision:corrected.revision},"actor");
    reading.addBook({title:"记得日期",shelfStatus:"finished",finishedOn:"2026-07-12"},"actor");
    const recent=reading.addBook({title:"本月读完",shelfStatus:"finished",finishedOn:"2026-11"},"actor");
    reading.setShelfStatus(recent.id,"reading","actor"); // 重读不改变已确认的历史日期
    const stray=reading.addBook({title:"误操作",shelfStatus:"finished"},"actor");
    reading.setShelfStatus(stray.id,"wanted","actor");
    assert.equal(growthRecap(store,"2026-07-01","2026-07-31","month").reading.finished,2);
    assert.equal(growthRecap(store,"2026-07-06","2026-07-12","week").reading.finished,1);
    assert.equal(growthRecap(store,"2026-02-01","2026-08-31","term").reading.finished,2);
    assert.equal(growthRecap(store,"2026-11-23","2026-11-27","week").reading.finished,0);
    assert.equal(growthRecap(store,"2026-11-01","2026-11-27","month").reading.finished,1);
    assert.throws(()=>reading.editBook(old.id,{...metadata,finishedOn:"2026-08"},"actor"));
    assert.throws(()=>reading.addBook({title:"无效",shelfStatus:"finished",finishedOn:"2026-02-29"},"actor"));
    assert.throws(()=>reading.addBook({title:"未来",shelfStatus:"finished",finishedOn:"2026-12"},"actor"));
  } finally {homework.close();reading.close();rmSync(dir,{recursive:true,force:true});}
});

test("商城扣账当期计入用掉，审批和兑现不重复计数，跨期返还按实退金额归期",()=>{
  const dir=mkdtempSync(join(tmpdir(),"recap-shop-"));
  const homework=new HomeworkStore(join(dir,"learning")),reading=new ReadingStore(join(dir,"reading"));
  try {
    const store=new PracticeStore(homework,reading);
    const insert=reading.db.prepare("INSERT INTO redemptions VALUES(?, 'card', ?, ?, 'pending', 'child', ?, ?)");
    const day="2026-08-31",next="2026-09-01";
    insert.run("one","电影",15,day,day);
    insert.run("two","购物卡",3,day,day);
    reading.award("redeem:one",day,-15,"","redeem","child");
    reading.award("redeem:two",day,-3,"","redeem","child");
    const totals=()=>growthRecap(store,day,day);
    for(const status of ["pending","approved","fulfilled"]){
      reading.db.prepare("UPDATE redemptions SET status=?,updated_at=? WHERE id='one'").run(status,next);
      assert.deepEqual(totals().spentBy,[{label:"电影",amount:15},{label:"购物卡",amount:3}]);
      assert.equal(totals().spent,18);
    }
    reading.db.prepare("UPDATE redemptions SET status='rejected',updated_at=? WHERE id='two'").run(next);
    reading.award("refund:two",next,2,"","refund","parent");
    const later=growthRecap(store,next,next,"month");
    assert.equal(later.spent,0);
    assert.equal(later.steps,0);
    assert.deepEqual(later.refundedBy,[{label:"购物卡",amount:2}]);
    assert.deepEqual(totals().refundedBy,[]);
    assert.equal(totals().spent,18);
    assert.equal(growthRecap(store,next,"2027-01-31","term").previousTerm?.spent,18);
  } finally {homework.close();reading.close();rmSync(dir,{recursive:true,force:true});}
});
