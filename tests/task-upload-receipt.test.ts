import test from 'node:test';
import assert from 'node:assert/strict';
import { DailyReportSchema, type HomeworkSnapshot } from '../src/domain/homework';
import { homeworkActivityKind, homeworkSummary } from '../src/domain/homework-summary';
import { homeworkTaskDetail } from '../src/domain/homework-task-detail';
function fixture():HomeworkSnapshot{
 const date='2026-11-20';return {date,status:'processed',pending:false,note:'',dates:[date],quota:{calls:0,limit:100},uploads:[{id:'u',date,kind:'homework',status:'failed',resolvedTaskId:'task',target:{taskId:'task',subject:'语文',title:'作文誊写',requirement:'誊写作文',format:'written'},createdAt:'',subjects:[],aiMs:0,issues:[],note:'识别失败',files:[{id:'f',name:'synthetic.jpg',size:1,stored:true,pages:[{id:'p',number:1}]}]}],report:DailyReportSchema.parse({date,memoId:'m',tasks:[{id:'task',subject:'语文',title:'作文誊写',requirement:'誊写作文',format:'written',coverage:'none',evidence:[],memoEvidence:[],missing:['尚未收到材料'],writtenCompletion:{version:'written-v2',status:'missing',parts:[],reason:'未找到照片'}}],updatedAt:'',uncertainties:[],unassigned:[]})};
}
test('failed targeted upload shows receipt and retry, with original preview independent of recognition',()=>{
 const s=fixture(),row=homeworkSummary(s)!.rows[0],detail=homeworkTaskDetail(s,s.report!.tasks[0]);
 assert.equal(row.photo.text,'已收到1张照片');assert.equal(row.activity.text,'识别未完成');assert.deepEqual(row.failedUploadIds,['u']);assert.equal(row.uploadLabel,'补传照片');assert.equal(detail.homework.photos[0].pageId,'p');assert.equal(row.activity.tone,'attention');
});
test('queued and processing uploads stay received, conversions need no generated page to prove receipt',()=>{
 for(const status of ['queued','converting','recognizing','retrying'] as const){const s=fixture();s.uploads[0].status=status;s.uploads[0].files[0].pages=[];const row=homeworkSummary(s)!.rows[0];assert.equal(row.recognition,'processing');assert.equal(row.photo.text,'已收到1份原件');assert.equal(row.activity.text,'识别中');assert.equal(row.uploadLabel,'补传照片');}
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
test('receipt survives recognition success while the old daily report is still being organized',()=>{
 const s=fixture();s.uploads[0].status='processed';s.pending=true;s.status='queued';s.report!.organizedUploadIds=[];
 const task=s.report!.tasks[0];task.writtenCompletion=null;
 const row=homeworkSummary(s)!.rows[0];
 assert.equal(row.photo.text,'已收到1张照片');assert.equal(row.activity.text,'整理检查中');assert.equal(row.recognition,'organizing');
 assert.equal(row.uploadLabel,'补传照片');assert.equal(row.awaitingPhoto,undefined);assert.equal(row.updating,true);
 assert.equal(homeworkTaskDetail(s,task).homework.photos.length,1);
});
test('organization failure offers recovery without claiming the already saved photos are missing',()=>{
 const s=fixture();s.uploads[0].status='processed';s.report!.organizedUploadIds=[];s.status='failed';
 const row=homeworkSummary(s)!.rows[0];assert.equal(row.recognition,'organization_failed');assert.equal(row.activity.text,'整理未完成');assert.equal(row.photo.tone,'good');assert.equal(row.uploadLabel,'补传照片');
 assert.equal(homeworkTaskDetail(s,s.report!.tasks[0]).homework.photos.length,1);
});
test('finished organization without a match retains the receipt but does not invent completion',()=>{
 const s=fixture();s.uploads[0].status='processed';s.report!.organizedUploadIds=['u'];
 const row=homeworkSummary(s)!.rows[0];assert.equal(row.recognition,'unmatched');assert.equal(row.uploadLabel,'补传照片');assert.equal(row.activity.text,'对应待确认');assert.equal(row.photo.text,'已收到1张照片');assert.notEqual(row.activity.tone,'good');
});
test('completed organization preserves a genuine incomplete result and deduplicates targeted photos',()=>{
 const s=fixture(),task=s.report!.tasks[0];s.uploads[0].status='processed';s.report!.organizedUploadIds=['u'];task.coverage='complete';task.evidence=[{fileId:'p',page:1,excerpt:'matched'}];task.writtenCompletion={version:'written-v2',status:'incomplete',parts:[{label:'one',status:'answered',evidence:task.evidence[0]},{label:'two',status:'blank',evidence:task.evidence[0]}],reason:'one blank'};
 const row=homeworkSummary(s)!.rows[0];assert.equal(row.recognition,undefined);assert.equal(row.activity.text,'未做完');assert.equal(homeworkTaskDetail(s,task).homework.photos.length,1);
});
test('photos reserved for another assignment do not imply a pending match',()=>{
 for(const coverage of ['none','uncertain'] as const){
  const s=fixture(),u=s.uploads[0],t=s.report!.tasks[0];
  t.coverage=coverage;
  for(const resolved of ['another',null]){
   u.resolvedTaskId=resolved;
   const row=homeworkSummary(s)!.rows[0];
   assert.equal(row.photo.text,'未上传');
   assert.equal(row.awaitingPhoto,'upload');
   assert.equal(row.activity.text,'未上传');
  }
  u.target=null;
  assert.equal(homeworkSummary(s)!.rows[0].awaitingPhoto,'match');
  u.status='uploading';
  assert.equal(homeworkSummary(s)!.rows[0].awaitingPhoto,'upload');
 }
});

test('progress icons follow the task state, including transitions while another task is still running',()=>{
 const s=fixture(),u=s.uploads[0];
 const kind=()=>homeworkActivityKind(homeworkSummary(s)!.rows[0].activity);
 s.pending=true;
 assert.equal(kind(),'uncertain','another running task cannot hide a recognition failure');
 u.status='recognizing';
 assert.equal(kind(),'busy');
 u.status='processed';s.report!.organizedUploadIds=[];
 assert.equal(kind(),'busy');
 s.pending=false;
 assert.equal(kind(),'uncertain');
 s.pending=true;s.memoEdits=['task'];
 assert.equal(kind(),'busy');
 s.pending=false;
 assert.equal(kind(),'uncertain');
 s.memoEdits=[];s.report!.organizedUploadIds=['u'];
 assert.equal(kind(),'uncertain');
 assert.equal(homeworkActivityKind({text:'任意进度文案',tone:'muted',busy:true}),'busy');
});
