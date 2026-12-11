import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const engines=await import(pathToFileURL(process.env.SMOKE_PLAYWRIGHT_PACKAGE).href),name=process.env.SMOKE_BROWSER||'chromium',base='https://127.0.0.1:14465',out=process.env.SMOKE_OUTPUT_DIR;
await mkdir(out,{recursive:true});const browser=await engines[name].launch({headless:true,args:name==='chromium'?['--no-sandbox']:[]});
try{
 const page=await browser.newPage({ignoreHTTPSErrors:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true});page.setDefaultTimeout(10000);
 let confirmed=false,fail=false,hasPhoto=false,mode='review';const writes=[],errors=[],date='2026-11-20';
 page.on('pageerror',e=>errors.push(e.message));
 const state=()=>({date,status:'processed',pending:false,dates:[date],note:'',quota:{calls:0,limit:100},writtenCompletionEnabled:true,uploads:[{id:'memo',date,kind:'memo',status:'processed',createdAt:'',note:'',aiMs:0,subjects:['语文'],issues:[],files:[]},...(hasPhoto?[{id:'upload',date,kind:'homework',status:'processed',createdAt:'',note:'',aiMs:0,subjects:['数学'],issues:[],files:[{id:'file',name:'模拟照片.png',stored:true,size:1,pages:[{id:'photo',number:1}]}]}]:[])],report:{date,memoId:'memo',updatedAt:'',uncertainties:[],unassigned:[],unclassified:[],familyNotes:[],tasks:[{id:'task',subject:'语文',title:mode==='review'?'温习作文':'誊写作文',requirement:mode==='review'?'温习作文。':'誊写作文。',format:mode==='review'?'reading':'written',coverage:'none',missing:['口头或阅读任务，照片不能证明已完成。'],schoolCompletionToken:'a'.repeat(64),...(mode==='review'?{completionToken:'b'.repeat(64)}:{}),...(confirmed?{selfCompletion:{confirmedBy:'模拟家长',confirmedAt:'2026-11-20T10:00:00Z',role:'parent'}}:{}),evidence:[],memoEvidence:[],writtenCompletion:null,reviewActivity:null}]}});
 await page.route('**/assistant-api/**',async r=>{const req=r.request(),path=new URL(req.url()).pathname,send=(v,status=200)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(v)});
  if(path.endsWith('/status'))return send({authenticated:true,available:true,accounts:true,viewer:{id:'11111111-1111-4111-8111-111111111111',role:'parent',username:'qa',name:'模拟用户'}});
  if(path.endsWith('/reading/state'))return send(null);if(path.endsWith('/learning/state'))return send(state());
  if(path.endsWith('/learning/essay'))return send({status:'missing',notes:[],pages:0,done:0,body:'',title:'模拟作文',complete:false,canPrepare:false});
  if(path.endsWith('/learning/task-completion')){const v=req.postDataJSON();writes.push(v);assert.equal(v.token,'b'.repeat(64));if(fail){fail=false;return send({error:'模拟保存失败'},503);}confirmed=v.completed;return send({completed:confirmed});}
  assert.equal(req.method(),'GET','unexpected write '+path);return send({items:[],total:0});
 });
 const load=()=>page.goto(base+'/?studyDate='+date,{waitUntil:'networkidle'});
 const open=async()=>{await page.getByRole('button',{name:`查看${mode==='review'?'温习作文':'誊写作文'}的完成情况`,exact:true}).click();return page.getByRole('dialog',{name:'这项作业的情况',exact:true});};
 await load();await page.getByRole('button',{name:'确认温习作文完成',exact:true}).waitFor();assert.equal(await page.getByText('去处理 →',{exact:true}).count(),0);
 let dialog=await open();await dialog.getByRole('button',{name:'确认温习作文完成',exact:true}).waitFor();assert.doesNotMatch(await dialog.innerText(),/这项还卡在哪里|待核对的范围|不能证明|尚未判断|未匹配|未上传/);
 for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});for(const width of [320,390,1280]){await page.setViewportSize({width,height:900});assert.ok(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth+1));await page.screenshot({path:out+`/review-${scheme}-${width}.png`});}}
 fail=true;await dialog.getByRole('button',{name:'确认温习作文完成',exact:true}).click();await dialog.getByRole('alert').first().waitFor();assert.equal(confirmed,false);
 await dialog.getByRole('button',{name:'确认温习作文完成',exact:true}).click();await dialog.getByText('这项已完成',{exact:true}).waitFor();assert.equal(confirmed,true);
 await dialog.getByRole('button',{name:'撤销温习作文完成',exact:true}).click();await dialog.getByText('完成后直接确认',{exact:true}).waitFor();assert.equal(confirmed,false);
 mode='written';await load();assert.equal(await page.getByText('去处理 →',{exact:true}).count(),0);dialog=await open();assert.match(await dialog.innerText(),/未上传/);assert.doesNotMatch(await dialog.innerText(),/尚未判断|待核对的范围|这项还卡在哪里|不能证明/);await dialog.getByRole('button',{name:'上传这项作业',exact:true}).waitFor();
 hasPhoto=true;await load();dialog=await open();assert.match(await dialog.innerText(),/照片待匹配/);assert.doesNotMatch(await dialog.innerText(),/未上传|待核对的范围|尚未判断/);
 assert.deepEqual(errors,[]);console.log('TASK_STATE_UI_OK',name);
}finally{await browser.close();}
