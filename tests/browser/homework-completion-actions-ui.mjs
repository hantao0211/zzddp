// Invented tasks and mocked APIs only: opening/cancelling a confirmation never writes.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {chromium,webkit}=await import(pathToFileURL(process.env.SMOKE_PLAYWRIGHT_PACKAGE).href);
const engine=process.env.SMOKE_BROWSER==='webkit'?webkit:chromium,base=process.env.SMOKE_BASE_URL;
assert.ok(/^https:\/\/127\.0\.0\.1:\d+$/.test(base));
const out=process.env.SMOKE_OUTPUT_DIR;await mkdir(out,{recursive:true});
const browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
try{
 const page=await browser.newPage({ignoreHTTPSErrors:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true});page.setDefaultTimeout(10000);
 let mode='scope',role='parent',confirmed=false,fail=true;const writes=[],errors=[];
 const date='2026-11-20',evidence=[{fileId:'photo',page:1,excerpt:'模拟作答'}];
 const state=()=>({date,status:'processed',pending:mode==='pending',note:'',dates:[date],writtenCompletionEnabled:true,quota:{calls:0,limit:100},
 uploads:[{id:'upload',date,kind:'homework',status:'processed',createdAt:'',note:'',aiMs:0,subjects:['数学'],issues:[],files:[{id:'file',name:'模拟照片.png',stored:true,size:1,pages:[{id:'photo',number:1}]}]}],
 completionFeedback:{task:{token:'a'.repeat(64),...(confirmed?{latest:{id:'confirmed',reason:'writing',note:'',status:'confirmed'}}:{latest:{id:'reviewed',reason:'other',note:'已反馈续页问题',status:'reviewed'}})}},
 report:{date,memoId:'memo',updatedAt:'',uncertainties:[],unassigned:[],unclassified:[],familyNotes:[],tasks:[{id:'task',subject:'数学',title:'模拟数学练习',requirement:'完成第14—15页',format:'written',coverage:mode==='scope'?'uncertain':'complete',missing:mode==='scope'?['明确要求的第15页尚未对应。']:[],evidence,memoEvidence:[],writtenCompletion:{version:'written-v2',status:mode==='blank'?'incomplete':'unclear',reason:mode==='blank'?'第2题仍空白。':'需核对续页是否属于本项。',parts:[{label:'第2题',status:mode==='blank'?'blank':'answered',evidence:evidence[0]}]}}]}});
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/assistant-api/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname,send=(v,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(v)});
  if(path.endsWith('/status'))return send({authenticated:true,available:true,accounts:true,viewer:{id:'11111111-1111-4111-8111-111111111111',name:'模拟用户',role,username:'qa'}});
  if(path.endsWith('/reading/state'))return send(null);
  if(path.endsWith('/learning/state'))return send(state());
  if(path.endsWith('/learning/completion-feedback')){writes.push(req.postDataJSON());if(fail){fail=false;return send({error:'模拟保存失败，请重试。'},503);}confirmed=true;return send({id:'confirmed'});}
  if(path.includes('/learning/pages/'))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="white"/></svg>'});
  assert.equal(req.method(),'GET','unexpected write '+path);return send({items:[],total:0});
 });
 const open=async()=>{await page.goto(base+'/?studyDate='+date,{waitUntil:'networkidle'});await page.getByRole('button',{name:'处理模拟数学练习的完成状态',exact:true}).click();return page.getByRole('dialog',{name:'这项作业的情况',exact:true});};
 let dialog=await open();await dialog.getByText('这项还卡在哪里',{exact:true}).waitFor();assert.match(await dialog.innerText(),/第15页尚未对应/);
 const primary=()=>dialog.getByRole('button',{name:'我已核对，确认写完',exact:true});await primary().click();
 const submit=dialog.getByRole('button',{name:'确认这项已写完',exact:true});assert.ok(await submit.isDisabled());assert.equal(writes.length,0);await dialog.getByRole('button',{name:'取消',exact:true}).click();assert.equal(writes.length,0);
 await primary().click();await dialog.getByLabel('补充说明（选填）').fill('');await dialog.getByRole('checkbox',{name:'我已核对全部要求，没有漏页或漏做'}).check();
 for(const width of [320,390,1280]){await page.setViewportSize({width,height:900});await submit.scrollIntoViewIfNeeded();assert.ok(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth+1));await page.screenshot({path:out+'/completion-actions-'+width+'.png'});}
 await submit.click();await dialog.getByRole('alert').getByText('模拟保存失败，请重试。',{exact:true}).waitFor();assert.equal(writes.length,1);assert.equal(await dialog.getByRole('checkbox').isChecked(),true);await submit.click();await dialog.getByText('这项已完成',{exact:true}).waitFor();assert.equal(writes.length,2);assert.equal(writes[1].confirm,true);assert.equal(writes[1].reason,'writing');assert.equal(writes[1].previousId,'reviewed');assert.equal(writes[1].token,'a'.repeat(64));assert.equal(await primary().count(),0);
 confirmed=false;mode='blank';dialog=await open();await dialog.getByText('先补完下面标出的空题，再补传对应照片；如果标错了，可让小步重看，或由家长核对后确认。',{exact:true}).waitFor();await dialog.getByRole('button',{name:'让小步重新核对',exact:true}).click();await dialog.getByLabel('哪里看错了？').waitFor();assert.equal(writes.length,2);
 mode='pending';dialog=await open();assert.ok(await primary().isDisabled());await dialog.getByText('正在核对完成情况',{exact:true}).waitFor();assert.equal(writes.length,2);
 mode='scope';role='child';dialog=await open();assert.equal(await primary().count(),0);await dialog.getByText('如果已经全部写完，可以请家长在这里核对并确认。',{exact:true}).waitFor();assert.equal(writes.length,2);assert.deepEqual(errors,[]);
 role='parent';await page.setViewportSize({width:390,height:844});dialog=await open();const actionBox=await primary().boundingBox();assert.ok(actionBox && actionBox.y>=0 && actionBox.y+actionBox.height<844,'primary resolution action is visible without searching down the dialog');await page.screenshot({path:out+'/completion-overview.png'});console.log('COMPLETION_ACTIONS_OK',process.env.SMOKE_BROWSER);
}finally{await browser.close();}
