import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const root=process.env.READING_QA_DIRECTORY,base=process.env.SMOKE_BASE_URL||'https://127.0.0.1:13465',out=process.env.SMOKE_OUTPUT_DIR;
assert.ok(root.endsWith('/xiaobu-reading-qa'));
const engines=await import(pathToFileURL(process.env.SMOKE_PLAYWRIGHT_PACKAGE).href),engine=engines[process.env.SMOKE_BROWSER||'chromium'];
const browser=await engine.launch({headless:true,args:process.env.SMOKE_BROWSER==='webkit'?[]:['--no-sandbox']});await mkdir(out,{recursive:true});
try{
 const page=await browser.newPage({ignoreHTTPSErrors:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true,colorScheme:process.env.SMOKE_BROWSER==='webkit'?'dark':'light'}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 // Exercise the actual recorder and WAV encoder with a synthetic microphone; no child audio leaves the test.
 await page.addInitScript(()=>{
  window.__stopped=0;window.__deny=false;
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{if(window.__deny)throw new DOMException('Denied','NotAllowedError');return{getTracks:()=>[{stop(){window.__stopped++;}}]};}}});
  class FakeContext {sampleRate=16000;destination={};async resume(){}async close(){}createMediaStreamSource(){return{connect(){},disconnect(){}};}createGain(){return{gain:{value:0},connect(){},disconnect(){}};}createScriptProcessor(){let callback,interval;return{set onaudioprocess(fn){callback=fn;if(fn)interval=setInterval(()=>callback?.({inputBuffer:{getChannelData:()=>new Float32Array(4096).fill(.1)}}),50);else clearInterval(interval);},connect(){},disconnect(){clearInterval(interval);}};}}
  Object.defineProperty(window,'AudioContext',{configurable:true,value:FakeContext});
 });
 const api=async(path,data,method='POST')=>{const r=await page.request.fetch(base+'/assistant-api/'+path,{method,headers:{Origin:base},...(data?{data}:{})});return{status:r.status(),data:await r.json()};};
 assert.equal((await api('parent-setup',{setupCode:(await readFile(root+'/parent-setup-code','utf8')).trim(),username:'qa-parent',name:'模拟家长',password:'Synthetic-reading-2026'})).status,200);
 const created=await api('reading/books',{title:'模拟阅读书',totalPages:120});assert.equal(created.status,200);const id=created.data.id;
 const state0=(await api('reading/state',undefined,'GET')).data;
 const log=await api('reading/logs',{id:crypto.randomUUID(),version:0,bookId:id,date:state0.today,startPage:111,endPage:120,minutes:15,summary:'他去找了自己的好朋友。'});assert.equal(log.status,200);assert.equal(log.data.book.finished,true);
 await page.goto(base+'/reading/');await page.locator('.reading-question').first().waitFor();
 await page.locator('.reading-library>summary').click();await page.getByText('已读到第 120 页 / 共 120 页 · 15分钟',{exact:false}).waitFor();assert.equal(await page.locator('.reading-books .shelf-finished').count(),1);assert.equal(await page.getByRole('button',{name:'确认读完'}).count(),0);
 const q=page.locator('.reading-question').first(),draft=q.getByLabel('我的回答'),send=q.getByRole('button',{name:'发给小步',exact:true});
 await draft.fill('我觉得');await page.evaluate(()=>window.__deny=true);await q.getByRole('button',{name:'语音回答',exact:true}).click();await q.getByText('未获得麦克风权限',{exact:false}).waitFor();assert.equal(await draft.inputValue(),'我觉得');await page.evaluate(()=>window.__deny=false);
 let transcriptions=0,fail=true;await page.route('**/assistant-api/transcribe',async route=>{transcriptions++;await new Promise(r=>setTimeout(r,250));await route.fulfill({status:fail?503:200,contentType:'application/json',body:JSON.stringify(fail?{error:'模拟识别失败'}:{text:'因为他需要朋友的帮助。'})});});
 async function speak(){await q.getByRole('button',{name:'语音回答',exact:true}).click();await q.getByRole('button',{name:'结束录音',exact:true}).waitFor();assert.equal(await send.isDisabled(),true);await page.waitForTimeout(350);await q.getByRole('button',{name:'结束录音',exact:true}).click();}
 await speak();await q.getByText('模拟识别失败',{exact:true}).waitFor();assert.equal(await draft.inputValue(),'我觉得');
 fail=false;await speak();await page.waitForFunction(()=>document.querySelector('.reading-question textarea')?.value.includes('需要朋友'));assert.equal(await draft.inputValue(),'我觉得\n因为他需要朋友的帮助。');assert.equal(await send.isEnabled(),true);
 // Cancelled recordings release the microphone and send nothing.
 const count=transcriptions;await q.getByRole('button',{name:'语音回答',exact:true}).click();await q.getByRole('button',{name:'结束录音',exact:true}).waitFor();await q.getByRole('button',{name:'取消语音',exact:true}).click();assert.equal(transcriptions,count);assert.ok(await page.evaluate(()=>window.__stopped>=3));
 await page.route('**/assistant-api/reading/logs/*/reply',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'模拟保存失败'})}));await send.click();await q.getByText('模拟保存失败',{exact:true}).waitFor();assert.match(await draft.inputValue(),/需要朋友/);await page.unroute('**/assistant-api/reading/logs/*/reply');
 for(const width of [320,390,768]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await q.screenshot({path:out+'/reading-voice-'+width+'.png'});}
 await send.click();await q.getByRole('heading',{name:'孩子的回答',exact:true}).waitFor();await page.reload();await page.getByText('我觉得\n因为他需要朋友的帮助。',{exact:true}).waitFor();
 await page.locator('.reading-history>summary').click();await page.locator('.reading-history-entry>summary').first().click();await page.locator('.reading-history-entry .reading-saved-answer').waitFor();
 await page.locator('.reading-question').first().getByRole('button',{name:'修改回答',exact:true}).click();await q.getByRole('button',{name:'语音回答',exact:true}).click();await q.getByRole('button',{name:'结束录音',exact:true}).waitFor();
 // Changing tabs cancels capture instead of transcribing into a hidden answer.
 const stopBefore=await page.evaluate(()=>window.__stopped);await page.locator('.study-nav-item[aria-label="成长与奖励"]:visible').first().click();await page.waitForFunction(n=>window.__stopped>n,stopBefore);
 const current=(await api('reading/state',undefined,'GET')).data,book=current.books.find(b=>b.id===id);assert.equal(current.stats.booksFinished,1);assert.equal(current.growth.balance,log.data.pointsAdded);
 await page.goto(base+'/reading/');await page.locator('.reading-library>summary').click();
 await page.getByRole('button',{name:'修改模拟阅读书的书籍信息',exact:true}).click();const dialog=page.getByRole('dialog',{name:'修改书籍信息',exact:true});await dialog.getByText('记录已到末页',{exact:false}).waitFor();await dialog.getByLabel('总页数（选填）',{exact:true}).fill('130');await dialog.getByRole('button',{name:'保存书籍信息',exact:true}).click();await dialog.waitFor({state:'hidden'});await page.locator('.reading-books .shelf-reading').waitFor();
 const corrected=(await api('reading/state',undefined,'GET')).data;assert.equal(corrected.stats.booksFinished,0);assert.equal(corrected.books.find(b=>b.id===id).finishedOn,null);
 assert.deepEqual(errors,[]);console.log('READING_AUTO_FINISH_VOICE_AND_HISTORY_OK',process.env.SMOKE_BROWSER);
}finally{await browser.close();}
