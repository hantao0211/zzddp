// Run after building the static preview. All requests use synthetic room data.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {createPreviewServer} from "../../scripts/serve-preview.cjs";

const puppeteer = createRequire(import.meta.url)(process.env.SMOKE_PUPPETEER_PACKAGE || "puppeteer-core");
const browser = await puppeteer.launch({executablePath:process.env.SMOKE_CHROME,headless:"shell"});
const server = createPreviewServer(resolve("out"));
try {
  await new Promise(done=>server.listen(0,"127.0.0.1",done));
  const origin = "http://127.0.0.1:" + server.address().port;
  const page = await browser.newPage();
  page.setDefaultTimeout(7000);
  const room = {id:"room",name:"模拟托班",ends:"2027-01-15",subjects:["英语"],available:1,total:2,answers:true,upload:true,sheets:[]};
  let logged = true, fail = false;
  const hits = new Set();
  await page.setRequestInterception(true);
  page.on("request",request=>{
    const url = new URL(request.url());
    const name = url.pathname.split("/").pop();
    if (url.origin==="https://assets.example.test" && /^room-[12]\.webp$/.test(name)) {
      hits.add(name);
      return fail ? request.respond({status:403}) : request.respond({contentType:"image/webp",body:readFileSync("public/tutorials/"+name)});
    }
    if (url.origin !== origin) return request.abort();
    if (!url.pathname.startsWith("/assistant-api/")) return request.continue();
    if (url.pathname.startsWith("/assistant-api/tutorials/"))
      return request.respond({status:302,headers:{Location:"https://assets.example.test/"+name}});
    if (!url.pathname.endsWith("/room/state")) return request.abort();
    return request.respond({status:logged?200:401,contentType:"application/json",body:JSON.stringify(logged?room:{})});
  });
  const help = 'button[aria-label="托班小练习使用教程"]';
  for (const width of [320,390,430,1024,375]) {
    logged = width !== 375;
    fail = !logged;
    await page.setCacheEnabled(false);
    await page.emulateMediaFeatures([{name:"prefers-color-scheme",value:width===430?"dark":"light"}]);
    await page.setViewport({width,height:844,isMobile:width<600,hasTouch:true});
    await page.goto(origin+"/practice-room/");
    await page.waitForSelector(logged?'[aria-label="已有题单"]':"form h1", {visible:true});
    await page.waitForSelector(help,{visible:true});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.click(help);
    const root = fail?"/tutorials/":"/assistant-api/tutorials/";
    for (const n of [1,2,1]) {
      const name = root+"room-"+n;
      await page.waitForFunction(src=>{
        const img = document.querySelector(".study-tutorial[open] img");
        return img?.getAttribute("src")===src && img.naturalWidth>0;
      },{},name+".webp");
      const save = await page.$eval(".study-tutorial figcaption a",a=>a.getAttribute("href"));
      assert.equal(save,name+".png");
      assert.ok(await page.$eval(".study-tutorial",d=>d.scrollWidth<=d.clientWidth && d.getBoundingClientRect().right<=innerWidth));
      await page.keyboard.press(n===1?"ArrowRight":"ArrowLeft");
    }
    await page.click('[aria-label="关闭教程"]');
    await page.waitForSelector(".study-tutorial",{hidden:true});
    console.log("Room tutorial OK",width,logged?"signed":"fallback");
  }
  assert.equal(hits.size,2);
} finally {
  await browser.close();
  server.close();
}
