// Synthetic family. Exercise the normal task detail in a narrow mobile viewport.
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const {chromium,webkit}=await import(pathToFileURL(process.env.SMOKE_PLAYWRIGHT_PACKAGE).href);
const base=process.env.SMOKE_BASE_URL;
assert.ok(base);
const engine=process.env.SMOKE_BROWSER==="webkit"?webkit:chromium;
const browser=await engine.launch({headless:true,args:engine===chromium?["--no-sandbox"]:[]});
const date="2026-11-25", token="a".repeat(64);
const evidence={fileId:"page",page:1,excerpt:"模拟作答"};
const task={id:"t",subject:"语文",title:"模拟听写",requirement:"听写",format:"written",coverage:"complete",missing:[],evidence:[evidence],memoEvidence:[],writtenCompletion:{version:"written-v2",status:"unclear",reason:"有一处待复查",parts:[{label:"12春雨处红笔难辨",status:"unclear",evidence}]}};
try {
 for(const scenario of ["parent","otherPage","secondIssue","child"]) {
  const role=scenario==="child"?"child":"parent";
  const unresolved=task.writtenCompletion.parts[0];
  const currentTask={...task,writtenCompletion:{...task.writtenCompletion,parts:scenario==="secondIssue"?[unresolved,{...unresolved,label:"签字",status:"blank"}]:[unresolved]}};
  const counts={correct:1,wrong:0,blank:0,uncertain:0,pending:0,failed:0,incomplete:0,feedback:0};
  const page=await browser.newPage({viewport:{width:375,height:800},isMobile:true,hasTouch:true,colorScheme:process.env.SMOKE_COLOR_SCHEME,ignoreHTTPSErrors:true});
  let latest,submitted,savedRule;
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/assistant-api/**",async route=>{
    const path=new URL(route.request().url()).pathname;
    const send=value=>route.fulfill({contentType:"application/json",body:JSON.stringify(value)});
    if(path.endsWith("/grading"))return send({batches:[{id:"r",taskIds:["t"],status:"done",primaryPageId:scenario==="otherPage"?"another":"page",result:{scopeComplete:true,questions:[{id:"q",sourcePartLabels:["第12项春雨订正"],label:"第12项 春雨（订正）",expectedAnswer:"春雨",studentAnswer:"春雨",verdict:"correct",familyReview:{evidence:"家长已判对",correction:""},evidence:[evidence]}]}}]});
    if(path.endsWith("/status")) return send({authenticated:true,available:true,accounts:true,viewer:{id:role,role,username:role,name:"模拟账号"}});
    if(path.endsWith("/completion-feedback/convention")){savedRule=route.request().postDataJSON();return send({saved:true});}
    if(path.endsWith("/completion-feedback")){submitted=route.request().postDataJSON();latest={id:"receipt",reason:submitted.reason,note:submitted.note,status:submitted.confirm?"confirmed":"pending"};return send({id:latest.id});}
    if(path.endsWith("/learning/state")) return send({date,status:"processed",pending:latest?.status==="pending",quota:{calls:0,limit:100},writtenCompletionEnabled:true,dates:[date],
      uploads:[{id:"upload",date,kind:"homework",status:"processed",subjects:["语文"],issues:[],files:[{id:"file",name:"模拟作业.jpg",stored:true,pages:[{id:"page",number:1}]}]}],
      grading:{enabled:true,...counts,pages:1,finished:1,tasks:{t:counts}},completionFeedback:{t:{token,latest}},report:{date,memoId:"memo",updatedAt:"",tasks:[currentTask],unclassified:[],unassigned:[],uncertainties:[],familyNotes:[]}});
    if(path.includes("/pages/"))return route.fulfill({contentType:"image/png",body:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jA5sAAAAASUVORK5CYII=","base64")});
    return send(null);
  });
  await page.goto(base+"/?studyDate="+date);
  await page.getByRole("button",{name:"查看模拟听写的完成情况",exact:true}).click();
  const dialog=page.getByRole("dialog");
  const confirm=dialog.getByRole("button",{name:"确认整项已做完",exact:true});
  if(scenario==="parent"){
    await confirm.click();
    await dialog.getByText("家长已确认写完",{exact:true}).waitFor();
    assert.equal(submitted.confirm,true);
    assert.equal(submitted.token,token);
    assert.equal(submitted.taskId,"t");
    assert.equal(await confirm.count(),0);
    await page.reload();
    await page.getByRole("button",{name:"查看模拟听写的完成情况",exact:true}).click();
    await dialog.getByText("家长已确认写完",{exact:true}).waitFor();
  }else{
    await dialog.getByText("查看完成依据",{exact:true}).waitFor();
    if(scenario==="otherPage")await dialog.getByText("正在读取题目…",{exact:true}).waitFor({state:"hidden"});
    assert.equal(await confirm.count(),0);
    assert.equal(submitted,undefined);
  }
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log("PASS parent confirms the sole reviewed concern; reload persists; no shortcut for another page, multiple concerns or child");
} finally {await browser.close();}
