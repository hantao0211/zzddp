// Static preview with synthetic homework notes. No real account or photo requests.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {resolve} from "node:path";
import {createPreviewServer} from "../../scripts/serve-preview.cjs";
const puppeteer = createRequire(import.meta.url)(process.env.SMOKE_PUPPETEER_PACKAGE || "puppeteer-core");
const browser = await puppeteer.launch({executablePath:process.env.SMOKE_CHROME,headless:"shell"});
const server = createPreviewServer(resolve("out"));
try {
  await new Promise(done=>server.listen(0,"127.0.0.1",done));
  const origin="http://127.0.0.1:"+server.address().port;
  const page=await browser.newPage();
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  const date="2026-12-12";
  const summary={enabled:true,pages:1,finished:1,pending:0,failed:0,incomplete:1,correct:0,wrong:0,feedback:0,uncertain:0,passedWithNote:0,blank:0,tasks:{}};
  const note=["页面包含三段练习。按familyRules核对已写内容。",...[
    "左上标题：春游","左上第一句：清风吹过田野","右上标题：小池","右上第一句：泉眼无声惜细流",
    "右上第二句：树阴照水爱晴柔","左下标题：小路","左下末句：一条长长的小路","右下注释①：田野",
    "右下注释②：春风","全图左栏 练习题一","全图左栏 "+"longword".repeat(24)
  ].map(t=>"尚未完整识别："+t)].join("；");
  const batch={id:"demo",title:"家庭默写",subject:"语文",status:"done",primaryPageId:"demo-page",note:"",
    result:{version:"grading-v2",scopeComplete:false,note,questions:[]}};
  await page.setRequestInterception(true);
  page.on("request",r=>{
    const u=new URL(r.url()),p=u.pathname;
    if(u.protocol==="data:")return r.continue();
    if(u.origin!==origin)return r.abort();
    if(!p.startsWith("/assistant-api/"))return r.continue();
    const json=value=>r.respond({contentType:"application/json",body:JSON.stringify(value)});
    if(p.endsWith("/status"))return json({authenticated:true,available:true,accounts:true,viewer:{id:"demo",role:"admin",name:"模拟家长"}});
    if(p.endsWith("/homework-context"))return json({date,revision:1,availableDates:[date],hasMaterials:true,status:"processed",taskCount:1,entries:[],familyNotes:[],uncertainties:[]});
    if(p.endsWith("/learning/state"))return json({date,status:"processed",pending:false,dates:[date],quota:{calls:1,limit:60},grading:summary,uploads:[],
      report:{date,memoId:null,unclassified:[],familyNotes:[],unassigned:[],uncertainties:[],tasks:[]}});
    if(p.endsWith("/learning/grading"))return json({summary,batches:[batch]});
    if(p.endsWith("/reading/state"))return json(null);
    return json({items:[],total:0});
  });
  for(const width of [390,320,430]){
    await page.setViewport({width,height:844,isMobile:true,hasTouch:true});
    await page.goto(origin+"/?studyDate="+date+"&gradingRun=demo");
    await page.waitForSelector(".grade-unread summary",{visible:true});
    const snapshot=async name=>{
      if(process.env.SMOKE_OUTPUT_DIR)await page.screenshot({path:process.env.SMOKE_OUTPUT_DIR+"/"+width+name+".png"});
    };
    assert.equal(await page.$$eval(".grade-unread details",els=>els.length),5);
    assert.equal(await page.$(".grade-unread details[open]"),null);
    await snapshot("-summary");
    await page.click(".grade-unread details:nth-of-type(2) summary");
    await page.waitForSelector(".grade-unread details[open] li",{visible:true});
    assert.equal(await page.$$eval(".grade-unread details[open] li",els=>els.length),3);
    await snapshot("-expanded");
    await page.click(".grade-unread details:last-child summary");
    await page.click(".grade-observation-toggle summary");
    const text=await page.$eval(".grade-detail-body",el=>el.innerText);
    assert.match(text,/这页还没有逐题结果/);
    assert.match(text,/按家庭约定核对已写内容/);
    assert.doesNotMatch(text,/familyRules|尚未完整识别/);
    assert.ok(await page.$eval(".grade-detail-body",el=>el.scrollWidth<=el.clientWidth));
    console.log("Grade page note OK",width);
  }
  assert.deepEqual(errors,[]);
} finally { await browser.close();server.close(); }
