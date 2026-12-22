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
  const origin="http://127.0.0.1:"+server.address().port;
  const page=await browser.newPage();
  page.setDefaultTimeout(10000);
  const sheet={id:"be855a33-24dc-4161-b4d1-003cee750f57",subject:"英语",title:"模拟小练习",date:"2026-12-15",state:"review",photoVersion:1,firstBlank:"第1题第2空",firstReview:"第3题",hasUncertain:true};
  const room={id:"room",name:"模拟托班",ends:"2027-01-15",subjects:["英语"],available:1,total:2,answers:true,upload:true,sheets:[sheet]};
  const photos=[{id:"abc"},{id:"def"}];
  const answers=[{questionId:"q1",verdict:"correct",mark:{photo:"abc",x:240,y:315}}];
  const image=Buffer.from("R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=","base64");
  const calls=[],keys=[];
  await page.setRequestInterception(true);
  page.on("request",r=>{
    const u=new URL(r.url()),q=u.searchParams;
    if(u.origin!==origin)return r.abort();
    if(!u.pathname.startsWith("/assistant-api/"))return r.continue();
    const json=value=>r.respond({contentType:"application/json",body:JSON.stringify(value)});
    if(u.pathname.endsWith("/room/state"))return json(room);
    if(u.pathname.endsWith("/document")){
      keys.push(q.get("answers"));
      return json({questions:[{id:"q1",question:"I ____ here.",answer:"am",explanation:"来源错题 "+"a".repeat(64)+"考查动词。主语为 I，用 am。"}]});
    }
    if(!u.pathname.endsWith("/original"))return r.abort();
    if(!q.has("photo")){calls.push(q.get("view"));return json({photos,answers});}
    const kind=q.get("delivery")||q.get("size")||"full";
    calls.push(q.get("photo")+"-"+kind);
    if(q.get("photo")==="def"&&kind==="study")return r.abort();
    return r.respond({contentType:"image/gif",body:image,headers:{"cache-control":"private, no-store"}});
  });
  await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
  await page.goto(origin+"/practice-room/");
  const sheetButton=await page.waitForSelector("article button[aria-expanded]");
  assert.equal(await sheetButton.evaluate(b=>b.querySelector(".subject-badge")?.textContent),sheet.subject);
  if(await sheetButton.evaluate(b=>b.getAttribute("aria-expanded")!=="true"))await sheetButton.click();
  const toggle=()=>page.locator(".xb-room-original > button").click();
  const loaded=()=>page.waitForFunction(()=>{
    const images=[...document.querySelectorAll(".xb-mark-photo img")];
    return images.length===2&&images.every(i=>i.naturalWidth);
  });
  const receipt=await page.waitForSelector(".xb-upload-receipt");
  assert.match(await receipt.evaluate(el=>el.innerText),/第1题第2空 · 未答题，第3题待核对/);
  await toggle();
  await loaded();
  assert.deepEqual([...calls].sort(),["abc-study","def-screen","def-study","pages"]);
  assert.deepEqual(await page.$eval(".xb-mark-photo b",el=>[el.style.left,getComputedStyle(el).visibility]),["21%","visible"]);
  await page.waitForSelector(".xb-mark-guide .question-key");
  assert.equal(await page.$(".practice-source-links"),null);
  assert.ok(!await page.$eval(".xb-mark-guide",el=>el.textContent.includes("a".repeat(64))));
  await page.$eval(".xb-mark-photo b button",button=>button.click());
  assert.match(await page.$eval(".xb-mark-guide",e=>e.innerText),/参考答案[\s\S]*am[\s\S]*解题思路[\s\S]*主语为 I/);
  await toggle();
  await page.waitForSelector(".xb-mark-photo",{hidden:true});
  await toggle();
  await loaded();
  assert.equal(calls.length,4,"reopening should reuse the two loaded previews");
  // Toggling marks is a local overlay change, even for a page that fell back from OSS.
  for(const width of [320,390,768]){
    await page.setViewport({width,height:844,isMobile:true,hasTouch:true});
    await page.$eval(".xb-mark-toggle",b=>b.scrollIntoView({block:"start",behavior:"instant"}));
    const smooth=await page.evaluate(async()=>{
      const button=document.querySelector(".xb-mark-toggle");
      const photos=[...document.querySelectorAll(".xb-mark-photo img")];
      const top=photos[0].getBoundingClientRect().top;
      for(let i=0;i<10;i++){
        button.click();
        await new Promise(requestAnimationFrame);
        if(!!document.querySelector(".xb-mark-photo b")!==(i%2===1))return "mark visibility";
        if(photos.some(img=>!img.isConnected||!img.naturalWidth||getComputedStyle(img).visibility!=="visible"))return "blank image";
        if(Math.abs(photos[0].getBoundingClientRect().top-top)>1)return "page moved";
      }
      return "ok";
    });
    assert.equal(smooth,"ok","repeated mark switch at "+width);
    assert.equal(calls.length,4,"switching must not request any photos");
  }
  await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
  await page.locator(".xb-mark-toggle").click();
  await page.waitForSelector(".xb-mark-original");
  assert.equal(await page.$(".xb-mark-guide, .xb-mark-photo b, .xb-paper-key"),null);
  await page.locator(".xb-mark-original").click();
  await page.waitForFunction(()=>document.querySelector(".photo-viewer img")?.naturalWidth);
  assert.deepEqual(calls.slice(4),["abc-full"],"opening HD fetches the chosen page only");
  await page.keyboard.press("Escape");
  await page.waitForSelector(".photo-viewer",{hidden:true});
  await page.locator(".xb-mark-toggle").click();
  await page.waitForSelector(".xb-mark-photo b");
  assert.equal(calls.length,5);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  room.answers=false;
  sheet.hasUncertain=false;
  delete sheet.firstReview;
  await page.reload();
  const blankSheet=await page.waitForSelector("article button[aria-expanded]");
  const text=await blankSheet.evaluate(b=>b.innerText);
  assert.match(text,/有未答/);
  assert.match(text,/第1题第2空未答/);
  assert.doesNotMatch(text,/待核对/);
  if(await blankSheet.evaluate(b=>b.getAttribute("aria-expanded")!=="true"))await blankSheet.click();
  await toggle();
  await loaded();
  assert.deepEqual(keys,["1","1"]);
  assert.equal(await page.$(".xb-mark-guide, .xb-mark-photo b button"),null);
  console.log("Room preview, fallback, reopen, original OK",calls);
} finally {
  await browser.close();
  server.close();
}
