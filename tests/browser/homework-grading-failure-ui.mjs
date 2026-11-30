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
const errors=[],writes=[],photoRequests=[];let mixed = false, queued = false;
const engine=process.env.SMOKE_BROWSER==='webkit'?webkit:chromium;
const browser = await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
try {
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,ignoreHTTPSErrors:true,colorScheme:process.env.SMOKE_COLOR_SCHEME||'light'});page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/assistant-api/**',async route=>{
  const request=route.request(),url=new URL(request.url()),path=url.pathname;
  if(request.method()!=='GET')writes.push(path);
  const send=body=>route.fulfill({contentType:'application/json',body:JSON.stringify(body)});
  if(path.endsWith('/status'))return send({authenticated:true,available:true,accounts:true,viewer});
  if(path.endsWith('/reading/state'))return send(null);
  if(path.endsWith('/practice/exams'))return send({items:[],total:0});
  if(path.endsWith('/memories'))return send({items:[]});
  if(path.includes('/learning/pages/')){photoRequests.push(path+url.search);return route.fulfill({contentType:'image/png',body:png});}
  if(path.endsWith('/grading/retry-page')){
   assert.equal(viewer.role,'parent'); assert.deepEqual(request.postDataJSON(),{date,runId:'failed'}); queued=true;return send({queued:1});
  }
  const counts={uncertain:0,correct:0,wrong:mixed?1:0,blank:0,feedback:0,pending:queued?1:0,failed:queued?0:1,incomplete:0};
  const grading={...counts,enabled:true,tasks:{[task.id]:counts}};
  if(path.endsWith('/learning/grading')){
   const failed={id:"failed",title:task.title,subject:task.subject,taskIds:[task.id],primaryPageId:"work-a-page",status:queued?"queued":"failed",attempts:2,retryAllowed:true,result:null,
     failure:{stage:"inspection",reason:"未收到可用的回复",nextStep:"原件已保存，可请家长重试。"}};
   const done={id:"done",title:task.title,subject:task.subject,taskIds:[task.id],primaryPageId:"work-b-page",status:"done",
     result:{scopeComplete:true,questions:[{id:"q",label:"第2词",question:"默写",verdict:"wrong",studentAnswer:"a",expectedAnswer:"b"}]}};
   return send({summary:grading,batches:mixed?[failed,done]:[failed]});
  }
  if(path.endsWith('/learning/state'))return send({date:url.searchParams.get('date')||date,grading,status:'processed',note:'',pending:false,dates:[date],quota:{calls:0,limit:100},uploads,report:{date,memoId:'memo',updatedAt:'',tasks:[task],uncertainties:[],unassigned:[],unclassified:[],familyNotes:[]}});
  return send({items:[],total:0});
 });
 for (const role of ["parent","child"]){
 viewer.role=role;
 for (mixed of [false,true]){
  queued=false;
  await page.goto(base+'/?studyDate='+date,{waitUntil:'networkidle'});
  await page.getByRole("button",{name:"查看详情",exact:true}).click();
  await page.locator(".hw-task").filter({hasText:"批改未完成"}).click();
  const dialog=page.getByRole("dialog",{name:"这项作业的情况"});
  const failure=dialog.getByRole("region",{name:"未完成的批改"});
  const reason=failure.getByText("未收到可用的回复",{exact:true});
  await reason.waitFor();
  assert.ok((await reason.boundingBox()).y < 844);
  await failure.getByText("照片 1 · work-a.png · 原件第1页",{exact:true}).waitFor();
  await failure.getByText("逐题批改时中断 · 已尝试 2 次").waitFor();
  if(mixed){
   await dialog.getByText("其余页面已有 1 题批改结果。").waitFor();
   await dialog.getByText("第2词",{exact:true}).waitFor();
  }
  await failure.getByRole("button",{name:"查看这张原图"}).click();
  const photo=page.getByRole("dialog",{name:"照片预览"});
  await photo.getByRole("img").waitFor();
  assert.ok(photoRequests.some(s=>s.endsWith("/work-a-page")));
  await photo.getByRole("button",{name:"关闭照片"}).click();
  await dialog.getByRole('button',{name:/查看对应照片，/}).click();
  assert.equal(await dialog.locator('.task-status-evidence').evaluate(el=>el===document.activeElement),true);
  await dialog.getByRole('button',{name:/查看完成情况，/}).click();
  assert.equal(await dialog.locator('.task-status-completion').evaluate(el=>el===document.activeElement),true);
  const retry=failure.getByRole("button",{name:"重试这页批改",exact:true});
  if(role==='child'){ assert.equal(await retry.count(),0);continue;}
  await retry.click();
  await dialog.getByText(/等待系统确认.*1页/).waitFor();
  assert.equal(await dialog.isVisible(),true);
 }
 }
 assert.deepEqual(errors,[]);assert.deepEqual(writes,Array(2).fill('/assistant-api/learning/grading/retry-page'));
 console.log('Passed parent and child, in-place page retry and both status shortcuts.');
}finally{await browser.close()}
