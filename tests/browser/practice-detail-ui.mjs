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
  const origin = "https://practice.test";
  const preview = "http://127.0.0.1:" + server.address().port;
  const page = await browser.newPage();
  const {practiceHistory}=await import("../../src/domain/practice-history.ts");
  page.setDefaultTimeout(6000);
  const date = "2026-12-19";
  const viewer = {id:"test",role:"parent",name:"模拟家长"};
  const items = ["ready","expired"].map((status,i)=>({
    id:(i?"bbbbbbbb":"aaaaaaaa")+"-1111-4111-8111-111111111111",
    subject:i?"数学":"英语",date:i?"2026-11-26":date,status,profileLabel:"4年级第1学期",
    rewardEligible:!i,rewardPoints:2,rewarded:0,expiresOn:"2027-01-01",photos:[],
    sources:[{id:"source",title:"练习",question:"模拟题目",knowledgePoints:["练习"]}],
    paper:{title:"四年级上册课内易错知识点针对性练习（4题，预计12分钟）",
      questions:[{id:"q1",question:"模拟练习",estimatedMinutes:12}]}
  }));
  await page.evaluateOnNewDocument(()=>{
    Object.defineProperty(navigator,"canShare",{value:()=>true});
    Object.defineProperty(navigator,"share",{value:async()=>{}});
  });
  const posted=[],photoRequests=[],journalPosts=[];
  let homeReport=null;
  page.on("dialog",d=>d.accept());
  await page.setRequestInterception(true);
  page.on("request",r=>{
    const u=new URL(r.url()),p=u.pathname;
    if(u.protocol==="data:")return r.continue();
    if(u.origin!==origin)return r.abort();
    // Exercise the HTTPS-only family UI with local assets and synthetic API data.
    if(!p.startsWith("/assistant-api/"))return fetch(preview+p+u.search).then(async response=>r.respond({
      status:response.status,contentType:response.headers.get("content-type")||"application/octet-stream",
      body:Buffer.from(await response.arrayBuffer())
    }));
    const send=data=>r.respond({contentType:"application/json",body:JSON.stringify(data)});
    if(p.endsWith("/practice/journal")){
      const body=r.method()==="POST"?JSON.parse(r.postData()):null;
      if(body)journalPosts.push(body);
      return send({day:body?.day||u.searchParams.get("day"),today:date,entries:[],rev:0});
    }
    if(p.endsWith("/retry")){
      assert.equal(viewer.role,"parent");
      assert.equal(items[0].status,"failed");
      assert.ok(items[0].retryAllowed);
      items[0]={...items[0],status:"queued",note:"",retryAllowed:false};
      return send(items[0]);
    }
    if(p.endsWith("/submit")){
      const body=JSON.parse(r.postData());
      posted.push(body);
      if(posted.length===2)return r.respond({status:409,contentType:"application/json",body:JSON.stringify({error:"模拟提交失败"})});
      items[0].photos=[...items[0].photos.filter(photo=>body.keep.includes(photo.id)),...body.photos.map((photo,i)=>({id:"saved-"+posted.length+"-"+i,name:photo.name}))];
      items[0].status="grading";
      items[0].stage="grading";
      return send(items[0]);
    }
    if(p.includes("/practice/photos/")){
      photoRequests.push(u.search);
      return r.respond({headers:{"cache-control":"private, no-store"},contentType:"image/gif",body:Buffer.from("R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=","base64")});
    }
    if(p.endsWith("/document")&&u.searchParams.get("answers")==="1"&&u.searchParams.get("format")==="json"){
      assert.equal(viewer.role,"parent");
      return send({questions:items[0].paper.questions.map(q=>({...q,answer:q.sourceMistakeIds?.length?"3":"参考内容"+q.id,explanation:q.sourceMistakeIds?.length?"来源错题 "+q.sourceMistakeIds[0]+"考查分数单位。先看整条纸带分成几份。":"解题步骤"+q.id}))});
    }
    if(p.endsWith("/document"))return r.respond({contentType:"application/pdf",body:"%PDF-1.7 synthetic"});
    if(p.endsWith("/status"))return send({authenticated:true,available:true,accounts:true,viewer});
    if(p.endsWith("/practice/state"))return send({today:date,viewer,
      ...practiceHistory(items,date,{page:Number(u.searchParams.get("page"))||1,
        showExpired:u.searchParams.get("expired")==="1",onlyReady:u.searchParams.get("ready")==="1"},
        u.searchParams.get("selected")),profile:{grade:4,semester:1},
      rewardRules:{dailyPoints:5,firstPoints:2,laterPoints:1,boost:{enabled:false}},nextPoints:2,
      subjects:[{subject:"语文",curricular:19,unknown:0},{subject:"数学",curricular:36,unknown:0},{subject:"英语",curricular:28,unknown:3}],offer:{}});
    if(p.endsWith("/practice/exams"))return send({items:[],total:0,stage:{grade:4,semester:1}});
    if(p.endsWith("/learning/state"))return send({date,dates:[date],pending:false,status:"idle",quota:{calls:0,limit:100},uploads:[],report:homeReport});
    if(p.startsWith("/assistant-api/tutorials/"))return r.respond({status:302,headers:{Location:p.slice(14)}});
    return send({items:[]});
  });
  // The home table used to stretch each subject label to the width of its task title.
  homeReport={date,memoId:"demo",updatedAt:"",familyNotes:[],unclassified:[],unassigned:[],uncertainties:[],
    tasks:["练字","朗读课文","复习课后生字"].map((title,i)=>({
      id:"demo-"+i,subject:"语文",title,requirement:title,format:"written",memoEvidence:[],evidence:[],coverage:"complete",missing:[]
    }))};
  await page.goto(origin+"/?studyDate="+date);
  await page.waitForSelector(".study-task-title .subject-badge");
  for(const width of [320,390,1024]){
    await page.setViewport({width,height:844,isMobile:true,hasTouch:true});
    const labels=await page.$$eval(".study-task-title .subject-badge",badges=>badges.map(b=>{
      const rect=b.getBoundingClientRect(),range=document.createRange();
      range.selectNodeContents(b.parentElement.lastChild);
      const line=range.getClientRects()[0];
      return {width:rect.width,inline:line.left>=rect.right && line.top<rect.bottom};
    }));
    assert.equal(labels.length,3);
    assert.ok(labels.every(b=>b.inline && b.width===labels[0].width && b.width<48),JSON.stringify(labels));
  }
  await page.locator("button::-p-text(15分钟小练习)").click();
  await page.locator('.homework-navigation button[data-filter="today"]').click();
  await page.waitForSelector(".hw-task .subject-badge");
  assert.ok(await page.$$eval(".hw-task .subject-badge",badges=>badges.length===3 && badges.every(b=>{
    const range=document.createRange();
    range.selectNodeContents(b.parentElement.lastChild);
    return range.getClientRects()[0].top<b.getBoundingClientRect().bottom;
  })));
  homeReport=null;
  console.log("Home subject labels stay compact beside short and long titles");
  // Browse calendar days (including an empty day), then save on the selected day.
  await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
  await page.goto(origin+"/?studyDate="+date);
  await page.locator('[aria-label^="打开日常手记"]').click();
  const journalPicker='dialog [aria-label="选择手记日期"]';
  const waitDay=day=>page.waitForFunction((sel,d)=>document.querySelector(sel)?.value===d&&
    [...document.querySelectorAll("dialog button")].some(b=>b.innerText.includes("写日志")&&!b.disabled),{},journalPicker,day);
  await waitDay(date);
  await page.locator('dialog [aria-label="前一天"]').click();
  await waitDay("2026-12-18");
  await page.locator('dialog [aria-label="后一天"]').click();
  await waitDay(date);
  await page.$eval(journalPicker,input=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,"2024-03-01");
    input.dispatchEvent(new Event("change",{bubbles:true}));
  });
  await waitDay("2024-03-01");
  await page.locator('dialog [aria-label="前一天"]').click();
  await waitDay("2024-02-29");
  for(const width of [320,390,768]){
    await page.setViewport({width,height:844,isMobile:true,hasTouch:true});
    assert.ok(await page.$eval(journalPicker,e=>e.closest("dialog").scrollWidth<=e.closest("dialog").clientWidth+1));
  }
  await page.locator("dialog button::-p-text(写日志)").click();
  await page.waitForSelector("dialog textarea");
  assert.equal(await page.$(journalPicker),null);
  await page.type("dialog textarea","模拟手记");
  await page.locator("dialog button::-p-text(保存日志)").click();
  await waitDay("2024-02-29");
  assert.deepEqual(journalPosts.map(x=>[x.day,x.change.text]),[["2024-02-29","模拟手记"]]);
  await page.locator('dialog [aria-label="关闭日常手记"]').click();
  console.log("Daily journal date navigation and draft isolation OK");
  // Keep the question, student work, reference and explanation visually distinct.
  await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
  {
    const original=items[0];
    const question="阅读情境，选择合适的描述。\n小林每天跑步、打球，还常和同学一起游泳。\n哪句话符合这段描述？（  ） A. Lin sleeps early. B. Lin is an active child. C. Lin reads every day.";
    const questions=[question,"每袋有 12 颗糖， 4 袋共有多少颗？请列式。","选出正确答案。\nA. Yes.\nB. No.","请用自己的话说明理由。","按顺序填空。（ ）＋（ ）＝ 12。"];
    const answers=[
      {verdict:"correct",studentAnswer:"B",expectedAnswer:"B",explanation:"跑步、打球和游泳都是运动。这里的 active 表示“爱运动的”，所以选 B。"},
      {verdict:"wrong",studentAnswer:"12 + 4 = 16（颗）\n答：一共有 16 颗。",expectedAnswer:"12 × 4 = 48（颗）\n答：一共有 48 颗。",explanation:"每袋有 12 颗，4 袋就是 4 个 12 相加。"},
      {verdict:"blank",studentAnswer:"",expectedAnswer:"A",explanation:"未答题。"},
      {verdict:"uncertain",studentAnswer:"",expectedAnswer:"不应显示待核对的参考内容",explanation:"笔迹重叠，暂时无法看清。"},
      {verdict:"wrong",parts:[{sub:0,blank:1,verdict:"correct",studentAnswer:"5"},{sub:0,blank:2,verdict:"wrong",studentAnswer:"6",expectedAnswer:"7",explanation:"12 减 5 等于 7。"}]}
    ].map((a,i)=>({...a,questionId:"q"+i}));
    items[0]={...original,status:"graded",result:{scopeComplete:false,answers},
      paper:{...original.paper,questions:questions.map((question,i)=>({id:"q"+i,question,estimatedMinutes:2}))}};
    await page.goto(origin+"/?studyDate="+date);
    await page.locator("button::-p-text(15分钟小练习)").click();
    await page.locator(".practice-history-row").click();
    await page.waitForSelector(".practice-explanation");
    assert.equal(await page.$eval(".practice-choices [data-selected] b",el=>el.innerText),"B");
    assert.equal((await page.$$("#practice-result-3 .practice-choices [data-selected]")).length,0);
    assert.equal((await page.$$("#practice-result-4 .practice-expected")).length,0);
    assert.match(await page.$eval("#practice-result-3 dd",el=>el.innerText),/未答/);
    for(const width of [320,390,430,768]){
      await page.setViewport({width,height:844,isMobile:true,hasTouch:true});
      await page.emulateMediaFeatures([{name:"prefers-color-scheme",value:width===430?"dark":"light"}]);
      const layout=await page.evaluate(()=>{
        const [short,long]=document.querySelectorAll(".practice-comparison");
        const [mine,key]=short.querySelectorAll("dd");
        return [mine.offsetTop===key.offsetTop,getComputedStyle(mine).color!==getComputedStyle(key).color,
          long.querySelectorAll("dt")[1].getBoundingClientRect().top>=long.querySelector("dd").getBoundingClientRect().bottom,
          [...document.querySelectorAll(".practice-results article, .practice-choices li, .practice-comparison, .practice-parts li")].every(el=>el.scrollWidth<=el.clientWidth+1)];
      });
      assert.deepEqual(layout,[true,true,true,true],"Answer comparison at "+width);
    }
    await page.locator("#practice-result-1 header button").click();
    await page.waitForSelector("#practice-review-title");
    await page.locator('[aria-label="关闭更正"]').click();
    const prompt="（1）根据音标补全句子：\nWe ________ /riːd/ in class.\n（2）单词中表示 /iː/ 的两个字母是：____。";
    items[0].paper.questions[4].question=prompt;
    answers[4].verdict="blank";
    answers[4].parts=[
      {sub:2,blank:1,verdict:"blank",expectedAnswer:"ea"},
      {sub:1,blank:1,verdict:"wrong",studentAnswer:"red",expectedAnswer:"read",explanation:"注意 **长音** /iː/。"}
    ];
    await page.goto(origin+"/?studyDate="+date);
    await page.locator("button::-p-text(15分钟小练习)").click();
    await page.locator(".practice-history-row").click();
    await page.waitForSelector("#practice-result-5 .question-sub .practice-parts");
    await page.waitForSelector("#practice-result-5 .question-key");
    assert.match(await page.$eval("#practice-result-5",e=>e.innerText),/参考内容q4[\s\S]*解题步骤q4/);
    const subs="#practice-result-5 .question-sub";
    assert.deepEqual(await page.$$eval(subs,els=>els.map(el=>el.querySelector(".practice-expected b").textContent)),["read","ea"]);
    assert.equal(await page.$eval(subs+" small strong",el=>el.textContent),"长音");
    assert.equal(await page.$eval(subs+" .question-example .question-ipa",el=>el.textContent),"/riːd/");
    await page.$eval(".practice-results-title input",el=>el.click());
    await page.waitForSelector("#practice-result-5 .practice-parts",{hidden:true});
    assert.doesNotMatch(await page.$eval("#practice-result-5",e=>e.innerText),/参考内容|解题步骤|未答题|应填/);
    await page.$eval(".practice-results-title input",el=>el.click());
    await page.waitForSelector("#practice-result-5 .practice-parts");
    for(const width of [320,390,768]){
      await page.setViewport({width,height:844,isMobile:true,hasTouch:true});
      assert.ok(await page.$$eval(subs,els=>els.every(el=>{
        const line=el.querySelector(".question-rule");
        return el.scrollWidth<=el.clientWidth+1&&line.offsetWidth>25&&parseFloat(getComputedStyle(line).borderBottomWidth)>=1;
      })));
    }
    items[0].paper.questions[4].question="用乘法结合律，不改变顺序：（5×8）×3＝5×（____×____）。";
    answers[4].verdict="wrong";
    answers[4].parts=["3","8"].map((value,i)=>({sub:0,blank:i+1,verdict:"wrong",
      studentAnswer:value,expectedAnswer:i?"3":"8",explanation:"单空提示"}));
    await page.goto(origin+"/?studyDate="+date);
    await page.locator("button::-p-text(15分钟小练习)").click();
    await page.locator(".practice-history-row").click();
    const correction="#practice-result-5 .shared-correction";
    await page.waitForSelector(correction);
    assert.equal((await page.$$(correction)).length,1);
    assert.match(await page.$eval(correction,e=>e.innerText),/交换律.*5×（8×3）/s);
    for(const width of [320,390,768]){
      await page.setViewport({width,height:844,isMobile:true,hasTouch:true});
      assert.ok(await page.$eval(correction,e=>e.scrollWidth<=e.clientWidth+1));
    }
    await page.$eval(".practice-results-title input",el=>el.click());
    await page.waitForSelector(correction,{hidden:true});
    items[0]=original;
    console.log("Practice answer hierarchy OK");
  }

  for (const width of [390,320,375,430,768,1024]) {
    viewer.role=width===375?"child":"parent";
    await page.setViewport({width,height:844,isMobile:width<600,hasTouch:width<600});
    await page.emulateMediaFeatures([{name:"prefers-color-scheme",value:width===430||width===320?"dark":"light"}]);
    await page.goto(origin+"/?studyDate="+date);
    await page.locator("button::-p-text(15分钟小练习)").click();
    await page.waitForSelector(".practice-history-row");
    const expiredToggle=".practice-expired-toggle input";
    assert.equal(await page.$eval(expiredToggle,el=>el.checked),false);
    assert.equal(await page.$(".practice-history-row[data-status=expired]"),null);
    assert.match(await page.$eval(".practice-list-title h3",el=>el.textContent),/1 份/);
    const openChoice=".practice-launch > button:first-child";
    await page.evaluate(()=>window.scrollTo(0,0));
    const dims=await page.evaluate(()=>{
      const rect=s=>document.querySelector(s).getBoundingClientRect();
      return [rect(".practice-history-row").bottom,rect(".practice-desk").height,document.documentElement.scrollWidth-innerWidth];
    });
    assert.ok(dims[0]<760 && dims[2]<=1);
    await page.click(".practice-expired-toggle");
    await page.waitForSelector(".practice-history-row[data-status=expired]");
    assert.match(await page.$eval(".practice-list-title h3",el=>el.textContent),/2 份/);
    await page.click(expiredToggle);
    await page.waitForSelector(".practice-history-row[data-status=expired]",{hidden:true});
    await page.click(expiredToggle);
    await page.click(".practice-list-title button");
    await page.waitForFunction(()=>document.querySelectorAll(".practice-history-row").length===1);
    assert.equal(await page.$eval(expiredToggle,el=>el.checked),false);
    await page.click(".practice-list-title button");
    await page.waitForFunction(()=>document.querySelectorAll(".practice-history-row").length===2);
    await page.click(".practice-reward-line button");
    await page.waitForSelector(".practice-rules");
    await page.click(".practice-reward-line button");
    const buttonColors=()=>page.$$eval(".practice-launch > button",buttons=>
      buttons.map(button=>getComputedStyle(button).backgroundColor));
    const [green,pink]=await buttonColors();
    assert.notEqual(green,pink);
    const toggle=()=>width<600?page.tap(openChoice):page.click(openChoice);
    if(width>=600)await page.hover(openChoice);
    await toggle();
    await page.waitForSelector(".practice-subjects");
    const checkSelection=async()=>{
      // Let the hover transition finish, including simulated hover after a tap.
      await new Promise(resolve=>setTimeout(resolve,350));
      const [choice,camera]=await buttonColors();
      assert.equal(camera,pink);
      if(width<600)assert.equal(choice,green);
      else {
        const [r,g,b]=choice.match(/\d+/g).map(Number);
        assert.ok(g>r&&g>b,"Desktop hover should stay green: "+choice);
      }
    };
    await checkSelection();
    await toggle();
    await page.waitForSelector(".practice-subjects",{hidden:true});
    await checkSelection();
    for (const [i,item] of items.entries()) {
      await (await page.$$(".practice-history-row"))[i].click();
      await page.waitForSelector(".practice-dialog[open]",{visible:true});
      const layout=await page.$eval(".practice-dialog",dialog=>{
        const boxes=sel=>[...dialog.querySelectorAll(sel)].map(b=>{
          const {x,y,width,height}=b.getBoundingClientRect();
          return [x,y,width,height].map(Math.round);
        });
        return {toolbar:boxes(":scope > header button"),actions:boxes(".reading-dialog-body > div > .button"),
          overflow:dialog.scrollWidth>dialog.clientWidth||dialog.getBoundingClientRect().right>innerWidth,
          upload:!!dialog.querySelector(".practice-upload")};
      });
      assert.equal(layout.overflow,false);
      assert.equal(layout.toolbar.length,2);
      assert.equal(layout.toolbar[0][1],layout.toolbar[1][1]);
      assert.ok(layout.toolbar.every(b=>b[2]>=44&&b[3]>=44));
      assert.equal(layout.upload,!i);
      assert.equal(layout.actions.length,i?0:viewer.role==="parent"?3:2);
      for(const b of layout.actions) {
        assert.equal(b[1],layout.actions[0][1]);
        assert.ok(Math.abs(b[2]-layout.actions[0][2])<=1);
        assert.equal(b[3],layout.actions[0][3]);
      }
      await page.click(".practice-dialog > header .study-help");
      await page.waitForSelector(".study-tutorial[open]");
      await page.click('[aria-label="关闭教程"]');
      if(!i) {
        await page.click('.practice-paper-actions [aria-label="下载题单 PDF"]');
        await page.waitForSelector('.practice-paper-actions a[download]');
        const afterSave=await page.$eval(".practice-paper-actions",bar=>
          [...bar.querySelectorAll(".button")].map(b=>Math.round(b.getBoundingClientRect().y)));
        if(viewer.role==="parent") {
          assert.equal(afterSave.length,4);
          assert.equal(afterSave[0],afterSave[1]);
          assert.equal(afterSave[2],afterSave[3]);
        } else {
          assert.equal(afterSave.length,3);
          assert.equal(new Set(afterSave).size,1);
        }
      }
      await page.click('[aria-label="关闭小练习"]');
      await page.waitForSelector(".practice-dialog",{hidden:true});
    }
    console.log("Practice detail OK",width);
  }
  // Status, title length and pagination must not change the card size.
  {
    const old=items.slice();
    const mixed=["ready","ready","graded","graded","generating","expired","graded"];
    items.splice(0,items.length,...mixed.map((status,i)=>({
      ...old[0],id:(20000000+i)+"-1111-4111-8111-111111111111",status,
      paper:status==="generating"?null:{...old[0].paper,title:i%2?"四年级上册语文课内错题针对性练习（5题，预计14分钟，仅复习来源错题）":"数学运算练习"},
      subject:["数学","语文","英语"][i%3],rewarded:i===2||i===3?2:0,
      result:status==="graded"?{scopeComplete:true,answers:(i===3?["correct","wrong","uncertain","blank"]:["correct","wrong"]).map(verdict=>({verdict}))}:null
    })));
    await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
    await page.goto(origin+"/?studyDate="+date,{waitUntil:"domcontentloaded",timeout:80000});
    await page.locator("button::-p-text(15分钟小练习)").click();
    await page.locator(".practice-expired-toggle input").click();
    await page.waitForSelector('.practice-history-row[data-status="expired"]');
    const sizes=()=>page.evaluate(()=>Array.from(document.querySelectorAll(".practice-history-row")).map(row=>{
      const rect=row.getBoundingClientRect();
      const badge=row.querySelector(".practice-sheet-meta .subject-badge");
      const status=row.querySelector(".practice-sheet-meta > :last-child");
      const bounds=badge.getBoundingClientRect(),state=status.getBoundingClientRect();
      return {subject:badge.textContent,tint:getComputedStyle(badge).backgroundColor,
        sameLine:bounds.bottom>state.top && bounds.top<state.bottom && bounds.right<state.left,
        height:rect.height,overflow:row.scrollWidth-row.clientWidth,
        bottom:row.querySelector(".practice-sheet-info")?.getBoundingClientRect().bottom-rect.top};
    }));
    for(const width of [320,390,430,700,768,1024]){
      await page.setViewport({width,height:844,isMobile:true,hasTouch:true});
      await page.evaluate(async()=>{await document.fonts.ready;});
      const cards=await sizes();
      assert.equal(cards.length,6);
      assert.ok(cards.every(c=>c.sameLine && c.tint!=="rgba(0, 0, 0, 0)"),JSON.stringify(cards));
      const tints=new Map(cards.map(c=>[c.subject,c.tint]));
      assert.deepEqual([...tints.keys()].sort(),["数学","英语","语文"]);
      assert.equal(new Set(tints.values()).size,3);
      assert.ok(cards.every(c=>c.tint===tints.get(c.subject)));
      assert.ok(cards.every(c=>Math.abs(c.height-cards[0].height)<1 && c.overflow<=1),JSON.stringify(cards));
      assert.ok(cards.every(c=>!c.bottom||Math.abs(c.bottom-cards[0].bottom)<1),JSON.stringify(cards));
      await page.waitForSelector(".practice-pages button:last-child:enabled");
      await page.evaluate(()=>document.querySelector(".practice-pages button:last-child").click());
      await page.waitForFunction(()=>document.querySelectorAll(".practice-history-row").length===1);
      const [last]=await sizes();
      assert.ok(Math.abs(last.height-cards[0].height)<1,JSON.stringify({width,cards,last}));
      await page.waitForSelector(".practice-pages button:first-child:enabled");
      await page.evaluate(()=>document.querySelector(".practice-pages button:first-child").click());
      await page.waitForSelector('.practice-history-row[data-status="expired"]');
      console.log("Uniform practice cards",width,cards[0].height);
    }
    items.splice(0,items.length,...old);
  }
  // Open exactly the linked snapshot, even with out-of-order and repeated references.
  {
    const original=items[0],ref="abcd1234".repeat(8);
    items[0]={...original,status:"graded",photos:[{id:"demo",name:"demo.jpg"}],
      paper:{...original.paper,questions:[{id:"q1",question:"还要涂几份？",sourceMistakeIds:[ref,"missing",ref,"second"]}]},
      sources:[{id:"second",title:"复习题",question:"另一道原题",knowledgePoints:[]},
        {id:ref,title:"分数练习",question:"把纸带平均分成七份，其中三份占几分之几？",knowledgePoints:["分数单位"],photoUrl:"/assistant-api/learning/practice/photos/demo"}],
      result:{scopeComplete:true,answers:[{questionId:"q1",studentAnswer:"3",expectedAnswer:"3",verdict:"correct",explanation:"",
        mark:{photo:"demo",x:100,y:300}}]}};
    await page.setViewport({width:320,height:800,isMobile:true,hasTouch:true});
    await page.goto(origin+"/?studyDate="+date);
    await page.locator("button::-p-text(15分钟小练习)").click();
    await page.locator(".practice-history-row").click();
    const links=".practice-results .practice-source-links button";
    await page.waitForSelector(".practice-results .question-note");
    assert.deepEqual(await page.$$eval(links,bs=>bs.map(b=>b.textContent.split(" · ")[0])),["来源错题 1分数练习","来源错题 2复习题"]);
    assert.ok(await page.$eval(".practice-results",e=>e.scrollWidth<=e.clientWidth+1));
    assert.match(await page.$eval(".practice-results .question-note",e=>e.textContent),/原题考查分数单位/);
    await page.locator(links).click();
    await page.waitForSelector(".practice-source-dialog[open]");
    assert.match(await page.$eval(".practice-source-dialog",el=>el.textContent),/把纸带.*分数单位/);
    await page.locator(".practice-source-dialog .text-button").click();
    await page.waitForSelector("dialog.photo-viewer[open]");
    await page.keyboard.press("Escape");
    await page.waitForSelector("dialog.photo-viewer",{hidden:true});
    await page.keyboard.press("Escape");
    await page.waitForSelector(".practice-source-dialog",{hidden:true});
    assert.ok(await page.$(".practice-dialog[open]"));
    await page.locator(links+":last-child").click();
    await page.waitForSelector(".practice-source-dialog[open]");
    assert.match(await page.$eval(".practice-source-dialog",el=>el.innerText),/另一道原题/);
    await page.click('[aria-label="关闭来源错题"]');
    await page.locator(".practice-results-title input").click();
    assert.equal(await page.$(links),null);
    await page.locator("details.xb-paper-marks summary").click();
    await page.waitForSelector(".xb-mark-guide .practice-source-links");
    await page.locator('[aria-label="查看参考答案"]').click();
    await page.waitForSelector(".practice-print-body .practice-source-links");
    assert.equal(await page.$(".practice-print-output .practice-source-links"),null);
    assert.ok(!await page.evaluate(id=>document.body.textContent.includes(id),ref));
    items[0]=original;
    console.log("Linked source snapshots, photo return, masked grades and printable answers OK");
  }
  // One wrong blank in a two-blank subquestion. The heading must not get a cross.
  {
    const original=items[0];
    const parts=[1,2,3,3,4].map((sub,i)=>({
      sub,blank:i===3?2:1,studentAnswer:String(i+1),expectedAnswer:i===3?"9":String(i+1),
      verdict:i===3?"wrong":"correct",explanation:"模拟核对",
      mark:{photo:"mock",x:i===3?740:310,y:sub*180}
    }));
    photoRequests.length=0;
    items[0]={...original,status:"graded",photos:[{id:"mock",name:"sample.jpg"}],
      result:{scopeComplete:true,answers:[{questionId:"q1",verdict:"wrong",parts,explanation:"",
        mark:{photo:"mock",x:50,y:50}}]}};
    await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
    await page.goto(origin+"/?studyDate="+date,{waitUntil:"domcontentloaded",timeout:80000});
    await page.locator("button::-p-text(15分钟小练习)").click();
    await page.locator(".practice-history-row").click();
    await page.waitForSelector(".practice-parts");
    const headings=await page.$eval(".practice-dialog",dialog=>{
      const row=dialog.querySelector(".practice-results article > header");
      return [getComputedStyle(dialog.querySelector(":scope > header")).position,
        getComputedStyle(row).position,getComputedStyle(row).backgroundColor];
    });
    assert.deepEqual(headings.slice(0,2),["sticky","static"]);
    assert.ok(!["rgb(255, 255, 255)","rgba(0, 0, 0, 0)"].includes(headings[2]));
    assert.equal((await page.$$(".practice-parts li")).length,5);
    assert.match(await page.$eval('.practice-parts li[data-verdict="wrong"]',el=>el.textContent),/（3）第2空.*应填 9/);
    await page.locator("details.xb-paper-marks summary").click();
    await page.waitForFunction(()=>document.querySelector(".xb-mark-photo img")?.naturalWidth);
    assert.ok(photoRequests.includes("?delivery=study&size=screen"));
    assert.ok(!photoRequests.includes(""),"opening marks should not fetch an original");
    const marks=await page.$$eval(".xb-paper-marks figure b",els=>els.map(el=>[el.textContent,el.style.left,el.ariaLabel]));
    assert.deepEqual(marks.map(m=>m[0]),["✓","✓","✓","×","✓"]);
    assert.match(marks[3][2],/（3）第2空/);
    assert.equal(marks[3][1],"74%");
    await page.evaluate(()=>{
      window.savedMarks=[];
      CanvasRenderingContext2D.prototype.fillText=function(text){window.savedMarks.push(text)};
      HTMLAnchorElement.prototype.click=function(){};
    });
    await page.locator(".xb-mark-save").click();
    const key=await page.$$eval(".xb-paper-key text",els=>els.map(el=>el.textContent));
    assert.deepEqual(await page.$$eval(".xb-paper-key [data-verdict]",els=>els.map(el=>el.textContent)),marks.map(m=>m[0]));
    await page.waitForFunction(()=>window.savedMarks.length>5);
    assert.ok(photoRequests.includes(""),"saving uses the same-origin original");
    assert.deepEqual(await page.evaluate(()=>window.savedMarks),[...marks.map(m=>m[0]),...key]);
    const beforeToggle=photoRequests.slice();
    const loadedPhoto=await page.$(".xb-mark-photo img");
    await page.locator(".xb-mark-toggle").click();
    await page.waitForSelector(".xb-mark-original");
    assert.equal(await loadedPhoto.evaluate(e=>e.isConnected&&e.naturalWidth>0),true);
    assert.deepEqual(photoRequests,beforeToggle);
    await page.locator(".xb-mark-toggle").click();
    await page.waitForSelector(".xb-mark-save");
    assert.equal(await loadedPhoto.evaluate(e=>e.isConnected&&e.naturalWidth>0),true);
    assert.deepEqual(photoRequests,beforeToggle);
    await page.locator(".xb-mark-toggle").click();
    await page.waitForSelector(".xb-mark-original");
    await page.locator(".xb-mark-original").click();
    await page.waitForFunction(()=>document.querySelector(".photo-viewer img")?.naturalWidth);
    assert.equal(await page.$eval(".photo-viewer img",e=>e.getAttribute("src")),"/assistant-api/learning/practice/photos/mock");
    assert.ok(photoRequests.slice(beforeToggle.length).every(query=>query===""),"HD may reuse the original just used to save the JPEG");
    await page.keyboard.press("Escape");
    await page.waitForSelector(".photo-viewer",{hidden:true});
    assert.ok(await page.$(".practice-dialog[open]"));
    assert.equal((await page.$$(".xb-paper-marks figure b")).length,0);
    assert.equal((await page.$$(".xb-paper-key")).length,0);
    // A page without any safe anchor must still show and save all verdicts.
    for(const part of parts)part.mark=null;
    parts[0].verdict="uncertain";
    parts[0].rounds=["3","8"].map(studentAnswer=>({studentAnswer,confidence:"medium",verdict:"wrong",expectedAnswer:"6"}));
    parts[0].explanation="两次读到的作答不同，请对照原卷看写的是哪一个。";
    parts[1].verdict="blank";
    parts[1].studentAnswer="";
    items[0].result.answers[0].verdict="uncertain";
    await page.goto(origin+"/?studyDate="+date);
    await page.locator("button::-p-text(15分钟小练习)").click();
    await page.locator(".practice-history-row").click();
    await page.locator("details.xb-paper-marks summary").click();
    const blankRow=await page.$eval('.practice-parts li[data-verdict="blank"]',el=>el.innerText);
    assert.match(blankRow,/○ 未答题/);
    assert.doesNotMatch(blankRow,/漏答|忘记|补写|未辨清|待核对/);
    assert.equal(await page.$eval(".practice-results article header span",el=>el.innerText),"部分未答 · 待确认");
    assert.equal((await page.$$(".xb-mark-photo b")).length,0);
    assert.deepEqual(await page.$$eval(".xb-paper-key [data-verdict]",els=>els.map(el=>el.textContent)),["?","○","✓","×","✓"]);
    await page.evaluate(()=>{
      window.savedMarks=[];
      CanvasRenderingContext2D.prototype.fillText=function(text){window.savedMarks.push(text)};
      HTMLAnchorElement.prototype.click=function(){};
    });
    const unplaced=await page.$$eval(".xb-paper-key text",els=>els.map(el=>el.textContent));
    await page.locator(".xb-mark-save").click();
    await page.waitForFunction(()=>window.savedMarks.length>0);
    assert.deepEqual(await page.evaluate(()=>window.savedMarks),unplaced);
    assert.match(await page.$eval(".practice-check",el=>el.innerText),/第1题（1）第1空\s*待核对/);
    for(const area of [".practice-check",".practice-parts li[data-verdict=uncertain]"]) {
      assert.ok(await page.$eval(area+" .practice-rounds-block",el=>el.scrollWidth<=el.clientWidth+1));
      assert.deepEqual(await page.$$eval(area+" .practice-round b",els=>els.map(e=>e.textContent)),["3","8"]);
    }
    await page.locator(".practice-check-photo").click();
    await page.locator(".photo-viewer-close").click();
    await page.locator(".practice-check .button").click();
    await page.waitForSelector("#practice-review-title");
    assert.deepEqual(await page.$$eval(".practice-review-readings .practice-round b",els=>els.map(e=>e.textContent)),["3","8"]);
    await page.locator('[aria-label="关闭更正"]').click();
    // One unanswered slot is conclusive even though the submission is incomplete.
    items[0].result={scopeComplete:false,answers:[
      {questionId:"q2",verdict:"blank",parts:[{...parts[0],verdict:"wrong"},parts[1]]},
      {questionId:"q1",verdict:"correct"},{questionId:"q3",verdict:"wrong"},{questionId:"q4",verdict:"wrong"}]};
    items[0].paper={...original.paper,questions:[1,2,3,4].map(n=>({id:"q"+n,question:"练习"+n,estimatedMinutes:3}))};
    items[0].note="第2题（2）· 未答题";
    await page.goto(origin+"/?studyDate="+date);
    await page.locator("button::-p-text(15分钟小练习)").click();
    await page.waitForSelector('.practice-history-row[data-status="blank"]');
    const card=await page.$eval(".practice-history-row",el=>el.innerText);
    assert.match(card,/有未答/);
    assert.match(card,/第2题第2空未答/);
    assert.doesNotMatch(card,/待核对/);
    await page.locator(".practice-history-row").click();
    assert.equal((await page.$$(".practice-check")).length,0);
    assert.doesNotMatch(await page.$eval(".practice-dialog",el=>el.innerText),/待核对|待确认|第2题（2）/);
    await page.locator(".practice-blank button").click();
    assert.equal(await page.evaluate(()=>document.activeElement.id),"practice-result-2");
    assert.equal(await page.$eval("#practice-result-2 .practice-parts li:last-child strong",el=>el.innerText),"第2空");
    items[0].result.answers[0].parts[1]={...parts[1],verdict:"uncertain",explanation:"笔迹重叠"};
    items[0].result.answers[0].verdict="uncertain";
    viewer.role="child";
    await page.goto(origin+"/?studyDate="+date);
    await page.locator("button::-p-text(15分钟小练习)").click();
    await page.locator('.practice-history-row[data-status="review"]').click();
    assert.match(await page.$eval(".practice-check",el=>el.innerText),/第2题第2空\s*待核对[\s\S]*笔迹重叠/);
    assert.equal((await page.$$(".practice-check .button, .practice-blank")).length,0);
    viewer.role="parent";
    items[0]=original;
    console.log("Per-blank results, original overlay, saved JPEG and unmarked original OK");
  }
  const sample=items[0];
  for(const role of ["child","parent","limit"]){
    await page.goto("about:blank");
    viewer.role=role==="child"?"child":"parent";
    items[0]={...sample,status:"failed",paper:null,stage:"generation",attempts:role==="limit"?3:2,
      retryAllowed:role!=="limit",note:"这次题目未通过独立校验，未发布练习；请家长稍后重试。"};
    await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
    await page.goto(origin+"/?studyDate="+date);
    await page.locator("button::-p-text(15分钟小练习)").click();
    await page.locator(".practice-history-row[data-status=failed]").click();
    await page.waitForSelector(".practice-dialog[open]");
    const text=await page.$eval(".practice-dialog",el=>el.textContent);
    assert.doesNotMatch(text,/现在完成|小脚步|稍后重试/);
    assert.match(text,role==="limit"?/已达出题上限/:role==="child"?/请家长重新出题/:/重新出题/);
    assert.equal(!!await page.$(".practice-dialog .button.primary"),role==="parent");
    await page.click('[aria-label="关闭小练习"]');
    await page.click(".practice-launch > button:first-child");
    await page.waitForSelector(".practice-subjects");
    const selector=".practice-subjects article:last-of-type button";
    assert.equal(await page.$eval(selector,b=>b.textContent),role==="parent"?"重新出题":"今日题单");
    if(role==="parent"){
      await page.click(selector);
      await page.waitForSelector(".practice-dialog[open] .practice-writing");
      assert.equal(await page.$(".practice-dialog .practice-daily-reward"),null);
    }
  }
  items[0]=sample;
  console.log("Practice generation retry UI OK");
  items.push(...Array.from({length:12},(_,i)=>({...items[0],id:(10000000+i)+"-1111-4111-8111-111111111111",
    date:"2026-12-01",status:i<6?"ready":"graded"})));
  for(const width of [320,390,1024]){
    await page.setViewport({width,height:844,isMobile:width<600,hasTouch:width<600});
    await page.goto(origin+"/?studyDate="+date);
    await page.locator("button::-p-text(15分钟小练习)").click();
    const prev=".practice-pages button:first-child",next=".practice-pages button:last-child";
    const checkPage=async (n,total,count)=>page.waitForFunction((n,total,count)=>
      document.querySelector(".practice-pages span")?.textContent===n+" / "+total&&
      document.querySelectorAll(".practice-history-row").length===count,{},n,total,count);
    await checkPage(1,3,6);
    assert.ok(await page.$eval(prev,b=>b.disabled));
    await page.click(next);
    await checkPage(2,3,6);
    await page.waitForFunction(()=>document.querySelector(".practice-list-title").getBoundingClientRect().top>=-1);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.click(".practice-history-row");
    await page.waitForSelector(".practice-dialog[open]");
    assert.match(await page.$eval("#practice-detail-title",el=>el.textContent),/10000005/);
    await page.click('[aria-label="关闭小练习"]');
    await checkPage(2,3,6);
    await page.click(next);
    await checkPage(3,3,1);
    assert.ok(await page.$eval(next,b=>b.disabled));
    await page.click(prev);
    await checkPage(2,3,6);
    await page.click(".practice-list-title button");
    await checkPage(1,2,6);
    await page.click(next);
    await checkPage(2,2,1);
    await page.click(".practice-expired-toggle input");
    await checkPage(1,3,6);
    await page.click(next);
    await checkPage(2,3,6);
    await page.waitForSelector(".practice-history-row[data-status=expired]");
    await page.click(".practice-expired-toggle input");
    await checkPage(1,3,6);
    console.log("Practice pagination OK",width);
  }
  items.splice(2);
  await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
  await page.goto(origin+"/?studyDate="+date);
  await page.locator("button::-p-text(15分钟小练习)").click();
  const add=async (numbers,camera=true,scan=false)=>page.evaluate(async(ns,camera,scan)=>{
    const input=document.querySelector(scan?'.practice-launch input[aria-label="选择答卷照片"]':".practice-upload input"+(camera?"[capture]":":not([capture])"));
    const transfer=new DataTransfer();
    for(const n of ns) {
      const canvas=document.createElement("canvas");
      canvas.width=360;canvas.height=460;
      const ctx=canvas.getContext("2d");
      ctx.fillStyle="white";ctx.fillRect(0,0,360,460);
      ctx.fillStyle="black";ctx.font="bold 32px sans-serif";ctx.fillText("Page "+n,48,90);
      const blob=await new Promise(done=>canvas.toBlob(done,"image/jpeg"));
      transfer.items.add(new File([blob],"page-"+n+".jpg",{type:blob.type}));
    }
    input.files=transfer.files;
    input.dispatchEvent(new Event("change",{bubbles:true}));
  },numbers,camera,scan);
  const picker=await page.waitForSelector(".practice-launch > button:first-child");
  await picker.click();
  await page.waitForSelector(".practice-subjects");
  await add([8,9],false,true);
  await page.waitForSelector(".xb-scan-upload select",{visible:true,timeout:15000});
  assert.equal(await page.$(".practice-subjects"),null);
  await picker.click();
  await page.waitForSelector(".practice-subjects");
  await (await page.waitForSelector("button::-p-text(继续交卷)",{visible:true})).click();
  await page.waitForFunction(()=>document.querySelectorAll(".xb-scan-upload img").length===2);
  await page.click(".xb-scan-upload > button.secondary");
  await picker.click();
  await (await page.waitForSelector("button::-p-text(今日题单)",{visible:true})).click();
  await page.waitForSelector(".practice-upload");
  const count=async n=>page.waitForFunction(n=>document.querySelectorAll(".practice-upload .practice-photo-grid img").length===n,n===0?{}:{timeout:9000},n);
  await add([1]);await count(1);
  await add([1]);await page.waitForSelector(".practice-upload [role=alert]");await count(1);
  await add([2]);await count(2);
  await add([3,4],false);await page.waitForSelector(".practice-upload [role=alert]");await count(2);
  await add([3],false);await count(3);
  assert.ok(!await page.$(".practice-upload input"));
  await page.click('[aria-label="移除新选第2张"]');await count(2);
  await page.click('[aria-label="移除新选第2张"]');await count(1);
  await page.click(".practice-upload > .primary");
  await page.waitForSelector('[aria-label="移除已交第1张"]');
  assert.deepEqual(posted[0].photos.map(p=>p.name),["page-1.jpg"]);
  await add([2]);await count(2);
  assert.ok(await page.$eval(".practice-upload > .primary",button=>button.disabled));
  items[0].status="graded";
  items[0].result={scopeComplete:false,answers:[]};
  await page.waitForSelector(".practice-upload > .primary:enabled",{timeout:10000});
  await page.click(".practice-upload > .primary");
  await page.waitForSelector(".practice-upload [role=alert]");await count(2);
  await page.click(".practice-upload > .primary");
  await page.waitForSelector('[aria-label="移除已交第2张"]');
  assert.equal(posted.length,3);
  assert.deepEqual(posted[1],posted[2]);
  assert.deepEqual(posted[2].keep,["saved-1-0"]);
  assert.deepEqual(posted[2].photos.map(p=>p.name),["page-2.jpg"]);
  await page.click('[aria-label="移除已交第1张"]');await count(1);
  await (await page.waitForSelector("button::-p-text(恢复旧页)")).click();await count(2);
  items[0].status="graded";
  items[0].rewarded=2;
  items[0].rewardSettled=true;
  items[0].result={scopeComplete:true,answers:[]};
  await page.waitForSelector(".practice-reopen",{timeout:10000});
  await page.click(".practice-reopen");await count(2);
  await add([3]);await count(3);
  await page.click(".practice-upload > .primary");
  await page.waitForSelector('[aria-label="移除已交第3张"]');
  assert.equal(posted.length,4);
  assert.deepEqual(posted[3].keep,["saved-1-0","saved-3-0"]);
  assert.deepEqual(posted[3].photos.map(p=>p.name),["page-3.jpg"]);
  await page.click('[aria-label="关闭小练习"]');
  items[0].status="graded";
  items[0].result={scopeComplete:true,answers:[{verdict:"correct"},{verdict:"wrong"},{verdict:"uncertain"}]};
  await page.waitForFunction(()=>document.querySelector(".practice-history-row")?.textContent.includes("1 题待确认"),{timeout:10000});
  const info=await page.$eval(".practice-history-row",el=>el.textContent);
  for(const text of ["答对 1 题","1 题需订正","1 题待确认","待核对","+2"])assert.ok(info.includes(text));
  console.log("Practice camera, gallery, append, remove and completed resubmission OK");

} finally {
  await browser.close();
  server.close();
}
