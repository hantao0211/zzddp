// Synthetic data only: no production records, original images, AI calls or writes.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const { chromium, webkit } = await import(pathToFileURL(process.env.SMOKE_PLAYWRIGHT_PACKAGE).href);
const base = process.env.SMOKE_BASE_URL;
assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname));
const date = '2026-11-20', viewer = { id:'11111111-1111-4111-8111-111111111111', role:'parent', name:'模拟孩子', username:'qa-child' };
const ev = (fileId, excerpt) => ({ fileId, page:1, excerpt });
const task = { id:'memo:task:0', subject:'语文', title:'2号本订正签字', requirement:'订正词语并签字。', format:'other', coverage:'partial', evidence:[ev('work-a-page','词语1—23，底部有订正'),ev('work-b-page','右下角有签字')], memoEvidence:[ev('memo-page','2号本订签')], missing:['照片没有本子编号，顶部边缘看不清。'], reviewActivity:null, writtenCompletion:null };
const upload = (id,kind) => ({ id,date,kind,status:'processed',note:'',createdAt:'',subjects:['语文'],aiMs:0,issues:[],files:[{id:id+'-file',name:id+'.png',size:100,stored:true,pages:[{id:id+'-page',number:1}]}] });
const uploads = [upload('memo','memo'),upload('work-a','homework'),upload('work-b','homework'),upload('other-task','homework')];
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jA5sAAAAASUVORK5CYII=','base64');
const errors=[];let outcome="passedWithNote", draft;
const engine=process.env.SMOKE_BROWSER==='webkit'?webkit:chromium;
const browser = await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
try {
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,ignoreHTTPSErrors:true,colorScheme:process.env.SMOKE_COLOR_SCHEME||'light'});page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/assistant-api/**',async route=>{
  const request=route.request(),url=new URL(request.url()),path=url.pathname;
  const send=body=>route.fulfill({contentType:'application/json',body:JSON.stringify(body)});
  if(path.endsWith('/status'))return send({authenticated:true,available:true,accounts:true,viewer});
  if(path.endsWith('/reading/state'))return send(null);
  if(path.endsWith('/practice/exams'))return send({items:[],total:0});
  if(path.endsWith('/memories'))return send({items:[]});
  if(path.includes('/learning/pages/'))return route.fulfill({contentType:'image/png',body:png});
  const counts={passedWithNote:Number(outcome==="passedWithNote"),uncertain:0,correct:3+Number(outcome==="correct"),wrong:Number(outcome==="wrong"),blank:0,feedback:0,pending:0,failed:0,incomplete:0};
  const grading={...counts,enabled:true,tasks:{[task.id]:counts}};
  if(path.endsWith('/learning/grading')){
   assert.equal(url.searchParams.get('taskId'),task.id);
   const questions=[{id:"q0",label:"三、短语翻译 第1题",question:"翻译模拟短语",verdict:outcome,studentAnswer:"它的",expectedAnswer:"它们的",explanation:"参考译法有分歧"}];
   const readings={q0:[{stage:"focusOne",verdict:"correct",studentAnswer:"它的",expectedAnswer:"它们的",explanation:"意思基本正确"},
   {stage:"focusTwo",verdict:"wrong",studentAnswer:"它的",expectedAnswer:"它们的",explanation:"原文代词指复数"}]};
   return send({summary:grading,batches:[{status:'done',taskIds:[task.id],id:'run',primaryPageId:'work-b-page',result:{questions},readings,reviewVersions:{q0:'old'}}]});
  }
  if(path.endsWith('/grading/review')){
   const req=request.postDataJSON();assert.equal(req.questionId,"q0");assert.equal(req.base,"old");
   draft={...req.review,id:"test-receipt",label:"三、短语翻译 第1题",applied:false};
   return send(draft);
  }
  if(path.endsWith('/grading/confirm')){
   assert.equal(request.postDataJSON().id,draft.id);outcome=draft.verdict;return send({...draft,applied:true});
  }
  if(path.endsWith('/learning/state'))return send({date:url.searchParams.get('date')||date,grading,status:'processed',note:'',pending:false,dates:[date],quota:{calls:0,limit:100},uploads,report:{date,memoId:'memo',updatedAt:'',tasks:[task],uncertainties:[],unassigned:[],unclassified:[],familyNotes:[]}});
  return send({items:[],total:0});
 });
 for(const choice of ["correct","wrong","child"]){
  outcome="passedWithNote";viewer.role=choice==="child"?"child":"parent";
  await page.goto(base+"/?studyDate="+date,{waitUntil:"networkidle"});
  await page.getByRole("button",{name:"查看详情",exact:true}).click();
  await page.locator(".hw-task").filter({hasText:"1题通过但存疑"}).click();
  const dialog=page.getByRole("dialog",{name:"这项作业的情况",exact:true});
  if(choice==="child"){
   await dialog.getByText("家长登录后可以为这题判定对错。").waitFor();
   assert.equal(await dialog.getByRole("radio").count(),0);continue;
  }
  const radio=dialog.getByRole("radio",{name:choice==="wrong"?"错误":"正确",exact:true});
  await radio.waitFor();
  assert.ok((await radio.boundingBox()).y < 844);
  await radio.check();
  const reason=dialog.getByRole("textbox",{name:/判定依据/});
  assert.equal(await reason.inputValue(),choice==="wrong"?"原文代词指复数":"意思基本正确");
  await reason.fill("家长模拟核对");
  await dialog.getByRole("button",{name:"预览判定",exact:true}).click();
  assert.equal(outcome,"passedWithNote");
  await dialog.getByRole("button",{name:"确认更正这道题",exact:true}).click();
  await dialog.getByText(choice==="wrong"?"批改 · 1道错题":"批改 · 已批改，均正确",{exact:true}).waitFor();
  assert.equal(outcome,choice);
 }
 assert.deepEqual(errors,[]);
 console.log("Both parent decisions, editable evidence, preview, confirmation and child read-only verified.");
}finally{await browser.close()}
