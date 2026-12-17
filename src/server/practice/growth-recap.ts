import { addDays } from "../../domain/growth-economy";
import { recapRange, type GrowthRecap, type SubjectRecap, type RecapPeriod, type StepTotal } from "../../domain/growth-recap";
import { isSignatureRecord } from "../../domain/grading-signature";
import type { PracticeStore } from "./store";

export function growthRecap(store: PracticeStore, start: string, end: string, period?: RecapPeriod): GrowthRecap {
  const subjects = new Map<string, SubjectRecap>();
  function count(subject: string, verdict: string, complete: boolean) {
    const judged = verdict === "correct" || verdict === "wrong";
    if (!judged && verdict !== "uncertain" && verdict !== "passedWithNote") return;
    const row = subjects.get(subject) ?? { subject, judged: 0, correct: 0, denominator: 0, partialJudged: 0, pending: 0 };
    if (judged) {
      row.judged++;
      row.denominator++;
      if (verdict === "correct") row.correct++;
      if (!complete) row.partialJudged++;
    } else row.pending++;
    subjects.set(subject, row);
  }
  // Active grading runs and current per-question results already contain confirmed parent edits.
  const homework = store.db.prepare(`SELECT json_extract(r.source,'$.subject') subject,
    json_extract(r.result,'$.scopeComplete') complete, q.value item
    FROM grading_runs r, json_each(r.result,'$.questions') q
    WHERE r.active=1 AND r.status='done' AND r.date BETWEEN ? AND ?`).iterate(start,end);
  for (const row of homework) {
    const q = JSON.parse(String(row.item));
    if (q.kind !== "subjective" && !isSignatureRecord(q)) count(String(row.subject || "待分科"),q.verdict,!!row.complete);
  }
  const exams = store.db.prepare(`SELECT json_extract(e.metadata,'$.subject') subject, q.verdict, q.payload,
    NOT EXISTS (SELECT 1 FROM exam_pages other WHERE other.exam_id=e.id AND (other.status!='done' OR other.coverage!='complete')) complete
    FROM active_exams e JOIN exam_pages p ON p.exam_id=e.id JOIN exam_questions q ON q.page_id=p.id
    WHERE json_extract(e.metadata,'$.date') BETWEEN ? AND ?`).iterate(start,end);
  for (const row of exams) {
    if (row.verdict!=="excluded" && !isSignatureRecord(JSON.parse(String(row.payload)))) count(String(row.subject || "待分科"),String(row.verdict),!!row.complete);
  }
  const practice = store.db.prepare(`SELECT r.subject,json_extract(r.result,'$.verdict') verdict,
    json_extract(t.result,'$.scopeComplete') complete FROM practice_results r
    JOIN practice_tasks t ON r.practice_id=t.id AND r.version=t.version
    WHERE t.status='graded' AND r.date BETWEEN ? AND ?`).iterate(start,end);
  for (const row of practice) count(String(row.subject),String(row.verdict),!!row.complete);

  const reading = store.reading.db.prepare(`SELECT COUNT(DISTINCT book_id) books, COUNT(DISTINCT date) days,
    COALESCE(SUM(minutes),0) minutes FROM active_reading_logs WHERE date BETWEEN ? AND ?`).get(start,end) as Omit<GrowthRecap["reading"],"finished">;
  const marks = store.reading.db.prepare(`WITH completions AS (
    SELECT COALESCE(json_extract(b.data,'$.finishedOn'),
      (SELECT MIN(l.date) FROM active_reading_logs l WHERE l.book_id=b.id
       AND l.end_page>=json_extract(b.data,'$.totalPages'))) AS finished_on FROM books b

  ) SELECT COUNT(*) n FROM completions WHERE
    (length(finished_on)=10 AND finished_on BETWEEN ? AND ?) OR
    (length(finished_on)=7 AND ? AND finished_on||'-01' >= ?
      AND min(date(finished_on||'-01','+1 month','-1 day'), ?) <= ?)`)
    .get(start,end,Number(period!=="week"),start,store.reading.today(),end);
  const db = store.reading.db;
  const dailyMinutes = db.prepare(`SELECT date, SUM(minutes) minutes FROM active_reading_logs
    WHERE date BETWEEN ? AND ? GROUP BY date ORDER BY date`).all(start,end) as GrowthRecap["dailyMinutes"];
  const earnedBy = db.prepare(`SELECT CASE kind WHEN 'daily' THEN '阅读' WHEN 'streak' THEN '阅读'
    WHEN 'practice_achievement' THEN '小练习成就' WHEN 'reading_achievement' THEN '阅读成就' WHEN 'activity' THEN '活动' WHEN 'practice' THEN '小练习' WHEN 'exam_goal' THEN '考试' ELSE '课业' END AS category,
    SUM(points) amount FROM ledger WHERE kind IN ('daily','streak','homework','activity','practice','exam_goal','reading_achievement','practice_achievement')
    AND date BETWEEN ? AND ? GROUP BY category ORDER BY amount DESC, category`).all(start,end)
    .map(row => ({label:String(row.category),amount:Number(row.amount)}));
  function shopTotals(kind:"redeem"|"refund",from:string,through:string) {
    return db.prepare(`SELECT COALESCE(r.reward_title,'商城兑换') AS item, ABS(SUM(l.points)) AS amount
      FROM ledger l LEFT JOIN redemptions r ON r.id=substr(l.event_key,length(l.kind)+2)
      WHERE l.kind=? AND l.date BETWEEN ? AND ? GROUP BY item ORDER BY amount DESC,item`).all(kind,from,through)
      .map(row=>({label:String(row.item),amount:Number(row.amount)}));
  }
  const sum = (rows:StepTotal[]) => rows.reduce((total,row)=>total+row.amount,0);
  const spentBy = shopTotals("redeem",start,end);
  const refundedBy = shopTotals("refund",start,end);
  function balanceAt(date:string) {
    return Number(db.prepare(`SELECT COALESCE(SUM(points),0) balance FROM ledger WHERE date(created_at,'+8 hours')<=?`).get(date)?.balance);
  }
  const wishEvent = db.prepare(`SELECT a.action,w.title FROM audit a JOIN wishes w ON w.id=a.target
    WHERE a.action IN ('submit-wish','wish:approved') AND date(a.created_at,'+8 hours') BETWEEN ? AND ?
    ORDER BY a.created_at DESC,a.rowid DESC LIMIT 1`).get(start,end);
  const redeemed = db.prepare(`SELECT reward_title FROM redemptions WHERE status='fulfilled'
    AND date(updated_at,'+8 hours') BETWEEN ? AND ? ORDER BY updated_at DESC LIMIT 1`).get(start,end);
  const activityRow = db.prepare(`SELECT label,points FROM ledger WHERE kind='activity' AND points>0 AND date BETWEEN ? AND ?
    ORDER BY date DESC,rowid DESC LIMIT 1`).get(start,end);
  let previousTerm: GrowthRecap["previousTerm"] = null;
  if(period==="term") {
    const previous = recapRange("term",addDays(start,-1));
    const offset = (Date.parse(end)-Date.parse(start))/86400000;
    const alignedEnd = addDays(previous.start,offset);
    const through = end === recapRange(period,start).end || alignedEnd>previous.end ? previous.end : alignedEnd;
    // A period predating the first account records has no comparable history.
    const history = db.prepare(`SELECT 1 FROM ledger WHERE date<=? UNION ALL SELECT 1 FROM audit
      WHERE date(created_at,'+8 hours')<=? LIMIT 1`).get(through,through);
    if(history) previousTerm = { start:previous.start,end:through,
      earned:store.reading.earnedSteps(previous.start,through),spent:sum(shopTotals("redeem",previous.start,through)) };
  }
  return { subjects: [...subjects.values()].sort((a,b)=>b.judged-a.judged || a.subject.localeCompare(b.subject,"zh")),
    reading: {...reading, finished: Number(marks?.n)}, steps:sum(earnedBy), earnedBy,spentBy,spent:sum(spentBy),refundedBy,dailyMinutes,
    balance:balanceAt(end),previousBalance:balanceAt(addDays(start,-1)),previousTerm,
    activity:activityRow ? `完成「${activityRow.label}」，攒下了 ${activityRow.points} 个小脚步。` : null,
    wish:wishEvent ? (wishEvent.action==="wish:approved" ? `你许下的「${wishEvent.title}」，家长同意加入商城了。` :
      `你许下了「${wishEvent.title}」这个心愿。`) : redeemed ? `用小脚步兑换了「${redeemed.reward_title}」。` : null };
}
