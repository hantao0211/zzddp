// Exercise the real shelf with synthetic books only, including an odd final row.
import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {randomUUID} from "node:crypto";

const base=process.env.SMOKE_BASE_URL;
assert.equal(base,"https://127.0.0.1:3443");
const engines=await import(pathToFileURL(process.env.SMOKE_PLAYWRIGHT_PACKAGE).href);
const browser=await engines[process.env.SMOKE_BROWSER].launch({headless:true});
const viewer={id:randomUUID(),name:"模拟孩子",role:"child"};
const books=["模拟探险故事第一册","云","飞向星空","一段奇妙的冒险之旅","森林故事","没有页数的故事","非常长的模拟书名用于验证跨行排版"].map((title,i)=>{
  const shelfStatus=["unread","wanted","reading","finished","finished","unread","finished"][i];
  const finished=shelfStatus==="finished",hasLogs=[2,3,6].includes(i);
  return {id:randomUUID(),title,shelfStatus,finished,finishedAutomatically:finished&&hasLogs,finishedOn:finished?"2026-12-19":null,
    author:"",isbn:"",publisher:"",totalPages:i===5?null:259,minutes:hasLogs?357:0,logCount:hasLogs?8:0,
    uniquePages:hasLogs?(finished?259:30):0,rewardHistoryOnly:!hasLogs,revision:"a".repeat(64)};
});
const state={today:"2026-12-20",viewer,books,logs:[],rules:{dailyPoints:2,backfillCounts:false,milestones:[]},
  stats:{days:0,minutes:0,pages:0,currentStreak:0,bestStreak:0,booksFinished:3},growth:{balance:0,earned:0,ledger:[]},
  wishes:[],rewards:[],redemptions:[],calendar:[],reviewBudget:{used:0,limit:20},hasMore:false};
try {
  const page=await browser.newPage({ignoreHTTPSErrors:true,isMobile:true,hasTouch:true,viewport:{width:390,height:844}});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/assistant-api/**",route=>{
    assert.equal(route.request().method(),"GET");
    const path=new URL(route.request().url()).pathname;
    const json=path.endsWith("/status")?{authenticated:true,available:true,accounts:true,viewer}:
      path.endsWith("/reading/state")?state:
      path.endsWith("/practice/claimable-rewards")?{items:[{bookId:books[6].id,kind:"book",status:"claimable",points:2}],points:2,count:1}:
      {items:[],pending:false,dates:[],uploads:[],report:null};
    return route.fulfill({json});
  });
  await page.goto(base+"/reading/");
  await page.locator(".reading-library > summary").click();
  const shelf=page.locator(".reading-books");
  await page.getByRole("button",{name:"方块视图",exact:true}).click();
  await page.locator('.reading-books[data-view="grid"]').waitFor();
  await shelf.getByText("待领取 2 个小脚步").waitFor();
  assert.equal(await shelf.locator("time").count(),3);
  assert.ok(await shelf.getByText("259/259 页 · 357分钟",{exact:false}).count()>=2);
  for(const width of [320,360,375,390,430,768,1280]){
    await page.setViewportSize({width,height:844});
    await page.emulateMedia({colorScheme:width===375?"dark":"light"});
    await shelf.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
    if(process.env.SMOKE_OUTPUT_DIR)await shelf.screenshot({path:process.env.SMOKE_OUTPUT_DIR+"/shelf-"+width+".png"});
    const cards=await shelf.locator("article").evaluateAll(nodes=>nodes.map(card=>{
      const r=card.getBoundingClientRect();
      const offset=selector=>card.querySelector(selector).getBoundingClientRect().top-r.top;
      const footer=card.querySelector(".text-button");
      return {width:r.width,height:r.height,x:r.x,y:r.y,title:offset("h3"),meta:offset("p"),
        fits:card.scrollHeight<=card.clientHeight+1&&card.scrollWidth<=card.clientWidth+1,
        footerFits:!footer||footer.getBoundingClientRect().top>=card.querySelector("p").getBoundingClientRect().bottom-1};
    }));
    assert.equal(cards.length,books.length);
    assert.ok(cards[1].x>cards[0].x&&cards[0].y===cards[1].y);
    for(const card of cards){
      assert.ok(card.fits&&card.footerFits,JSON.stringify({width,card}));
      for(const field of ["width","height","title","meta"])assert.ok(Math.abs(card[field]-cards[0][field])<1,JSON.stringify({width,cards}));
    }
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.setViewportSize({width:390,height:844});
  const finished=shelf.locator("article").nth(3);
  const reward=finished.getByRole("button",{name:"评分、读后感与读完奖励"});
  await reward.click({trial:true});
  await finished.locator(".shelf-book-open").click({trial:true});
  await page.getByRole("button",{name:"列表视图",exact:true}).click();
  await page.locator('.reading-books[data-view="list"]').waitFor();
  assert.equal(await shelf.locator("article").count(),books.length);
  assert.equal(await shelf.getByText("已读到第 259 页 / 共 259 页 · 357分钟 · 2026-12-19 读完",{exact:true}).count(),2);
  assert.deepEqual(errors,[]);
  console.log("SHELF_GRID_OK");
}finally{await browser.close();}
