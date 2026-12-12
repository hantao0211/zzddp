import test from 'node:test';
import assert from 'node:assert/strict';
import { DailyReportSchema, type HomeworkSnapshot } from '../src/domain/homework';
import { homeworkSummary } from '../src/domain/homework-summary';
import { homeworkTaskDetail } from '../src/domain/homework-task-detail';
function fixture():HomeworkSnapshot{
 const date='2026-11-20';return {date,status:'processed',pending:false,note:'',dates:[date],quota:{calls:0,limit:100},uploads:[{id:'u',date,kind:'homework',status:'failed',resolvedTaskId:'task',target:{taskId:'task',subject:'语文',title:'作文誊写',requirement:'誊写作文',format:'written'},createdAt:'',subjects:[],aiMs:0,issues:[],note:'识别失败',files:[{id:'f',name:'synthetic.jpg',size:1,stored:true,pages:[{id:'p',number:1}]}]}],report:DailyReportSchema.parse({date,memoId:'m',tasks:[{id:'task',subject:'语文',title:'作文誊写',requirement:'誊写作文',format:'written',coverage:'none',evidence:[],memoEvidence:[],missing:['尚未收到材料'],writtenCompletion:{version:'written-v2',status:'missing',parts:[],reason:'未找到照片'}}],updatedAt:'',uncertainties:[],unassigned:[]})};
}
test('failed targeted upload shows receipt and retry, with original preview independent of recognition',()=>{
 const s=fixture(),row=homeworkSummary(s)!.rows[0],detail=homeworkTaskDetail(s,s.report!.tasks[0]);
 assert.equal(row.photo.text,'已收到1张照片');assert.equal(row.activity.text,'识别未完成');assert.deepEqual(row.failedUploadIds,['u']);assert.equal(row.uploadLabel,undefined);assert.equal(detail.homework.photos[0].pageId,'p');assert.equal(row.activity.tone,'attention');
});
test('queued and processing uploads stay received, conversions need no generated page to prove receipt',()=>{
 for(const status of ['queued','converting','recognizing','retrying'] as const){const s=fixture();s.uploads[0].status=status;s.uploads[0].files[0].pages=[];const row=homeworkSummary(s)!.rows[0];assert.equal(row.recognition,'processing');assert.equal(row.photo.text,'已收到1份原件');assert.equal(row.activity.text,'识别中');}
});
test('stale saved targets, unrelated days/tasks, incomplete transfers and withdrawn files never claim receipt',()=>{
 for(const mode of ['stale','other-task','other-day','unstored','withdrawn','incomplete']){
  const s=fixture(),u=s.uploads[0];if(mode==='stale')u.resolvedTaskId=null;if(mode==='other-task')u.resolvedTaskId='other';if(mode==='other-day')u.date='2026-11-19';if(mode==='unstored')u.files[0].stored=false;if(mode==='withdrawn')u.files=[];if(mode==='incomplete')u.status='uploading';
  assert.equal(homeworkSummary(s)!.rows[0].recognition,undefined,mode);assert.equal(homeworkTaskDetail(s,s.report!.tasks[0]).homework.photos.length,0,mode);
 }
});
test('success falls through to real completion and confirmed completion is never undone by an old failed upload',()=>{
 const s=fixture(),task=s.report!.tasks[0];s.uploads[0].status='processed';task.coverage='complete';task.evidence=[{fileId:'p',page:1,excerpt:'written'}];task.writtenCompletion={version:'written-v2',status:'done',parts:[],reason:'已写完'};
 assert.equal(homeworkSummary(s)!.rows[0].activity.text,'已做完');s.uploads[0].status='failed';assert.equal(homeworkSummary(s)!.rows[0].activity.text,'已做完');
});
