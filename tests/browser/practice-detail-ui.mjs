// Static preview with synthetic practice records. No real account or PDF requests.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {resolve} from "node:path";
import {createPreviewServer} from "../../scripts/serve-preview.cjs";
const puppeteer = createRequire(import.meta.url)(process.env.SMOKE_PUPPETEER_PACKAGE || "puppeteer-core");
const browser = await puppeteer.launch({executablePath:process.env.SMOKE_CHROME,headless:"shell"});
const server = createPreviewServer(resolve("out"));
try {
  await new Promise(done=>server.listen(0,"127.0.0.1",done));
  const origin = "http://127.0.0.1:" + server.address().port;
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const date = "2026-12-19";
  const viewer = {id:"test",role:"parent",name:"模拟家长"};
  const items = ["ready","expired"].map((status,i)=>({
    id:(i?"bbbbbbbb":"aaaaaaaa")+"-1111-4111-8111-111111111111",
    subject:i?"数学":"英语",date:i?"2026-11-26":date,status,profileLabel:"4年级第1学期",
    rewardEligible:!i,rewardPoints:2,rewarded:0,expiresOn:"2027-01-01",photos:[],
    sources:[{id:"source",title:"练习",question:"模拟题目",knowledgePoints:["练习"]}],
    paper:{title:"四年级上册课内易错知识点针对性练习（4题，预计12分钟）",
      questions:[{id:"q1",question:"模拟练习",estimatedMinutes:12}]}
  }));
  await page.evaluateOnNewDocument(()=>{
    Object.defineProperty(navigator,"canShare",{value:()=>true});
    Object.defineProperty(navigator,"share",{value:async()=>{}});
  });
  await page.setRequestInterception(true);
  page.on("request",r=>{
    const u=new URL(r.url()),p=u.pathname;
    if(u.protocol==="data:")return r.continue();
    if(u.origin!==origin)return r.abort();
    if(!p.startsWith("/assistant-api/"))return r.continue();
    const send=data=>r.respond({contentType:"application/json",body:JSON.stringify(data)});
    if(p.endsWith("/document"))return r.respond({contentType:"application/pdf",body:"%PDF-1.7 synthetic"});
    if(p.endsWith("/status"))return send({authenticated:true,available:true,accounts:true,viewer});
    if(p.endsWith("/practice/state"))return send({today:date,viewer,items,profile:{grade:4,semester:1},
      rewardRules:{dailyPoints:5,firstPoints:2,laterPoints:1,boost:{enabled:false}},nextPoints:2,
      subjects:[{subject:"英语",curricular:1,unknown:0}],offer:{}});
    if(p.endsWith("/practice/exams"))return send({items:[],total:0,stage:{grade:4,semester:1}});
    if(p.endsWith("/learning/state"))return send({date,dates:[date],pending:false,status:"idle",quota:{calls:0,limit:100},uploads:[],report:null});
    if(p.startsWith("/assistant-api/tutorials/"))return r.respond({status:302,headers:{Location:p.slice(14)}});
    return send({items:[]});
  });
  for (const width of [390,320,375,430,768,1024]) {
    viewer.role=width===375?"child":"parent";
    await page.setViewport({width,height:844,isMobile:width<600,hasTouch:true});
    await page.emulateMediaFeatures([{name:"prefers-color-scheme",value:width===430||width===320?"dark":"light"}]);
    await page.goto(origin+"/?studyDate="+date);
    await (await page.waitForSelector("button::-p-text(15分钟小练习)",{visible:true})).click();
    await page.waitForSelector(".practice-history-row");
    await page.evaluate(()=>document.querySelector(".practice-history-row").closest("details").open=true);
    for (const [i,item] of items.entries()) {
      await (await page.$$(".practice-history-row"))[i].click();
      await page.waitForSelector(".practice-dialog[open]",{visible:true});
      const layout=await page.$eval(".practice-dialog",dialog=>{
        const boxes=sel=>[...dialog.querySelectorAll(sel)].map(b=>{
          const {x,y,width,height}=b.getBoundingClientRect();
          return [x,y,width,height].map(Math.round);
        });
        return {toolbar:boxes(":scope > header button"),actions:boxes(".reading-dialog-body > div > .button"),
          overflow:dialog.scrollWidth>dialog.clientWidth||dialog.getBoundingClientRect().right>innerWidth,
          upload:!!dialog.querySelector(".practice-upload")};
      });
      assert.equal(layout.overflow,false);
      assert.equal(layout.toolbar.length,2);
      assert.equal(layout.toolbar[0][1],layout.toolbar[1][1]);
      assert.ok(layout.toolbar.every(b=>b[2]>=44&&b[3]>=44));
      assert.equal(layout.upload,!i);
      assert.equal(layout.actions.length,i?0:viewer.role==="parent"?3:2);
      for(const b of layout.actions) {
        assert.equal(b[1],layout.actions[0][1]);
        assert.ok(Math.abs(b[2]-layout.actions[0][2])<=1);
        assert.equal(b[3],layout.actions[0][3]);
      }
      await page.click(".practice-dialog > header .study-help");
      await page.waitForSelector(".study-tutorial[open]");
      await page.click('[aria-label="关闭教程"]');
      if(!i) {
        await page.click('.practice-paper-actions [aria-label="下载题单 PDF"]');
        await page.waitForSelector('.practice-paper-actions a[download]');
        const afterSave=await page.$eval(".practice-paper-actions",bar=>
          [...bar.querySelectorAll(".button")].map(b=>Math.round(b.getBoundingClientRect().y)));
        if(viewer.role==="parent") {
          assert.equal(afterSave.length,4);
          assert.equal(afterSave[0],afterSave[1]);
          assert.equal(afterSave[2],afterSave[3]);
        } else {
          assert.equal(afterSave.length,3);
          assert.equal(new Set(afterSave).size,1);
        }
      }
      await page.click('[aria-label="关闭小练习"]');
      await page.waitForSelector(".practice-dialog",{hidden:true});
    }
    console.log("Practice detail OK",width);
  }
} finally {
  await browser.close();
  server.close();
}
