// Synthetic receipts only. All API traffic is intercepted; no real signatures or data.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const engines=await import(pathToFileURL(process.env.SMOKE_PLAYWRIGHT_PACKAGE).href),name=process.env.SMOKE_BROWSER||'chromium',base=process.env.SMOKE_BASE_URL||'https://127.0.0.1:14465',out=process.env.SMOKE_OUTPUT_DIR;
await mkdir(out,{recursive:true});const browser=await engines[name].launch({headless:true,args:name==='chromium'?['--no-sandbox']:[]});
try{
 const page=await browser.newPage({ignoreHTTPSErrors:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true});page.setDefaultTimeout(10000);
 let mode='legacy',role='parent',confirmed=false,hasPhoto=true,failNext=false;const writes=[],errors=[],date='2026-11-20',evidence={fileId:'photo',page:1,excerpt:'模拟回执签字位置'};
 page.on('pageerror',e=>errors.push(e.message));
 const state=()=>({date,status:'processed',pending:mode==='pending',dates:[date],note:'',quota:{calls:0,limit:100},writtenCompletionEnabled:true,uploads:[{id:'memo',date,kind:'memo',status:'processed',createdAt:'',note:'',aiMs:0,subjects:['语文'],issues:[],files:[]},...(hasPhoto?[{id:'upload',date,kind:'homework',status:'processed',createdAt:'',note:'',aiMs:0,subjects:['语文'],issues:[],files:[{id:'file',name:'模拟照片.png',stored:true,size:1,pages:[{id:'photo',number:1}]}]}]:[])],completionFeedback:hasPhoto?{task:{token:'b'.repeat(64)}}:{},report:{date,memoId:'memo',updatedAt:'',uncertainties:[],unassigned:[],unclassified:[],familyNotes:[],tasks:[{id:'task',subject:'语文',title:'模拟回执',requirement:'请家长阅读通知并签字',format:'other',coverage:hasPhoto?'complete':'none',missing:[],completionToken:'a'.repeat(64),...(confirmed?{selfCompletion:{confirmedBy:'模拟家长',confirmedAt:'2026-11-20T10:00:00Z',role:'parent'}}:{}),evidence:hasPhoto?[evidence]:[],memoEvidence:[],writtenCompletion:mode==='legacy'||mode==='pending'?null:{version:'receipt-v1',scopeComplete:true,status:mode==='done'?'done':mode==='missing'?'incomplete':'unclear',reason:mode==='done'?'已看到对应通知回执的签字，本项已完成。':mode==='missing'?'尚未看到所需签字，可签好后补传照片或由家长手动确认。':'签字笔迹尚未看清，可补拍或由家长手动确认。',parts:[{label:'家长签字栏',status:mode==='done'?'answered':mode==='missing'?'blank':'unclear',evidence}]}}]}});
 await page.route('**/assistant-api/**',async r=>{const req=r.request(),path=new URL(req.url()).pathname,send=(v,status=200)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(v)});
  if(path.endsWith('/status'))return send({authenticated:true,available:true,accounts:true,viewer:{id:'11111111-1111-4111-8111-111111111111',role,username:'qa',name:'模拟用户'}});
  if(path.endsWith('/reading/state'))return send(null);if(path.endsWith('/learning/state'))return send(state());
  if(path.endsWith('/learning/task-completion')){const v=req.postDataJSON();writes.push(v);assert.equal(v.token,'a'.repeat(64));if(failNext){failNext=false;return send({error:'模拟保存失败'},503);}confirmed=v.completed;return send({completed:confirmed});}
  if(path.endsWith('/learning/completion-recheck')){writes.push(req.postDataJSON());assert.equal(req.postDataJSON().token,'b'.repeat(64));mode='pending';return send({queued:true});}
  if(path.includes('/learning/pages/'))return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>'});
  assert.equal(req.method(),'GET','unexpected write '+path);return send({items:[],total:0});
 });
 const open=async()=>{await page.goto(base+'/?studyDate='+date,{waitUntil:'networkidle'});await page.getByRole('button',{name:'查看模拟回执的完成情况',exact:true}).click();return page.getByRole('dialog',{name:'这项作业的情况',exact:true});};
 let dialog=await open();await dialog.getByRole('button',{name:'重新检查签字',exact:true}).waitFor();assert.match(await dialog.innerText(),/通知回执/);assert.doesNotMatch(await dialog.innerText(),/还没有自动完成检查|未作答|确认写完|查看答案批改/);assert.equal(writes.length,0);
 for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});for(const width of [320,390,1280]){await page.setViewportSize({width,height:900});assert.ok(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth+1));await page.screenshot({path:out+`/receipt-${scheme}-${width}.png`});}}
 await dialog.getByRole('button',{name:'重新检查签字',exact:true}).click();await dialog.getByText('正在核对完成情况',{exact:true}).waitFor();assert.ok(await dialog.getByRole('button',{name:'确认模拟回执完成',exact:true}).isDisabled());assert.equal(writes.length,1);
 mode='missing';dialog=await open();assert.match(await dialog.innerText(),/待签字/);assert.doesNotMatch(await dialog.innerText(),/未作答|题目没写完/);
 hasPhoto=false;mode='legacy';dialog=await open();assert.equal(await dialog.getByRole('button',{name:'重新检查签字',exact:true}).count(),0);failNext=true;await dialog.getByRole('button',{name:'确认模拟回执完成',exact:true}).click();await dialog.getByRole('region',{name:'完成情况',exact:true}).getByRole('alert').waitFor();assert.equal(confirmed,false);
 await dialog.getByRole('button',{name:'确认模拟回执完成',exact:true}).click();await dialog.getByText('这项已完成',{exact:true}).waitFor();assert.equal(confirmed,true);await dialog.getByRole('button',{name:'撤销模拟回执完成',exact:true}).click();await dialog.getByRole('button',{name:'确认模拟回执完成',exact:true}).waitFor();assert.equal(confirmed,false);
 role='child';dialog=await open();assert.equal(await dialog.getByRole('button',{name:'确认模拟回执完成',exact:true}).count(),0);assert.equal(await dialog.getByRole('button',{name:'重新检查签字',exact:true}).count(),0);
 role='parent';hasPhoto=true;mode='done';dialog=await open();await dialog.getByText('这项已完成',{exact:true}).waitFor();assert.equal(await dialog.getByRole('button',{name:'确认模拟回执完成',exact:true}).count(),0);assert.match(await dialog.innerText(),/已签字完成/);assert.deepEqual(errors,[]);
 console.log('RECEIPT_COMPLETION_UI_OK',name);
}finally{await browser.close();}
