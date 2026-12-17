// Run against a static build with SMOKE_PUPPETEER_PACKAGE and SMOKE_CHROME.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {resolve} from "node:path";
import {createPreviewServer} from "../../scripts/serve-preview.cjs";

const puppeteer = createRequire(import.meta.url)(process.env.SMOKE_PUPPETEER_PACKAGE || "puppeteer-core");
const browser = await puppeteer.launch({executablePath:process.env.SMOKE_CHROME,headless:"shell"});
const server = createPreviewServer(resolve("out"));
const sheet = {id:"be855a33-24dc-4161-b4d1-003cee750f57",subject:"英语",title:"四年级英语练习",date:"2026-12-15",state:"ready"};
const room = {
  id:"room",name:"模拟托班",ends:"2027-01-15",subjects:["英语"],available:1,total:2,
  answers:true,upload:true,sheets:[sheet],trial:{...sheet,id:"52e8d15a-4535-49da-a750-955fe508df6b"}
};
try {
  await new Promise(done=>server.listen(0,"127.0.0.1",done));
  const origin = "http://127.0.0.1:" + server.address().port;
  const page = await browser.newPage();
  const cdp = await page.createCDPSession();
  page.setDefaultTimeout(7000);
  await page.setRequestInterception(true);
  page.on("request",request=>{
    const url = new URL(request.url());
    if (url.origin !== origin) return request.abort();
    if (!url.pathname.startsWith("/assistant-api/")) return request.continue();
    if (!url.pathname.endsWith("/room/state")) return request.abort();
    return request.respond({contentType:"application/json",body:JSON.stringify(room)});
  });
  for (const width of [320,390,430,1024]) {
    await page.setViewport({width,height:844,isMobile:true,hasTouch:true});
    await page.goto(origin+"/practice-room/");
    await page.waitForSelector('[aria-label="已有题单"]');
    const toggle = await page.waitForSelector("button::-p-text(测试练习)");
    const check = async()=>{
      const layout = await page.evaluate(()=>{
        const root = document.documentElement;
        const box = document.querySelector("main").getBoundingClientRect();
        return [root.clientWidth,root.scrollWidth,visualViewport.pageLeft,box.left-(root.clientWidth-box.right)];
      });
      assert.deepEqual(layout,[width,width,0,0]);
    };
    await check();
    await toggle.click();
    const picker = await page.waitForSelector('[aria-label="测试练习"] input[type=file]');
    assert.deepEqual(await picker.evaluate(el=>[el.offsetWidth,el.offsetHeight]),[1,1]);
    await check();
    await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:2});
    await page.waitForFunction(()=>visualViewport.scale>1.5);
    await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:1});
    await page.waitForFunction(()=>visualViewport.scale===1);
    await check();
    await toggle.click();
    await page.waitForSelector('[aria-label="测试练习"]',{hidden:true});
    await check();
    console.log("Practice room width OK",width);
  }
} finally {
  await browser.close();
  server.close();
}
