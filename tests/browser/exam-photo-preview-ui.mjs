// Private exam page rendering with synthetic exam metadata and a delayed original.
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
const {chromium,webkit}=await import(pathToFileURL(process.env.SMOKE_PLAYWRIGHT_PACKAGE).href);
const base=new URL(process.env.SMOKE_BASE_URL);
assert.equal(base.hostname,"127.0.0.1");
const date="2026-11-20";
const viewer={id:"test-child",name:"模拟孩子",username:"test",role:"child"};
const exam={id:"1".repeat(64),date,subject:"数学",title:"模拟试卷",status:"已整理",pages:1,done:1};
for(const engine of [chromium,webkit]){
 const browser=await engine.launch();
 try{
  const page=await browser.newPage({ignoreHTTPSErrors:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await page.clock.install();
  let previewCount=0,fullCount=0,release;
  const waitFull=new Promise(resolve=>release=resolve);
  await page.route("**/assistant-api/**",async route=>{
   const url=new URL(route.request().url()),path=url.pathname;
   if(path.endsWith("/photo")){
    const screen=url.searchParams.get("size")==="screen";
    if(screen && ++previewCount===1)return route.fulfill({status:503,body:""});
    if(!screen){fullCount++;await waitFull;}
    const width=screen?600:2000;
    return route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="800"><rect width="100%" height="100%" fill="white"/></svg>'});
   }
   const data=path.endsWith("/status")?{authenticated:true,available:true,accounts:true,viewer}
    :path.endsWith("/practice/exams")?{items:[exam],total:1,stage:null}
    :path.endsWith("/"+exam.id)?{exam,pages:[{id:"first",number:1,status:"done",note:"",coverage:"complete"}],questions:[]}
    :path.endsWith("/learning/state")?{date,dates:[date],pending:false,status:"processed",quota:{calls:0,limit:60},uploads:[],report:null}
    :{items:[]};
   return route.fulfill({json:data});
  });
  await page.goto(new URL("/?studyDate="+date,base).href);
  await page.locator(".exam-shelf > .exam-line").click();
  const dialog=page.getByRole("dialog",{name:"试卷档案"});
  await dialog.getByRole("button",{name:"查看原卷"}).click();
  await dialog.getByRole("alert").waitFor();
  await dialog.getByRole("button",{name:"重试",exact:true}).click();
  const stage=dialog.locator(".photo-viewer-stage");
  const visibleWidth=()=>stage.locator("img:visible").evaluate(img=>img.naturalWidth);
  const zoom=dialog.getByRole("button",{name:"放大看细节"});
  await zoom.waitFor();assert.equal(await visibleWidth(),600);assert.equal(fullCount,0);
  await zoom.click();
  await dialog.getByText("正在加载高清原图…").waitFor();assert.equal(await visibleWidth(),600);
  await page.clock.fastForward(16000);
  await dialog.getByText("照片加载较慢，可以继续等待或重试。").waitFor();
  release();
  await stage.locator('img[src$="/photo"]:visible').waitFor();
  assert.equal(await visibleWidth(),2000);assert.equal(fullCount,1);
  await dialog.getByRole("button",{name:"缩回整页"}).click();assert.equal(await visibleWidth(),600);
  await dialog.getByRole("button",{name:"返回试卷",exact:true}).click();
  await dialog.getByRole("button",{name:"查看原卷"}).waitFor();
  console.log(engine.name(),"exam preview/retry, slow original, zoom and return passed");
 }finally{await browser.close();}
}
