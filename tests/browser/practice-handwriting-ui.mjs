// Use an isolated static export; all account and practice responses are synthetic.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
const { chromium, webkit } = await import(pathToFileURL(process.env.SMOKE_PLAYWRIGHT_PACKAGE).href);
const base = new URL(process.env.SMOKE_BASE_URL);
assert.equal(base.hostname, "127.0.0.1");

const date = "2026-11-20";
const pdfSample = "%PDF-1.4\n%%EOF";

const questions = [
  "在横线上填合适的数或字母：\n（1）56×__=43×__\n（2）(35+48)+__=35+(__+52)\n（3）(m+n)×12=m×__+__×__\n（4）15×(4×b)=(15×__)×b",
  "图书角有350本书。请写出计算过程。",
  "列式计算：\n（1） 9×24\n（2） 17×38",
  "在括号里填数：45+（ ）=90。",
  "根据音标写单词，再填入句子。\n（1） /riːd/ 对应的单词是：____\n（2） Please ____ a book.\n作答区：\n（1）____ （2）____",
  "选出合适的词。 A. read B. write C. draw\n你的答案：____",
  "完成下面两题。\n（1） 8+____=10。\n（2） 说明理由。\n作答区：\n（1） ____\n（2） ____"
].map((question, i) => ({ question, id:"q"+i, estimatedMinutes:4 }));
const paper = { title:"手写验收", subject:"数学", questions };
const item = {id:"11111111-1111-4111-8111-111111111112", subject:paper.subject, date, status:"ready", profileLabel:"4年级",
  sources:[], photos:[], rewarded:0, rewardEligible:true, paper};
