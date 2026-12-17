// Run after building the static preview with SMOKE_PUPPETEER_PACKAGE and SMOKE_CHROME.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {resolve} from "node:path";
import {createPreviewServer} from "../../scripts/serve-preview.cjs";

const puppeteer = createRequire(import.meta.url)(process.env.SMOKE_PUPPETEER_PACKAGE || "puppeteer-core");
const server = createPreviewServer(resolve("out"));
const browser = await puppeteer.launch({executablePath:process.env.SMOKE_CHROME,headless:"shell"});
try {
  await new Promise(done => server.listen(0,"127.0.0.1",done));
  const origin = "http://127.0.0.1:" + server.address().port;
  const page = await browser.newPage();
  const viewer = {id:"demo",name:"模拟家长",role:"admin"};
  page.setDefaultTimeout(6000);
  await page.setRequestInterception(true);
  page.on("request",request => {
    const url = new URL(request.url());
    if (url.origin !== origin) return request.abort();
    if (!url.pathname.startsWith("/assistant-api/")) return request.continue();
    const result = url.pathname.endsWith("/status") ? {authenticated:true,accounts:true,viewer}
      : url.pathname.endsWith("/admin/overview") ? {viewer,days:[],features:{},limits:{},usage:{}}
      : {items:[],counts:{}};
    return request.respond({contentType:"application/json",body:JSON.stringify(result)});
  });
  for (const width of [320,390,430,1024]) {
    await page.setViewport({width,height:844,isMobile:width<640,hasTouch:width<640});
    await page.goto(origin + "/admin/?summerTrial=1");
    const start = await page.waitForSelector("button::-p-text(制定计划)");
    const add = await page.waitForSelector("button::-p-text(添加计划)");
    const metrics = button => button.evaluate(el => {
      const {left,width,height,right,top} = el.getBoundingClientRect();
      const heading = el.parentElement.querySelector("h3").getBoundingClientRect();
      const aligned = left > heading.right && top <= heading.top && top+height >= heading.bottom
        && Math.abs(right-el.parentElement.getBoundingClientRect().right)<1;
      const {backgroundColor,color,fontSize,borderRadius} = getComputedStyle(el);
      return {aligned,left,width,height,backgroundColor,color,fontSize,borderRadius};
    });
    const action = await metrics(start);
    assert.deepEqual(await metrics(add),action);
    assert.ok(action.height >= 44);
    assert.ok(action.aligned && action.width <= 160);
    await start.click();
    await page.waitForSelector('input[type=file][capture]');
    const layout = await page.evaluate(() => {
      const root = document.documentElement;
      const pickers = [...document.querySelectorAll("input[type=file].visually-hidden")];
      return {client:root.clientWidth,scroll:root.scrollWidth,
        widths:pickers.map(p => p.getBoundingClientRect().width)};
    });
    // Mobile innerWidth can grow with the overflowing document.
    assert.equal(layout.client,width);
    assert.equal(layout.scroll,width);
    assert.ok(layout.widths.length >= 2 && layout.widths.every(w => w <= 1));
    const click = async text => (await page.waitForSelector("button::-p-text("+text+")",{visible:true})).click();
    const visible = () => page.evaluate(() => document.body.innerText);
    assert.match(await visible(),/1\s*作业清单/);
    assert.doesNotMatch(await visible(),/学校清单|学校作业清单/);
    await click("返回手账");
    await page.waitForSelector("button::-p-text(制定计划)",{visible:true});
    assert.doesNotMatch(await visible(),/学校布置了什么/);
    await click("制定计划");
    await (await page.waitForSelector("label::-p-text(手动添加)",{visible:true})).click();
    const title = 'input[placeholder="例如：口算练习册"]';
    await page.type(title,"数学口算");
    await click("返回手账");
    await click("继续计划");
    assert.equal(await page.$eval(title, input => input.value),"数学口算");

    await page.goto(origin+"/admin/?summerTrial=1");
    await click("载入示例");
    await click("添加计划");
    await click("旅行计划");
    await page.type('input[placeholder*="去雪乡"]',"看雪");
    const fields='[aria-label="我的假期计划"] input[type=date]';
    await page.$$eval(fields,inputs=>inputs.forEach((input,i)=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,"2026-07-0"+(2+i));
      input.dispatchEvent(new Event("input",{bubbles:true}));
    }));
    await page.type('textarea[placeholder^="想去哪里"]',"| 日期 | 行程安排 | 住宿 |\n|---|---|---|\n| 7/2 | 车站 → 山脚 | 山庄 |\n| 7/3 | 看日出 | — |");
    await page.waitForFunction(()=>document.body.innerText.includes("已整理出 2 天行程"));
    await click("保存行程");
    await page.waitForFunction(()=>document.body.innerText.includes("旅行计划已更新"));
    assert.doesNotMatch(await visible(),/假期旅行手记|隐藏学习任务/);
    const next=()=>page.click('button[aria-label="后一天"]');
    for(let i=0;i<2;i++){
      await next();
      await page.waitForSelector('[aria-label="假期旅行手记"]',{visible:true});
      assert.match(await visible(),/添加日志/);
      assert.match(await visible(),/当天行程/);
      assert.match(await visible(),i===0?/车站 → 山脚/:/看日出/);
      assert.doesNotMatch(await visible(),i===0?/看日出|\|---/:/山庄|入住 · —/);
      if(i===0)assert.match(await visible(),/入住 · 山庄/);
      await click("总行程");
      await page.waitForFunction(()=>document.body.innerText.includes("山庄")&&document.body.innerText.includes("看日出"));
      assert.match(await visible(),/入住 · 山庄/);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
      assert.doesNotMatch(await visible(),/日目标|完整计划|作业日奖/);
      const toggle=await page.waitForSelector("label::-p-text(隐藏学习任务)",{visible:true});
      assert.ok(await toggle.evaluate(el=>el.querySelector("input").checked));
      await toggle.click();
      await page.waitForFunction(()=>document.body.innerText.includes("日目标"));
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    }
    await next();
    await page.waitForFunction(()=>!document.body.innerText.includes("隐藏学习任务"));
    assert.doesNotMatch(await visible(),/假期旅行手记/);
    assert.match(await visible(),/日目标/);
  }
} finally {
  await browser.close();
  server.close();
}
