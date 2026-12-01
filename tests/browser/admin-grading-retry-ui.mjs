// Synthetic responses only. Run against a local static preview.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
const { chromium, webkit } = await import(pathToFileURL(process.env.SMOKE_PLAYWRIGHT_PACKAGE).href);
const base = new URL(process.env.SMOKE_BASE_URL);
assert.ok(["localhost", "127.0.0.1"].includes(base.hostname));
const engine = process.env.SMOKE_BROWSER === "webkit" ? webkit : chromium;
const browser = await engine.launch({ headless: true, args: engine === chromium ? ["--no-sandbox"] : [] });
try {
  const page = await browser.newPage({ viewport: {width: 390, height: 844} });
  const viewer = { id: "parent-test", role: "parent", name: "模拟家长" };
  const dates = ["2026-11-25", "2026-11-24", "2026-11-23"];
  const writes = [], reads = [], errors = [];
  let queued = false, readError = true;
  const failed = (id, retryAllowed) => ({ id, title: id, subject: "语文", primaryPageId: id, status: "failed", attempts: retryAllowed ? 2 : 6, retryAllowed });
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/assistant-api/**", async route => {
    const request = route.request(), url = new URL(request.url());
    const send = (data, status = 200) => route.fulfill({ json: data, status });
    if (request.method() === "POST") {
      writes.push([url.pathname, request.postDataJSON()]);
      queued = true;
      return send({queued: 1});
    }
    if (url.pathname.endsWith("/status")) return send({authenticated:true,viewer});
    if (url.pathname.endsWith("/admin/overview")) return send({viewer,limits:{chat:1,tts:1,asr:1},days:dates.map((date,i) =>
      ({date,status:"processed",originals:2,tasks:2,grading:{failed:i === 2 ? 0 : i === 1 && queued ? 1 : 2}}))});
    if (url.pathname.endsWith("/learning/grading")) {
      const date = url.searchParams.get("date");
      reads.push(date);
      if (date === dates[1] && readError) return send({error:"模拟读取失败"},503);
      return send({batches:date === dates[0] ? [failed("模拟甲",false),failed("模拟乙",false)] :
        [failed("模拟丙",false),{...failed("模拟丁",true),status:queued ? "queued" : "failed"}]});
    }
    return send({});
  });
  await page.goto(new URL("/admin/",base).href);
  const row = date => page.locator("article").filter({has: page.locator('time[datetime="'+date+'"]')});
  const capped = row(dates[0]), mixed = row(dates[1]);
  await capped.getByText("2 页批改中断 · 均已达重试上限").click();
  await capped.getByText("语文 · 模拟甲").waitFor();
  assert.equal(await capped.getByRole("button", {name:/重试.*批改/}).count(),0);
  await mixed.locator("summary").click();
  readError = false;
  await mixed.getByRole("button",{name:"重新读取详情"}).click();
  await mixed.getByText("2 页批改中断 · 1 页已达重试上限").waitFor();
  assert.equal(await mixed.getByRole("button",{name:"重试这页批改"}).count(),1);
  assert.deepEqual(writes,[]);
  await mixed.getByRole("button",{name:"重试这页批改"}).click();
  await mixed.getByText("1 页批改中断 · 均已达重试上限").waitFor();
  assert.deepEqual(writes,[["/assistant-api/learning/grading/retry-page",{date:dates[1],runId:"模拟丁"}]]);
  assert.ok(!reads.includes(dates[2]));
  assert.deepEqual(errors,[]);
  console.log("Passed exhausted, mixed, read failure, single-page retry and unaffected day.");
} finally { await browser.close(); }
