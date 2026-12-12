import {createServer} from 'node:http';import {readFileSync,mkdirSync} from 'node:fs';import assert from 'node:assert/strict';import {chromium,webkit} from 'playwright';
const root=process.env.SMOKE_OUTPUT_DIR;const server=createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/qa.js'?'text/javascript':req.url==='/qa.css'?'text/css':'text/html');res.end(req.url==='/qa.js'||req.url==='/qa.css'?readFileSync(root+req.url):'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/qa.css"><div id="root"></div><script src="/qa.js"></script>')});await new Promise(r=>server.listen(28418,'127.0.0.1',r));mkdirSync(root+'/screens',{recursive:true});
try{for(const [name,engine] of Object.entries({chromium,webkit})){
 const browser=await engine.launch({headless:true,args:name==='chromium'?['--no-sandbox']:[]});
 try{const page=await browser.newPage({viewport:{width:390,height:844}});const errors=[];let queued=false,fail=true,writes=0;page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/qa/state',r=>r.fulfill({json:{queued}}));
 await page.route('**/assistant-api/**',async r=>{const path=new URL(r.request().url()).pathname;
 if(path.includes('/pages/'))return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="400" height="500"><rect width="400" height="500" fill="#eceddf"/><text x="30" y="50">Synthetic page</text></svg>'});
 if(path.endsWith('/retry')){writes++;assert.equal(path,'/assistant-api/learning/uploads/synthetic-upload/retry');if(fail){fail=false;return r.fulfill({status:503,json:{error:'模拟网络故障，请重试'}});}queued=true;return r.fulfill({json:{ok:true}});}
 assert.equal(r.request().method(),'GET','unexpected mutation '+path);return r.fulfill({json:{}});
 });
 await page.goto('http://127.0.0.1:28418');await page.getByRole('button',{name:'重试识别',exact:true}).waitFor();
 assert.match(await page.locator('main').innerText(),/已收到2张照片/);assert.doesNotMatch(await page.locator('main').innerText(),/待匹配|这项还卡在哪里|未作答|上传这项作业|已对应照片 · 0/);
 assert.equal(await page.getByRole('button',{name:'上传作业',exact:true}).count(),0);
 for(const theme of ['light','dark'])for(const width of [320,390,1280]){await page.emulateMedia({colorScheme:theme});await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+name+width);await page.screenshot({path:root+'/screens/'+name+'-'+theme+'-'+width+'.png',fullPage:true});}
 await page.getByRole('button',{name:'重试识别',exact:true}).click();await page.getByRole('alert').filter({hasText:'模拟网络故障'}).waitFor();assert.equal(queued,false);
 await page.getByRole('button',{name:'重试识别',exact:true}).click();await page.getByText('识别中',{exact:false}).first().waitFor();assert.equal(await page.getByRole('button',{name:'重试识别',exact:true}).count(),0);assert.equal(writes,2);assert.deepEqual(errors,[]);console.log(name+': 6 layouts, originals, retry error and success passed');
 }finally{await browser.close()}
}}finally{server.close()}
