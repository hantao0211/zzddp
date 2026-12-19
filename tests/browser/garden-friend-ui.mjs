// Run against an HTTPS static preview. All account and homework data are synthetic.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const puppeteer = createRequire(import.meta.url)(process.env.SMOKE_PUPPETEER_PACKAGE || "puppeteer-core");
const browser = await puppeteer.launch({ executablePath: process.env.SMOKE_CHROME, headless: "shell" });
try {
  const origin = new URL(process.env.SMOKE_BASE_URL || "https://127.0.0.1:3443").origin;
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  const winter = "2026-12-19";
  let viewer = { id: "demo", role: "child", name: "模拟成员" };
  const images = [];
  let releaseStatus;
  const statusGate = new Promise(resolve => { releaseStatus = resolve; });
  await page.evaluateOnNewDocument(() => {
    const key = "xiaobu:journal-decoration:demo:friend:winter";
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem(key, "cookie");
      sessionStorage.setItem("seeded", "1");
    }
  });
  await page.setRequestInterception(true);
  page.on("request", async request => {
    const url = new URL(request.url());
    if (url.protocol === "data:") return request.continue();
    if (url.origin !== origin) return request.abort();
    const path = url.pathname;
    if (path.startsWith("/garden/")) images.push(path);
    if (!path.startsWith("/assistant-api/")) return request.method() === "GET" ? request.continue() : request.abort();
    const send = data => request.respond({ contentType: "application/json", body: JSON.stringify(data) });
    if (path.endsWith("/status")) {
      await statusGate;
      return send({ authenticated: true, available: true, accounts: !!viewer, viewer });
    }
    if (path.endsWith("/learning/state")) {
      const date = url.searchParams.get("date");
      return send({ date, dates: [date], pending: false, status: "idle", quota: { calls: 0, limit: 100 }, uploads: [], report: null });
    }
    if (path.endsWith("/practice/exams")) return send({ items: [], total: 0, stage: { grade: 4, semester: 1 } });
    return send({ items: [] });
  });
  const home = origin + "/?studyDate=" + winter;
  const shown = art => page.waitForFunction(value =>
    document.querySelector('button[data-art="' + value + '"] img')?.naturalWidth > 0, {}, art);
  await page.goto(home, { waitUntil: "domcontentloaded", timeout: 80000 });
  await page.waitForSelector(".journal-pot");
  const first = await page.evaluate(() => document.querySelector("button[data-art]")?.dataset.art ?? null);
  releaseStatus();
  await shown("snowcookie");
  assert.equal(first, null, "do not display a different viewer's decoration before status resolves");
  assert.deepEqual(images, ["/garden/snowcookie.webp"]);
  images.length = 0;
  await page.reload({ waitUntil: "domcontentloaded" });
  await shown("snowcookie");
  assert.ok(!images.includes("/garden/winter.webp"), "no default image request on refresh");
  await page.goto(origin + "/?studyDate=2026-03-12", { waitUntil: "domcontentloaded" });
  await shown("spring");
  viewer.id = "another";
  await page.goto(home, { waitUntil: "domcontentloaded" });
  await shown("winter");
  viewer.id = "demo";
  await page.evaluate(() => window.dispatchEvent(new Event("xiaobu:session-changed")));
  await shown("snowcookie");
  await page.click("button[data-art]");
  await page.click('button[aria-pressed="false"] img[src="/garden/winter.webp"]');
  await shown("winter");
  await page.reload({ waitUntil: "domcontentloaded" });
  await shown("winter");
  await page.evaluate(() => {
    const custom = document.createElement("canvas").toDataURL("image/png");
    localStorage.setItem("xiaobu:journal-decoration:demo:friend:winter", custom);
    localStorage.setItem("xiaobu:journal-decoration:legacy:friend:winter", "cookie");
  });
  images.length = 0;
  await page.reload({ waitUntil: "domcontentloaded" });
  await shown("custom");
  assert.deepEqual(images, []);
  viewer = null;
  await page.reload({ waitUntil: "domcontentloaded" });
  await shown("snowcookie");
  console.log("Garden friend OK: delayed account, reload, season, viewer, saved default, custom, legacy");
} finally {
  await browser.close();
}
