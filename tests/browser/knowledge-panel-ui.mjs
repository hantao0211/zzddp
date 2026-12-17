// Use only the static preview and synthetic family records.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
const { chromium, webkit } = await import(pathToFileURL(process.env.SMOKE_PLAYWRIGHT_PACKAGE).href);
const base = new URL(process.env.SMOKE_BASE_URL);
assert.ok(["localhost", "127.0.0.1"].includes(base.hostname));
const engine = process.env.SMOKE_BROWSER === "webkit" ? webkit : chromium;
const browser = await engine.launch({args: engine === chromium ? ["--no-sandbox"] : []});
try {
  const page = await browser.newPage({ viewport:{width:375,height:812}, colorScheme:engine === webkit ? "dark" : "light" });
  const writes = [], errors = [];
  const viewer = { id:"test-parent", role:"parent", name:"模拟家长" };
  const memory = {id:"test-rule", kind:"homework_grading", subject:"语文", trigger:"模拟约定", summary:"按模拟要求检查。", sourceQuote:"模拟原话", sourceDate:"2026-11-10",gradingUses:[{runId:"simulated-run",date:"2026-11-12",title:"模拟家默"}]};
  const knowledge = {rules:[memory], photoChecks:[{id:"test-photo",subject:"数学",family:"模拟册",date:"2026-11-10",page:1,description:"模拟复查方法",excerpt:"模拟题"}],
    corrections:[{id:"test-note",corrected:{subject:"英语",title:"模拟作业",requirement:"看第二页"},original:{title:"模拟页",requirement:"看第一页"},explanation:"合看两页",sourceDate:"2026-11-10"}], history:[]};
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/assistant-api/**",async route=>{
    const req=route.request(), path=new URL(req.url()).pathname;
    if(req.method() !== "GET") writes.push(path);
    if(path.endsWith("/grading/revise-rule")) memory.summary=req.postDataJSON().quote;
    if(path.endsWith("/status")) return route.fulfill({json:{authenticated:true,viewer}});
    if(path.endsWith("/memories/test-rule/revoke")) {
      knowledge.rules=[]; knowledge.history=[{...memory,status:"revoked",reason:"已停用"}];
    }
    return route.fulfill({json:path.endsWith("/overview") ? {viewer,knowledge,days:[],limits:{chat:1,tts:1,asr:1}} : {}});
  });
  await page.goto(new URL("/admin/",base).href);
  await page.getByRole("button",{name:"知识记忆"}).click();
  const category = name=>page.getByRole("button",{name:new RegExp(name)});
  await category("家庭记忆.*2").waitFor();
  await page.getByText("模拟复查方法").waitFor();
  await category("系统检查方法.*27").click();
  const methods=page.locator("section.card").filter({has:page.getByRole("heading",{name:"系统检查方法"})});
  const topics=methods.locator("details").filter({hasNot:page.getByText("历史反馈落实情况",{exact:true})});
  assert.equal(await topics.count(),10);
  assert.equal(await topics.locator("li").count(),27);
  await methods.getByText("历史反馈落实情况",{exact:true}).click();
  await methods.getByText(/其他照片归属、阅读反馈/).waitFor();
  await methods.locator("summary").filter({hasText:"试卷读图"}).click();
  await methods.getByText(/下次也这样看/).waitFor();
  assert.equal(await methods.getByRole("button").count(),0);
  await category("近期作业说明.*1").click();
  await page.getByText("看第二页",{exact:true}).waitFor();
  await category("历史记忆.*0").click();
  await page.getByText("暂无历史记忆。").waitFor();
  await category("家庭记忆.*2").click();
  await page.getByText("查看依据",{exact:true}).first().click();
  await page.getByText("模拟原话").waitFor();
  await page.getByText("后续批改已带入 · 1 项作业").click();
  assert.match(await page.getByRole("link",{name:"2026-11-12 · 模拟家默"}).getAttribute("href"),/gradingRun=simulated-run/);
  await page.getByRole("button",{name:"修改约定"}).click();
  await page.getByLabel("今后的批改约定").fill("以后家默检查可见的规范字形。");
  await page.getByRole("button",{name:"保存修改"}).click();
  await page.getByText("以后家默检查可见的规范字形。",{exact:true}).waitFor();
  assert.deepEqual(writes.splice(0),["/assistant-api/learning/grading/revise-rule"]);
  page.once("dialog",dialog=>dialog.dismiss());
  await page.getByRole("button",{name:"停用这条知识"}).click();
  assert.deepEqual(writes,[]);
  page.once("dialog",dialog=>dialog.accept());
  await page.getByRole("button",{name:"停用这条知识"}).click();
  await category("家庭记忆.*1").waitFor();
  await category("历史记忆.*1").click();
  await page.getByText("模拟约定").waitFor();
  assert.deepEqual(writes,["/assistant-api/memories/test-rule/revoke"]);
  assert.deepEqual(errors,[]);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
  console.log("Verified method scope, counts, details, revocation, history and mobile width.");
} finally { await browser.close(); }
