// Isolated synthetic-family integration: real API, worker, uploads and rendering.
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {chromium,webkit}=await import(pathToFileURL(process.env.SMOKE_PLAYWRIGHT_PACKAGE).href),base=process.env.SMOKE_BASE_URL,output=process.env.SMOKE_OUTPUT_DIR,dir=process.env.PRACTICE_QA_DIRECTORY;
assert.ok(base==='https://127.0.0.1:3443');assert.ok(dir.endsWith('/xiaobu-practice-qa'));await mkdir(output,{recursive:true});
const engine=process.env.SMOKE_BROWSER==='webkit'?webkit:chromium,browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]}),errors=[];
async function api(page,path,method='GET',body){return page.evaluate(async({path,method,body})=>{const r=await fetch('/assistant-api/'+path,{method,credentials:'same-origin',...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});return{status:r.status,data:await r.json()};},{path,method,body});}
async function ready(page,id,status){await assert.doesNotReject(async()=>{await page.waitForFunction(async({id,status})=>{const r=await fetch('/assistant-api/learning/practice/items/'+id);return r.ok&&(await r.json()).status===status;},{id,status},{timeout:25000});});}
function syntheticPDF(){const stream="BT /F1 18 Tf 40 220 Td (Synthetic curriculum addition) Tj ET",objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>","<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];let result="%PDF-1.4\n",offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(result));result+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`;}const xref=Buffer.byteLength(result);result+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.slice(1).map(n=>String(n).padStart(10,'0')+" 00000 n \n").join('')+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;return Buffer.from(result);}
async function noOverflow(page){assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'page overflow');for(const selector of ['.reading-dialog[open]','.study-tutorial[open]'])for(const d of await page.locator(selector).all()){const b=await d.boundingBox();if(b)assert.ok(b.x>=0&&b.x+b.width<=await page.evaluate(()=>innerWidth)+1,selector+' overflow');}}
try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,ignoreHTTPSErrors:true,acceptDownloads:true,colorScheme:process.env.SMOKE_COLOR_SCHEME || 'light'}),page=await ctx.newPage();page.on('pageerror',e=>{console.log('PAGE_ERROR_CHILD',(e.stack||e.message).split("\n").slice(0,4).join("\n"),page.url());errors.push(e.message);});page.on('dialog',d=>void d.accept());await page.goto(base,{waitUntil:'networkidle'});
 const password='Synthetic-practice-2026',code=(await readFile(dir+'/parent-setup-code','utf8')).trim();assert.equal((await api(page,'parent-setup','POST',{setupCode:code,username:'qa-admin',name:'模拟家长',password})).status,200);assert.equal((await api(page,'admin/accounts','POST',{username:'qa-child',name:'模拟孩子',role:'child',password})).status,200);assert.equal((await api(page,'reading/student-profile','PATCH',{grade:4,semester:2,school:'模拟学校',region:'模拟地区'})).status,200);
 await api(page,'session','DELETE');await api(page,'session','POST',{username:'qa-child',password});await page.evaluate(()=>window.dispatchEvent(new Event('xiaobu:session-changed')));await page.getByRole('button',{name:'15分钟小练习',exact:true}).tap();await page.getByRole('heading',{name:'15分钟小练习',exact:true}).waitFor();
 assert.equal((await api(page,'learning/practice/materials','POST',{})).status,403);assert.equal((await api(page,'learning/practice/state')).data.subjects.find(s=>s.subject==='数学').curricular,1);
 await page.getByRole('button',{name:'小练习使用教程',exact:true}).tap();let help=page.locator('.study-tutorial');await help.locator('img').evaluate(i=>i.decode());await help.getByRole('button',{name:'下一页',exact:true}).tap();await help.locator('img').evaluate(i=>i.decode());await page.keyboard.press('Escape');
 const subject=page.locator('.practice-subjects article').filter({has:page.getByRole('heading',{name:'数学',exact:true})});await subject.getByRole('button',{name:'准备这科练习'}).tap();let detail=page.locator('.practice-dialog');await detail.waitFor();let state=(await api(page,'learning/practice/state')).data,paper=state.items.find(p=>p.subject==='数学');await ready(page,paper.id,'ready');await detail.getByRole('button',{name:'下载题单 PDF',exact:true}).waitFor();
 assert.equal((await page.request.get(base+`/assistant-api/learning/practice/items/${paper.id}/document?answers=1`)).status(),403);
 const documentRoute = `**/items/${paper.id}/document?format=pdf`;
 let failedDownloads = 0;
 const unexpectedDownload = () => { failedDownloads++; };
 page.on('download', unexpectedDownload);
 await page.route(documentRoute, route => route.fulfill({status:503,json:{error:'正在导出其他题单，请稍后重试。'}}), {times:1});
 await detail.getByRole('button',{name:'下载题单 PDF',exact:true}).tap();
 await detail.getByRole('alert').filter({hasText:'正在导出其他题单，请稍后重试。'}).waitFor();
 assert.equal(failedDownloads,0);
 page.off('download', unexpectedDownload);
 const downloadWait=page.waitForEvent('download');await detail.getByRole('button',{name:'下载题单 PDF',exact:true}).tap();const download=await downloadWait;assert.ok(download.suggestedFilename().endsWith('.pdf'));assert.equal((await readFile(await download.path())).subarray(0,5).toString(),'%PDF-');
 const paperPreview = detail.locator(".practice-paper-preview");
 await paperPreview.locator("summary").tap();
 const previewItems = paperPreview.locator("li p");
 assert.equal(await previewItems.count(), 3);
 const firstQuestion = "模拟题1：1+0等于几？\nA. 1\nB. 2\nC. 3\n你的答案：____";
 const secondQuestion = "模拟题2：2+0等于几？\n（1） 写答案\n（2） 写过程\n作答区：\n（1） ____\n（2） ____";
 assert.equal(await previewItems.nth(0).textContent(), firstQuestion);
 assert.equal(await previewItems.nth(1).textContent(), secondQuestion);
 for (const width of [320, 390, 768, 1280]) {
  await page.setViewportSize({width, height: 844});
  await noOverflow(page);
  const formatting = await previewItems.nth(0).evaluate(item => ({ whitespace:getComputedStyle(item).whiteSpace, overflow:item.scrollWidth>item.clientWidth }));
  assert.deepEqual(formatting, { whitespace:"pre-wrap", overflow:false });
 }
 await page.setViewportSize({width:390, height:844});
 await page.screenshot({path:output+"/practice-paper-preview.png"});
 const printEntry=detail.getByRole('button',{name:'打印预览',exact:true});
 const preview=page.getByRole('dialog',{name:'题单预览',exact:true});
 const backToPractice=preview.getByRole('button',{name:'返回练习',exact:true});
 let popupCount=0;
 const countPopup=()=>popupCount++;
 page.on('popup',countPopup);
 const originalUrl=page.url();
 await page.evaluate(()=>{window.print=()=>{window.__practicePrintCalls=(window.__practicePrintCalls??0)+1;};});
 await printEntry.tap();
 await preview.getByText(/模拟题1：1\+0等于几？/).waitFor();
 assert.equal(await preview.locator("article h3").first().textContent(), "1. " + firstQuestion);
 assert.equal(popupCount,0);
 assert.equal(page.url(),originalUrl);
 assert.ok(!((await preview.innerText()).includes('参考答案')));
 const sheetBody=preview.getByRole('region',{name:'练习题单',exact:true});
 for(const scheme of ['light','dark']){
  await page.emulateMedia({colorScheme:scheme});
  for(const width of [320,390,768,1280]){
   await page.setViewportSize({width,height:585});
   const returnButton=await backToPractice.boundingBox();
   const printButton=await preview.getByRole('button',{name:'打印',exact:true}).boundingBox();
   for(const target of [returnButton,printButton])assert.ok(target.x>=0&&target.x+target.width<=width&&target.y>=0&&target.y+target.height<=585&&target.height>=44);
   await sheetBody.evaluate(el=>el.scrollTop=el.scrollHeight);
   assert.ok(await backToPractice.isVisible());
  }
 }
 await page.setViewportSize({width:390,height:585});
 await preview.getByRole('button',{name:'打印',exact:true}).tap();
 assert.equal(await page.evaluate(()=>window.__practicePrintCalls),1);
 assert.ok(await preview.isVisible(), "Returning from system print leaves the preview available");
 await page.emulateMedia({media:'print'});
 await page.locator('.practice-print-output').waitFor({state:'visible'});
 assert.ok(!(await preview.isVisible()));
 assert.ok(!(await detail.isVisible()));
 assert.equal(await page.locator('.practice-print-output article').count(),paper.paper?.questions?.length??3);
 assert.equal(await page.evaluate(()=>getComputedStyle(document.body).position),'static');
 if(engine===chromium)await page.pdf({path:output+'/practice-printed.pdf',preferCSSPageSize:true});
 await page.emulateMedia({media:'screen',colorScheme:'light'});
 await backToPractice.tap();
 await preview.waitFor({state:'hidden'});
 assert.ok(await detail.isVisible());
 assert.ok(await printEntry.evaluate(button=>document.activeElement===button));
 assert.equal(await page.evaluate(()=>document.body.style.position),'fixed');
 await printEntry.tap();
 await preview.waitFor();
 await page.keyboard.press('Escape');
 await preview.waitFor({state:'hidden'});
 assert.ok(await detail.isVisible());
 assert.equal(page.url(),originalUrl);
 assert.equal(popupCount,0);
 page.off('popup',countPopup);
 await page.setViewportSize({width:390,height:844});
 console.log('PRACTICE_PRINT_PREVIEW_OK=true no-popup,return,escape,print-sheet-only,320-390-768-1280');

 await detail.getByRole('button',{name:'小练习使用教程',exact:true}).tap();await page.keyboard.press('Escape');assert.equal(await detail.count(),1);assert.equal(await page.evaluate(()=>document.body.style.position),'fixed');
 const photo=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=900;c.height=1200;const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,900,1200);x.fillStyle='black';x.font='40px sans-serif';x.fillText('Synthetic practice answers 8,2,3',20,100);return c.toDataURL('image/jpeg').split(',')[1];});
 await detail.getByLabel('选择答卷照片',{exact:false}).setInputFiles({name:'synthetic-answers.jpg',mimeType:'image/jpeg',buffer:Buffer.from(photo,'base64')});await detail.getByRole('button',{name:'上传并批改这份练习',exact:true}).tap();await ready(page,paper.id,'graded');await detail.getByRole('heading',{name:'逐题结果',exact:true}).waitFor();assert.equal((await api(page,'reading/state')).data.growth.balance,0);const completed=(await api(page,'learning/practice/items/'+paper.id)).data;assert.equal(completed.result.answers[0].verdict,'wrong');assert.equal(completed.result.answers[2].verdict,'uncertain');
 await detail.getByText(/这次对应的答卷/).tap();
 const fullAnswer=detail.getByRole('button',{name:/查看完整答卷/});
 const photoDialog=page.getByRole('dialog',{name:'照片预览',exact:true});
 await fullAnswer.tap();
 await photoDialog.getByRole('img',{name:'synthetic-answers.jpg'}).waitFor();
 await photoDialog.getByRole('button',{name:'关闭照片',exact:true}).tap();
 await photoDialog.waitFor({state:'hidden'});
 assert.ok(await detail.isVisible());
 assert.ok(await fullAnswer.evaluate(button=>document.activeElement===button));
 for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});for(const width of [320,390,768,1280]){await page.setViewportSize({width,height:900});await noOverflow(page);await page.screenshot({path:output+`/practice-${scheme}-${width}.png`});}}
 await detail.getByRole('button',{name:'关闭小练习',exact:true}).tap();await page.setViewportSize({width:390,height:844});
 const pc=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,ignoreHTTPSErrors:true,acceptDownloads:true,colorScheme:process.env.SMOKE_COLOR_SCHEME || 'light'}),parent=await pc.newPage();parent.on('pageerror',e=>{console.log('PAGE_ERROR_PARENT',(e.stack||e.message).split("\n").slice(0,4).join("\n"),parent.url());errors.push(e.message);});parent.on('dialog',d=>void d.accept());await parent.goto(base,{waitUntil:'networkidle'});await api(parent,'session','POST',{username:'qa-admin',password});await parent.evaluate(()=>window.dispatchEvent(new Event('xiaobu:session-changed')));await parent.getByRole('button',{name:'15分钟小练习',exact:true}).tap();await parent.locator('.practice-subjects article').filter({has:parent.getByRole('heading',{name:'数学',exact:true})}).getByRole('button',{name:'打开今日练习'}).tap();detail=parent.locator('.practice-dialog');await detail.getByRole('heading',{name:'逐题结果',exact:true}).waitFor();await detail.locator('.practice-results article').nth(2).getByRole('button',{name:'家长核对／更正'}).tap();const review=parent.getByRole('dialog',{name:'家长核对这道题',exact:true});await review.getByLabel('核对结论').selectOption('correct');await review.getByLabel('更正依据').fill('模拟：家长核对实际写了3。');await review.getByRole('button',{name:'保存家长核对'}).tap();await review.waitFor({state:'hidden'});assert.equal(await detail.count(),1);assert.equal((await api(parent,'reading/state')).data.growth.balance,2);await detail.getByText(/完成奖励已到账/).waitFor();await detail.getByRole('button',{name:'关闭小练习',exact:true}).tap();
 const getPracticeSubjects=async()=> (await api(parent,'learning/practice/state')).data.subjects;
 const english=subjects=>subjects.find(s=>s.subject==='英语');
 const baseline=await getPracticeSubjects();
 assert.equal(english(baseline).curricular,1);
 const scopeWrites=[];
 parent.on('request',request=>{
  if(request.method()==='PATCH'&&new URL(request.url()).pathname.includes('/practice/scopes/')) scopeWrites.push(request);
 });
 async function chooseTab(nav,name){
   const button=nav.getByRole('button',{name,exact:true});
   if(!await button.isVisible())await nav.getByRole('button',{name:'更多',exact:true}).tap();
   await button.tap();
 }
 const navigation=parent.getByRole('navigation',{name:'学习资料导航'});
 await chooseTab(navigation,'错题本');
 const list=parent.getByRole('region',{name:'错题本'});
 const scopeFilters=list.getByRole('combobox',{name:/^归属/});
 const subjects=list.getByRole('combobox',{name:/^科目/});
 const changeFilter=async(button,query)=>{
  const response=parent.waitForResponse(r=>{const u=new URL(r.url());return u.pathname.endsWith('/learning/mistakes')&&u.searchParams.get(query[0])===query[1]&&r.ok();});
  await button.tap();
  const label=({extracurricular:'课外',unknown:'待分类'})[query[1]]??query[1];
  await list.getByRole('option',{name:label,exact:true}).tap();
  await response;
 };
 await changeFilter(subjects,['subject','英语']);
 await changeFilter(scopeFilters,['scope','extracurricular']);
 await list.getByRole('heading',{name:'我的错题本 · 1题',exact:true}).waitFor();
 assert.equal(await list.locator('.mistake-scope .mistake-scope-chip').textContent(),'课外');
 assert.equal(await list.getByRole('group',{name:'错题筛选与排序'}).getByRole('combobox').count(),3);
 assert.equal(await scopeFilters.textContent(),'课外');
 await chooseTab(navigation,'小练习');
 const englishPractice=parent.locator('.practice-subjects article').filter({has:parent.getByRole('heading',{name:'英语',exact:true})});
 assert.equal(await englishPractice.getByRole('button',{name:'准备这科练习',exact:true}).isEnabled(),true);
 assert.deepEqual(await getPracticeSubjects(),baseline);
 assert.equal(scopeWrites.length,0);
 await chooseTab(navigation,'错题本');
 await changeFilter(subjects,['subject','英语']);
 await changeFilter(scopeFilters,['scope','unknown']);
 await list.locator('.mistake-scope .mistake-scope-chip').filter({hasText:/^待分类$/}).waitFor();
 const edit=list.getByRole('button',{name:/更改本题归属/});
 await edit.tap();
 const scopeDialog=parent.getByRole('dialog',{name:'更改本题归属',exact:true});
 const select=scopeDialog.getByLabel('本题归属');
 const saveScope=scopeDialog.getByRole('button',{name:'保存归属',exact:true});
 assert.ok(await saveScope.isDisabled());
 await select.selectOption('curricular');
 await scopeDialog.getByRole('button',{name:'取消',exact:true}).tap();
 await scopeDialog.waitFor({state:'hidden'});
 assert.deepEqual(await getPracticeSubjects(),baseline);
 assert.equal(scopeWrites.length,0);
 await edit.tap();
 await select.selectOption('curricular');
 assert.equal(scopeWrites.length,0);
 await saveScope.tap();
 await scopeDialog.waitFor({state:'hidden'});
 await list.getByText('这个分类暂时没有已核验的错题。',{exact:true}).waitFor();
 assert.equal(scopeWrites.length,1);
 const after=await getPracticeSubjects();
 assert.deepEqual(after,baseline.map(s=>s.subject==='英语'?{...s,curricular:s.curricular+1,unknown:s.unknown-1}:s));
 await chooseTab(navigation,'小练习');
 await englishPractice.getByText('2道课内错题 · 0道待分类',{exact:true}).waitFor();
 const childNavigation=page.getByRole('navigation',{name:'学习资料导航'});
 await chooseTab(childNavigation,'错题本');
 await page.locator('.mistake-entry').first().waitFor();
 assert.equal(await page.getByRole('button',{name:/更改本题归属/}).count(),0);
 const fromLegacy=await getPracticeSubjects();
 const chinese=values=>values.find(item=>item.subject==='语文');
 const legacySource=chinese(fromLegacy).pendingSources[0];
 const scopeRequest={source:{kind:legacySource.kind,id:legacySource.id,date:legacySource.date},scope:'curricular'};
 assert.equal((await api(page,'learning/source-scope','PATCH',scopeRequest)).status,403);
 const chinesePractice=parent.locator('.practice-subjects article').filter({has:parent.getByRole('heading',{name:'语文',exact:true})});
 await chinesePractice.getByText('查看待补归属的原作业',{exact:true}).tap();
 await chinesePractice.getByRole('button',{name:/模拟往期练习/}).tap();
 const sourceDialog=parent.getByRole('dialog',{name:'原作业归属',exact:true});
 await sourceDialog.getByLabel('作业归属').selectOption('curricular');
 await sourceDialog.getByRole('button',{name:'保存作业归属',exact:true}).tap();
 await sourceDialog.waitFor({state:'hidden'});
 await chooseTab(navigation,'小练习');
 await chinesePractice.getByText('3道课内错题 · 1道待分类',{exact:true}).waitFor();
 assert.equal(chinese(await getPracticeSubjects()).curricular,chinese(fromLegacy).curricular+2);
 assert.equal(chinese(await getPracticeSubjects()).unknown,chinese(fromLegacy).unknown-2);
 console.log('HOMEWORK_SCOPE_SOURCE_OK=true source-link,once-per-assignment,two-mistakes,child-permission');
 console.log('PRINT_GRADE_PARENT_REVIEW_SCOPE_OK');
 await chooseTab(navigation,'课程资料库');await parent.getByRole('button',{name:'添加教材或练习册'}).tap();const editor=parent.getByRole('dialog',{name:'添加课程资料',exact:true});await editor.getByLabel('资料名称',{exact:false}).fill('模拟数学课程');await editor.getByLabel('学科',{exact:false}).selectOption('数学');await editor.getByLabel('教材版本／出版社（选填）').fill('模拟版本');await editor.getByLabel('当前单元或章节（选填）').fill('第一单元');await editor.getByRole('button',{name:'保存资料信息'}).tap();await editor.waitFor({state:'hidden'});
 const card=parent.locator('.curriculum-card').filter({hasText:'模拟数学课程'});await card.locator('input[type=file]').setInputFiles({name:'synthetic-page.jpg',mimeType:'image/jpeg',buffer:Buffer.from(photo,'base64')});await card.getByText('已保存1个原件 · 已整理0页。未整理页面仅保存原件，不声称系统已读过。',{exact:true}).waitFor();await card.getByText('选择需要AI整理的原件页码',{exact:true}).tap();await card.getByRole('button',{name:'整理这些页',exact:true}).tap();await card.getByText(/已保存1个原件 · 已整理1页/).waitFor({timeout:25000});await card.getByRole('button',{name:'查看已整理内容与来源'}).tap();await card.getByRole('heading',{name:'synthetic-page.jpg · 原件第1页'}).waitFor();await card.getByRole('button',{name:'修正这页整理内容'}).tap();const correction=parent.getByRole('dialog',{name:'核对原件第1页'});await correction.getByLabel('整理内容',{exact:false}).fill('模拟家长更正：整数加法知识。');await correction.getByRole('button',{name:'保存原页更正'}).tap();await correction.waitFor({state:'hidden'});await card.getByText('模拟家长更正：整数加法知识。',{exact:true}).waitFor();
 console.log('CURRICULUM_IMAGE_AND_CORRECTION_OK');
 const pdf=syntheticPDF();await card.locator('input[type=file]').setInputFiles({name:'synthetic-book.pdf',mimeType:'application/pdf',buffer:pdf});await card.getByText(/已保存2个原件 · 已整理1页/).waitFor();await card.getByLabel('选择原件',{exact:false}).selectOption({label:'synthetic-book.pdf'});await card.getByLabel('结束原件页',{exact:false}).fill('2');await card.getByRole('button',{name:'整理这些页',exact:true}).tap();await card.getByText(/已保存2个原件 · 已整理3页/).waitFor({timeout:25000});const materials=(await api(parent,'learning/practice/materials')).data.items,m=materials.find(v=>v.title==='模拟数学课程'),storedPDF=m.files.find(f=>f.name==='synthetic-book.pdf');const original=await parent.request.get(base+'/assistant-api/learning/practice/files/'+storedPDF.id);assert.deepEqual(await original.body(),pdf);const jobs=m.jobs.length;await card.getByRole('button',{name:'整理这些页',exact:true}).tap();assert.equal((await api(parent,'learning/practice/materials')).data.items.find(v=>v.id===m.id).jobs.length,jobs);console.log('CHECKING_CSRF');assert.equal((await parent.request.post(base+'/assistant-api/learning/practice/generate',{headers:{Origin:'https://untrusted.invalid'},data:{subject:'语文'}})).status(),403);
 await parent.getByRole('button',{name:'课程资料使用教程',exact:true}).tap();help=parent.locator('.study-tutorial');await help.locator('img').evaluate(i=>i.decode());await help.getByRole('button',{name:'下一页',exact:true}).tap();await help.locator('img').evaluate(i=>i.decode());await parent.keyboard.press('Escape');for(const scheme of ['light','dark']){await parent.emulateMedia({colorScheme:scheme});for(const width of [320,390,768,1280]){await parent.setViewportSize({width,height:900});await noOverflow(parent);await parent.screenshot({path:output+`/materials-${scheme}-${width}.png`,fullPage:true});}}
 for(const topic of ['practice','materials'])for(const n of [1,2])assert.equal((await parent.request.get(base+`/tutorials/${topic}-${n}.png`)).status(),200);
 assert.deepEqual(errors,[]);await ctx.storageState({path:output+"/child-state.json"});await pc.storageState({path:output+"/parent-state.json"});await pc.close();await ctx.close();console.log('PRACTICE_UI_OK=true real-api,worker,print,download,parent-answer-permissions,photo-compression,grading,parent-correction,2-points,scope-filters,raw-originals,PDF-rendering,selected-page-index,duplicate-index,CSRF,OCR-correction,4-tutorial-images,nested-dialog,light-dark,320-390-768-1280');
}finally{await browser.close();}