const viewer = {id:"qa-child", name:"模拟账号", role:"child"};
const mm = 96 / 25.4;
for (const engine of [chromium, webkit]) {
 const browser = await engine.launch();
 try {
  const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,ignoreHTTPSErrors:true});
  await page.route("**/assistant-api/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/document")) return route.fulfill({contentType:"application/pdf", body:pdfSample});

    const data = path.endsWith("/status") ? {authenticated:true,available:true,accounts:true,viewer}
      :path.endsWith("/practice/state") ? {today:date,viewer,profile:{grade:4,semester:1},nextPoints:2,rewardRules:{firstPoints:2,laterPoints:1,dailyPoints:5,boost:{enabled:false}},offer:{points:2,boosted:false},subjects:[{subject:"数学",curricular:1,unknown:0,rewardEligible:true}],items:[item]}
      :path.endsWith("/learning/state") ? {date,dates:[date],pending:false,status:"idle",quota:{calls:0,limit:100},uploads:[],report:null}
      :{items:[],total:0};
    return route.fulfill({json:data});
  });
  await page.goto(new URL("/?studyDate="+date,base).href);
  await page.getByRole("button",{name:/15分钟小练习/}).first().click();
  await page.locator(".practice-launch").waitFor();
  if(await page.getByRole("button",{name:"选科出题"}).count())await page.getByRole("button",{name:"选科出题"}).click();
  await page.getByRole("button",{name:"今日题单"}).click();
  await page.getByRole("button",{name:"打印预览"}).click();
  await page.evaluate(() => {
    window.print = () => { window.__printCount = (window.__printCount || 0) + 1; };
  });
  const printDialog = page.getByRole("dialog", {name:"题单预览"});
  await printDialog.getByRole("button", {name:"打印",exact:true}).click();
  assert.equal(await page.evaluate(() => window.__printCount),1);
  await printDialog.getByText(/如果系统打印面板没有弹出/).waitFor();
  const preview=page.getByRole("region",{name:"练习题单"});
  async function check(sheet) {
    const blanks=sheet.locator(".xb-writing-blank");
    assert.equal(await blanks.count(),14);
    const fill=sheet.locator("article").nth(4);assert.ok(!(await fill.innerText()).includes("作答区"));assert.equal(await fill.locator(".xb-writing-blank").count(),2);assert.ok(await fill.locator(".xb-writing-group").evaluateAll(els=>els.every(el=>parseFloat(getComputedStyle(el).paddingBottom)===0)));
    const choice=sheet.locator("article").nth(5);assert.match(await choice.innerText(),/你的答案/);assert.equal(await choice.locator(".xb-writing-blank").count(),1);
    const mixed=sheet.locator("article").nth(6);assert.equal(await mixed.locator(".xb-writing-blank").count(),2);
    assert.ok(await blanks.evaluateAll(els=>els.every(el=>el.getBoundingClientRect().width>=90 && getComputedStyle(el).borderBottomStyle==="solid")));
    const spaces=await sheet.locator("article").nth(2).locator(".xb-writing-group").evaluateAll(els=>els.map(el=>parseFloat(getComputedStyle(el).paddingBottom)));
    assert.equal(spaces.length,3);
    assert.ok(spaces.every((px,i)=>Math.abs(px-(i?28:0)*mm)<1));
    const wordProblem=sheet.locator("article").nth(1).locator(".xb-writing-group");
    assert.ok(Math.abs(await wordProblem.evaluate(el=>parseFloat(getComputedStyle(el).paddingBottom))-42*mm)<1);
  }
  for(const width of [320,390,1024]){
    await page.setViewportSize({width,height:844});
    await check(preview);
    if(process.env.SMOKE_OUTPUT_DIR&&width===390)await preview.locator("article").nth(4).screenshot({path:process.env.SMOKE_OUTPUT_DIR+"/"+engine.name()+"-inline-fill.png"});
    assert.ok(await preview.evaluate(el=>el.scrollWidth<=el.clientWidth));
  }
  await page.emulateMedia({media:"print"});
  const print=page.locator(".practice-print-output");
  await check(print);
  if(engine===chromium){
    const pdf=await page.pdf({preferCSSPageSize:true});
    const text = execFileSync("pdftotext", ["-f","1","-l","1","-","-"], {input:pdf,encoding:"utf8"}).replace(/\s/g,"");
    assert.ok(text.includes("56×"), "first printed page contains the first exercise");
    assert.match(pdf.toString("latin1"),/\/MediaBox\s*\[0 0 59[456][.\d]* 84[12][.\d]*\]/);
    assert.ok((pdf.toString("latin1").match(/\/Type \/Page\b/g)||[]).length<=2);
  }
  await page.emulateMedia({media:"screen"});
  await page.getByRole("button",{name:"返回练习"}).click();
  assert.ok(await page.getByRole("button",{name:"下载题单 PDF"}).isEnabled());
  await page.addInitScript(() => {
    Object.defineProperties(navigator, {
      standalone:{value:true},
      platform:{value:"MacIntel"},
      maxTouchPoints:{value:5},
      canShare:{value:() => window.__allowPdfShare !== false},
      share:{value:async ({files}) => {
        window.__sharedPdf = {name:files[0].name,type:files[0].type,head:await files[0].slice(0,5).text()};
        if (window.__shareError) throw new DOMException("Share blocked","NotAllowedError");
      }},
    });
    window.print = () => { window.__printCount = (window.__printCount || 0) + 1; };
  });
  await page.reload();
  await page.getByRole("button",{name:/15分钟小练习/}).first().click();
  await page.locator(".practice-launch").waitFor();
  if(await page.getByRole("button",{name:"选科出题"}).count())await page.getByRole("button",{name:"选科出题"}).click();
  await page.getByRole("button",{name:"今日题单"}).click();
  await page.getByRole("button",{name:"打印预览"}).click();
  const pdfRoute = "**/items/*/document?format=pdf";
  await page.route(pdfRoute, route => route.fulfill({status:503,json:{error:"模拟导出失败，请稍后再试。"}}),{times:1});
  await printDialog.getByRole("button",{name:"打印",exact:true}).click();
  await printDialog.getByRole("alert").filter({hasText:"模拟导出失败"}).waitFor();

  let releasePdf;
  const waiting = new Promise(resolve => { releasePdf = resolve; });
  await page.route(pdfRoute, async route => {
    await waiting;
    await route.fallback();
  },{times:1});
  await printDialog.getByRole("button",{name:"打印",exact:true}).click();
  await printDialog.getByRole("button",{name:"正在生成 PDF…",exact:true}).waitFor();
  releasePdf();
  await printDialog.getByText(/PDF 已准备好/).waitFor();
  assert.equal(await page.evaluate(() => window.__printCount || 0),0);
  await printDialog.getByRole("button",{name:"打开打印选项",exact:true}).click();
  await page.waitForFunction(() => window.__sharedPdf);
  assert.deepEqual(await page.evaluate(() => window.__sharedPdf),{name:"练习题单.pdf",type:"application/pdf",head:"%PDF-"});
  await page.evaluate(() => { window.__shareError = true; });
  await printDialog.getByRole("button",{name:"打开打印选项",exact:true}).click();
  await printDialog.getByRole("alert").filter({hasText:"系统菜单未打开"}).waitFor();
  assert.equal(await printDialog.getByRole("link",{name:"保存 PDF",exact:true}).getAttribute("download"),"练习题单.pdf");
  await printDialog.getByRole("button",{name:"返回练习"}).click();
  await page.evaluate(() => { window.__allowPdfShare = false; });
  await page.getByRole("button",{name:"打印预览"}).click();
  await printDialog.getByRole("button",{name:"打印",exact:true}).click();
  await printDialog.getByText(/在「文件」中打开/).waitFor();
  assert.equal(await printDialog.getByRole("button",{name:"打开打印选项",exact:true}).count(),0);
  await printDialog.getByRole("link",{name:"保存 PDF",exact:true}).waitFor();
  console.log(engine.name(),"inline blanks without duplicate answer areas, mixed response types, worksheet, print feedback and standalone PDF sharing passed");
 }finally{await browser.close();}
}
