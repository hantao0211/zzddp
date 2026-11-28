// Run against an isolated static export with simulated administrator data.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const { chromium, webkit } = await import(pathToFileURL(process.env.SMOKE_PLAYWRIGHT_PACKAGE).href);
const base = new URL(process.env.SMOKE_BASE_URL);
assert.equal(base.hostname, "127.0.0.1");
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const viewer = { id: "test-admin", name: "模拟家长", role: "admin" };
    let policy = { dailyModel: "deepseek-flash", reviewModel: "gpt-6.1-terra", monthlyUsd: 3, dailyQuestions: 0 };
    const writes = [];
    await page.route("**/assistant-api/**", async route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/model-policy")) {
        policy = route.request().postDataJSON();
        writes.push(policy);
        return route.fulfill({ json: { policy } });
      }
      const overview = { viewer, days: [], memories: [], limits: {chat:100,asr:30,tts:40}, usage: {chat:0,asr:0,tts:0}, features: {}, modelRouting: { policy, usedUsd: 0, today: 0, configured: true, recent: [] } };
      return route.fulfill({ json: path.endsWith("/status") ? {authenticated:true,viewer} : path.endsWith("/overview") ? overview : {items:[]} });
    });
    await page.goto(new URL("/admin/", base).href);
    await page.getByRole("button", { name:"家庭设置", exact:true }).click();
    const limit = page.getByLabel("每日自动复核上限（题）");
    const budget = page.getByLabel("每月 OpenAI 预算（美元）");
    const save = page.getByRole("button", {name:"保存模型设置"});
    assert.equal(await limit.inputValue(), "0");
    await limit.focus();
    await limit.press("End");
    await limit.press("Backspace");
    await save.click();
    assert.equal(await limit.inputValue(), "");
    assert.equal(writes.length, 0);
    assert.ok(await limit.evaluate(el=>el.validity.valueMissing));
    await limit.pressSequentially("12");
    await budget.focus();
    await budget.press("End");
    await budget.press("Backspace");
    assert.equal(await budget.inputValue(), "");
    await budget.pressSequentially("0.75");
    await save.click();
    await page.getByText("模型设置已保存").waitFor();
    assert.equal(writes.length, 1);
    assert.equal(policy.dailyQuestions, 12);
    assert.equal(policy.monthlyUsd, 0.75);
    await limit.fill("0");
    await Promise.all([page.waitForResponse(r=>r.url().endsWith("/model-policy")), save.click()]);
    assert.equal(policy.dailyQuestions, 0);
    console.log(engine.name(), "zero cleared, empty rejected, integer, decimal and explicit zero saved");
  } finally { await browser.close(); }
}
