// Use an isolated static export; all account and practice responses are synthetic.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
const { chromium, webkit } = await import(pathToFileURL(process.env.SMOKE_PLAYWRIGHT_PACKAGE).href);
const base = new URL(process.env.SMOKE_BASE_URL);
assert.equal(base.hostname, "127.0.0.1");

const date = "2026-11-20";
const questions = [
  "在横线上填合适的数或字母：\n（1）56×__=43×__\n（2）(35+48)+__=35+(__+52)\n（3）(m+n)×12=m×__+__×__\n（4）15×(4×b)=(15×__)×b",
  "图书角有350本书。请写出计算过程。",
  "列式计算：\n（1） 9×24\n（2） 17×38",
  "在括号里填数：45+（ ）=90。"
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
    if(path.endsWith("/document")) return route.fulfill({contentType:"text/html",body:"<!doctype html><html><meta charset=utf-8><body>" + questions.map((q,i)=>"<article><h2>"+(i+1)+". "+q.question+"</h2><div class=space></div></article>").join("") + "</body></html>"});
    const data = path.endsWith("/status") ? {authenticated:true,available:true,accounts:true,viewer}
      :path.endsWith("/practice/state") ? {today:date,viewer,profile:{grade:4,semester:1},subjects:[{subject:"数学",curricular:1,unknown:0,rewardEligible:true}],items:[item]}
      :path.endsWith("/learning/state") ? {date,dates:[date],pending:false,status:"idle",quota:{calls:0,limit:100},uploads:[],report:null}
      :{items:[],total:0};
    return route.fulfill({json:data});
  });
  await page.goto(new URL("/?studyDate="+date,base).href);
  await page.getByRole("button",{name:/15分钟小练习/}).first().click();
  await page.getByRole("button",{name:"打开今日练习"}).click();
  await page.getByRole("button",{name:"打印／另存PDF"}).click();
  const preview=page.getByRole("region",{name:"练习题单"});
  async function check(sheet) {
    const blanks=sheet.locator(".xb-writing-blank");
    assert.equal(await blanks.count(),9);
    assert.ok(await blanks.evaluateAll(els=>els.every(el=>el.getBoundingClientRect().width>=90 && getComputedStyle(el).borderBottomStyle==="solid")));
    const spaces=await sheet.locator("article").nth(2).locator(".xb-writing-group").evaluateAll(els=>els.map(el=>parseFloat(getComputedStyle(el).paddingBottom)));
    assert.equal(spaces.length,3);
    assert.ok(spaces.every((px,i)=>Math.abs(px-(i?44:0)*mm)<1));
    const wordProblem=sheet.locator("article").nth(1).locator(".xb-writing-group");
    assert.ok(Math.abs(await wordProblem.evaluate(el=>parseFloat(getComputedStyle(el).paddingBottom))-70*mm)<1);
  }
  for(const width of [320,390,1024]){
    await page.setViewportSize({width,height:844});
    await check(preview);
    assert.ok(await preview.evaluate(el=>el.scrollWidth<=el.clientWidth));
  }
  await page.emulateMedia({media:"print"});
  const print=page.locator(".practice-print-output");
  await check(print);
  if(engine===chromium){
    const pdf=await page.pdf({preferCSSPageSize:true});
    assert.match(pdf.toString("latin1"),/\/MediaBox\s*\[0 0 59[456][.\d]* 84[12][.\d]*\]/);
    assert.ok((pdf.toString("latin1").match(/\/Type \/Page\b/g)||[]).length>=2);
  }
  await page.emulateMedia({media:"screen"});
  await page.getByRole("button",{name:"返回练习"}).click();
  const [download]=await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name:"下载题单"}).click()]);
  const downloaded=await browser.newPage();
  await downloaded.setContent(await readFile(await download.path(),"utf8"));
  await check(downloaded.locator("body"));
  console.log(engine.name(),"worksheet, inline blanks, subquestions and standalone download passed");
 }finally{await browser.close();}
}
