// UI acceptance with invented records only. No real photos, credentials or model calls.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
const { chromium, webkit } = await import(pathToFileURL(process.env.SMOKE_PLAYWRIGHT_PACKAGE).href);
const base = process.env.SMOKE_BASE_URL, output = process.env.SMOKE_OUTPUT_DIR;
assert.ok(base?.endsWith(":3443")); await mkdir(output, { recursive: true });
const engine = process.env.SMOKE_BROWSER === "webkit" ? webkit : chromium;
const browser = await engine.launch({ headless: true, args: engine === chromium ? ["--no-sandbox"] : [] });
try {
  const page = await browser.newPage({ colorScheme:process.env.SMOKE_COLOR_SCHEME || 'light', viewport: { width: 390, height: 670 }, isMobile: true, hasTouch: true, ignoreHTTPSErrors: true });
  let pending = false, failed = false, photos = 0, child = false, quotaPaused = false, partial = false; const errors = []; page.on("pageerror", e => errors.push(e.message));
  const counts = { passedWithNote: 1, correct: 2, wrong: 1, blank: 1, uncertain: 1, feedback: 1 };
  const summary = () => ({ ...counts, enabled: true, pages: 1, finished: pending || failed ? 0 : 1, pending: pending ? 1 : 0, failed: failed ? 1 : 0, incomplete: partial ? 1 : 0, tasks: { "synthetic-task": { ...counts, pending: pending ? 1 : 0, failed: failed ? 1 : 0, incomplete: 0 } } });
  const q = (verdict, i) => ({ id: "synthetic-question-" + i, label: `第${i}题`, sourcePartLabels: [], kind: verdict === "feedback" ? "subjective" : "objective", question: i === 2 ? "2+3等于多少？" : "一道人造的模拟练习题", studentAnswer: i === 2 ? "6" : "模拟作答", expectedAnswer: i === 2 ? "5" : "模拟参考答案", verdict, confidence: verdict === "uncertain" ? "low" : "high", explanation: verdict === "uncertain" ? "两次解答没有取得一致，未直接判错。" : "先算2加2等于4，再加1得到5。", knowledgePoints: ["整数加法"], cause: "计算错误", causeExplanation: "从这次作答看，可能在相加时多算了1，不能据此断定是粗心。", nextStep: "用小棒分两步相加，再检查总数。", evidence: [{ fileId: "synthetic-page", page: 1, excerpt: "模拟作答" }], verification: verdict === "uncertain" ? "uncertain" : verdict === "feedback" ? "subjective" : "agreed" });
  const questions = ["correct", "wrong", "blank", "uncertain", "feedback"].map((s, i) => q(s, i + 1));
  questions.push({ ...q("passedWithNote", 7), explanation: "两次核对的内容分别是整词和单字。" });
  questions[1].explanation += " 图片编号（synthetic-page），第2题。";
  const legacyLabels = [
    ["四、8", "第4大题 · 第8小题"],
    ["七、3", "第7大题 · 第3小题"],
    ["三、选择题第6题", "第3大题 · 第6小题 · 选择题"],
    ["四、 短语翻译 第4题 Translate the following paragraph", "第4大题 · 第4小题 · 短语翻译"],
    ["句型第2句 An example question", "第2句 · 句型"],
    ["没有题号的旧题", "题号未识别"],
  ];
  const longStem = "Translate the following practice question into your own words. Then check the example and write down your answer.";
  const fullAssignment = "模拟课外拓展习题（单词和课文默写之外的部分）";
  let selectedDate = "", blankVisible = true, extraWrong = false, many = false;
  const currentQuestions = () => [...questions.filter(q => blankVisible || q.verdict !== "blank"), ...(extraWrong ? [q("wrong", 6)] : []), ...(many ? Array.from({length:15},(_,i)=>q("correct",i+20)) : [])];
  let reviewPreview, signatureCase = false;
  await page.route("**/assistant-api/**", async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    const json = data => route.fulfill({ contentType: "application/json", body: JSON.stringify(data) });
    if (path.endsWith("/chat")) {
      const body = route.request().postDataJSON();
      assert.equal(body.gradingTopic.batchId, "synthetic-run");
      assert.equal(body.gradingTopic.pageId, "synthetic-page");
      assert.equal(body.studyDate, selectedDate);
      assert.equal(body.reviewPhotos, true);
      return json({id:"synthetic-chat", answer:"已收到这页的问题。"});
    }
    if (path.endsWith("/practice/exams")) return json({items:[],total:0,stage:{grade:4,semester:1}});
    if (path.endsWith("/reading/state")) return json(null);
    if (path.endsWith("/status")) return json({ authenticated: true, available: true, speech: true, accounts: true, viewer: { id: "11111111-1111-4111-8111-111111111111", name: "模拟成员", username: "synthetic", role: child ? "child" : "admin" } });
    if (path.endsWith("/memories")) return json({ items: [] });
    if (path.endsWith("/homework-context")) return json({ date: url.searchParams.get("date"), revision: 1, availableDates: [selectedDate], hasMaterials: true, pending: false, status: "processed", note: "", taskCount: 1, entries: [], familyNotes: [], uncertainties: [] });
    if (path.endsWith("/learning/state")) {
      const date = url.searchParams.get("date"); selectedDate = date;
      return json({ date, status: "processed", pending: false, note: "模拟资料", dates: [date], quota: { calls: 1, limit: 60 }, grading: summary(), writtenCompletionEnabled: true, uploads: [{ id: "synthetic-upload", date, kind: "memo", status: "processed", createdAt: "", subjects: ["数学"], note: "", aiMs: 0, issues: [], files: [{ id: "synthetic-file", name: "synthetic.png", size: 1, stored: true, pages: [] }] }], report: { date, memoId: "synthetic-upload", updatedAt: "", familyNotes: [], unclassified: [], unassigned: [], uncertainties: [], tasks: [{ id: "synthetic-task", title: "数学练习", subject: "数学", requirement: "完成模拟练习第12页", format: "written", memoEvidence: [], evidence: [], coverage: "complete", missing: [], reviewActivity: null, writtenCompletion: { version: "written-v2", status: "done", reason: "均有模拟作答", parts: [] } }] } });
    }
    if (signatureCase && path.endsWith("/learning/grading")) {
      const signature = {...q("feedback",8),label:"家长签名",question:"请家长在本页签名。",studentAnswer:"模拟签名",expectedAnswer:"",explanation:"",knowledgePoints:[]};
      return json({summary:{...summary(),feedback:1,wrong:0},batches:[{id:"signature-run",title:"模拟作业",subject:"语文",status:"done",primaryPageId:"synthetic-page",
        reviewVersions:{[signature.id]:"c".repeat(64)},result:{version:"grading-v2",scopeComplete:true,note:"",questions:[signature]}}]});
    }
    if (path.endsWith("/learning/grading")) return json({ summary: summary(), batches: [{ id: "synthetic-run", title: "数学练习", subject: "数学", attempts: failed ? 3 : 1, interrupted: failed && !child ? { questions:[q("uncertain",1)], calls:[1,2,3].map(attempt=>({attempt,phase:"verification",status:"failed",reason:"模拟解析失败"})) } : undefined, retryAllowed: failed, failure: failed ? { code: "INVALID_ENVELOPE", stage: "verification", failedAt: "2026-11-21T14:58:51.833Z", source: "runtime", reason: "AI返回的内容未能正常解析，没能读到可用的批改回复。", nextStep: "原件已保存，不用重新上传。可以请家长重试。" } : null, status: pending ? "queued" : failed ? "failed" : "done", note: pending && quotaPaused ? "今天的AI额度已用完，批改会在明天继续，原件已保存。" : failed ? "批改未完成，原件保留。" : "", primaryPageId: "synthetic-page", reviewVersions: {"synthetic-question-4":"b".repeat(64)}, readings: { "synthetic-question-4": ["verification","focusOne","focusTwo"].map((stage,i)=>({stage,studentAnswer:i===0?"甲":"乙",expectedAnswer:"乙",confidence:i===1?"medium":"high",verdict:"correct",explanation:"模拟观察记录"})) }, result: pending || failed ? null : { version: "grading-v1", scopeComplete: !partial, note: "", questions: currentQuestions() } }, { id: "synthetic-english", title: "英语练习", subject: "英语", status: "done", note: "", primaryPageId: "synthetic-english-page", result: { version: "grading-v1", scopeComplete: true, note: "", questions: [q("correct", 7)] } }] });
    if (path.endsWith("/learning/mistakes")) {
      const subject = url.searchParams.get("subject");
      const offset = Number(url.searchParams.get("offset"));
      const limit = Number(url.searchParams.get("limit"));
      assert.equal(limit, 10);
      const total = url.searchParams.has("knowledge") ? 2 : subject === "英语" ? 0 : subject === "数学" ? 1 : 301;
      const items = Array.from({ length: Math.min(limit, total - offset) }, (_, index) => {
        const number = url.searchParams.get("sort") === "oldest" ? total + 1 - offset - index : offset + index + 2;
        const sample = legacyLabels[number - 4];
        const question = number === 2 ? questions[1] : q("wrong", number);
        if (sample) Object.assign(question, { label: sample[0], question: longStem });
        return { id: "synthetic-mistake-" + number, date: selectedDate, lastDate: selectedDate, subject: "数学",
          title: "已上传作业", provenance: { kind: "assignment", title: fullAssignment }, pageId: "synthetic-page",
          occurrences: 1, question };
      });
      return json({ total, items, options:{knowledge:["四则运算与运算律","数与分数","阅读与表达"], form:["填空题","计算题"],cause:["计算错误"],stage:["4年级上学期"],source:["作业","考试"]},
        analysis:{wrong:2,sources:1,known:3,partial:0,unknown:0,wrongRate:67,retestCorrect:0,retestKnown:0,focus:[],trends:[]} });
    }
    if (path.endsWith("/learning/grading/review")) {
      const payload = route.request().postDataJSON();
      assert.equal(payload.questionId,signatureCase ? "synthetic-question-8" : "synthetic-question-4");
      if (signatureCase) { assert.equal(payload.review.verdict,"record"); assert.equal(payload.review.correction,""); }
      assert.equal(payload.review.evidence,"模拟核对依据");
      reviewPreview={...payload.review,id:"synthetic-review",label:"第4题",applied:false};
      return json(reviewPreview);
    }
    if (path.endsWith("/learning/grading/confirm")) {
      assert.equal(route.request().postDataJSON().id,reviewPreview.id);
      return json({...reviewPreview,applied:true});
    }
    if (path.endsWith("/learning/grading/retry-page")) { assert.deepEqual(route.request().postDataJSON(),{date:selectedDate,runId:"synthetic-run"}); failed = false; pending = true; return json({ queued: 1 }); }
    if (path.includes("/learning/pages/")) { photos++; return route.fulfill({ contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jA5sAAAAASUVORK5CYII=", "base64") }); }
    throw new Error("Unexpected simulated endpoint: " + path);
  });
  await page.goto(base, { waitUntil: "networkidle" });
  const dateBadge = page.locator(".study-heading-date");
  const dateInput = dateBadge.getByLabel("作业日期", { exact: true });
  const startingDate = await dateInput.inputValue();
  for (const [day, weekday, width] of [["2026-11-24", "周二", 320], ["2026-11-29", "周日", 390], ["2027-01-01", "周五", 1280]]) {
    await page.setViewportSize({ width, height: 670 });
    await dateInput.fill(day);
    await dateBadge.getByText(weekday, { exact: true }).waitFor();
    const fits = await dateBadge.evaluate(el => {
      const badge = el.getBoundingClientRect();
      const text = el.querySelector("time").getBoundingClientRect();
      return badge.width === 128 && badge.height === 44 && text.left >= badge.left && text.right <= badge.right && text.top >= badge.top && text.bottom <= badge.bottom;
    });
    assert.ok(fits, "The complete date and weekday fit inside the shared header badge");
  }
  await dateInput.fill(startingDate);
  await page.setViewportSize({ width: 390, height: 670 });
  await page.getByRole("button", { name: "查看批改", exact: true }).click();
  const homeBack = page.getByRole("button", { name: "返回首页", exact: true });
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({width, height: 670});
    await homeBack.locator(".back-link-label > svg[aria-hidden=true]").waitFor();
    assert.equal(await dateInput.inputValue(),startingDate);
    assert.equal(await dateBadge.locator("time").getAttribute("datetime"),startingDate);
    assert.match(await dateBadge.locator("time small").innerText(),/^周[日一二三四五六]$/);
    assert.equal((await dateInput.boundingBox()).height,44);
    assert.equal((await dateBadge.boundingBox()).width,128);
    const backBox = await homeBack.boundingBox();
    const dateBox = await page.locator(".hw-details-heading .hw-date").boundingBox();
    assert.ok(backBox.height >= 44 && backBox.x + backBox.width <= dateBox.x);
    assert.ok(backBox.y < dateBox.y + dateBox.height && dateBox.y < backBox.y + backBox.height);
  }
  await page.setViewportSize({width: 390, height: 670});
  const panel = page.getByRole("region", { name: "批改结果", exact: true });
  const rows = panel.locator(".grade-result-row");
  const detail = page.getByRole("dialog",{name:"批改详情"});
  const categoryButton = label => panel.getByRole("group", {name:"按批改结果筛选"}).getByRole("button",{name:new RegExp("^" + label + " ")});
  const more = panel.getByRole("button",{name:"更多",exact:true});
  async function reveal(label) {
    const button = categoryButton(label);
    if (!await button.isVisible()) await more.click();
    await button.waitFor();
    return button;
  }
  const all = panel.getByRole("button",{name:"全部题目",exact:true});
  await rows.first().waitFor();
  assert.equal(await rows.count(),4);
  assert.equal(await panel.locator(".grade-question").count(),0);
  assert.equal(photos,0);
  const uncertain = rows.filter({hasText:"第4题"});
  await uncertain.click();
  await detail.getByText("3 轮均判为正确 · 查看记录").click();
  await detail.getByText("AI 读到：甲 · 正确 · 把握高",{exact:true}).waitFor();
  // Keep the same question open across successive background refreshes.
  for (let refresh = 0; refresh < 3; refresh++) {
    const response = page.waitForResponse(r => new URL(r.url()).pathname.endsWith("/learning/grading"));
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("xiaobu:homework-updated")));
    await (await response).finished();
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    assert.equal(await detail.locator(".grade-question").count(), 1);
    assert.equal(await detail.locator(".grade-reading").count(), 1);
    assert.equal(await detail.locator(".grade-rounds[open]").count(), 1);
  }
  await detail.getByRole("button",{name:"家长核对",exact:true}).click();
  await detail.getByLabel("核对依据").fill("模拟核对依据");
  await detail.getByRole("button",{name:"原题照片",exact:true}).click();
  await detail.getByRole("img").scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector(".grade-detail-dialog img")?.naturalWidth>0);
  await detail.getByRole("button",{name:"家长核对",exact:true}).click();
  assert.equal(await detail.getByLabel("核对依据").inputValue(),"模拟核对依据");
  await detail.getByRole("radio",{name:"错误",exact:true}).check();
  await detail.getByRole("button",{name:"预览更正"}).click();
  await detail.getByRole("button",{name:"确认更正这道题"}).click();
  await detail.getByText("已更正",{exact:true}).waitFor();
  await detail.getByRole("button",{name:"批改依据",exact:true}).click();
  await detail.getByRole("button",{name:"和小步聊这题"}).click();
  await page.getByRole("button",{name:"关闭小助手"}).click();
  await detail.getByRole("button",{name:"下一条"}).click();
  await detail.getByRole("heading",{name:"第5题"}).waitFor();
  await detail.getByRole("button",{name:"返回列表"}).locator(".back-link-label > svg[aria-hidden=true]").waitFor();
  await detail.getByRole("button",{name:"返回列表"}).click();
  await detail.waitFor({state:"hidden"});
  await page.waitForFunction(()=>document.activeElement?.classList.contains("grade-result-row"));
  await all.click();
  assert.equal(await rows.count(),7);
  assert.equal(await panel.locator(".grade-assignment .grade-result-row").count(),7);
  assert.equal(await panel.locator(".grade-assignment > h4").count(),2);
  const firstGroup=panel.locator(".grade-assignment").first();
  await firstGroup.locator("h4").scrollIntoViewIfNeeded();
  const headingBox=await firstGroup.locator("h4").boundingBox(),secondBox=await rows.nth(1).boundingBox();
  await page.screenshot({path:output+"/grading-group-example.png",clip:{x:headingBox.x,y:headingBox.y,width:headingBox.width,height:secondBox.y+secondBox.height-headingBox.y}});
  for (const [label, count] of [["通过但存疑",1],["正确",2],["错误",1],["未作答",1],["未确认",1],["点评",1]]) {
    await (await reveal(label)).click();
    assert.equal(await rows.count(),count);
    assert.ok((await rows.locator(".grade-row-status").allTextContents()).every(text=>text===label));
    assert.equal(await panel.locator(".grade-list-group").count(),label==="正确"?2:1);
  }
  await (await reveal("点评")).click();
  assert.equal(await all.getAttribute("aria-pressed"),"true");
  await (await reveal("未批改")).click();
  await panel.getByText("暂无未批改的页面。").waitFor();
  partial = true;
  await rows.getByText("部分已批",{exact:true}).waitFor();
  assert.equal(await rows.count(),1);
  partial = false; blankVisible = false; counts.blank=0;
  await (await reveal("未作答")).click();
  await panel.getByText("暂无未作答的题目。").waitFor();
  await (await reveal("错误")).click();
  extraWrong=true; counts.wrong=2;
  await panel.getByText("只看错误 · 2题").waitFor();
  assert.equal(await rows.count(),2);
  await (await reveal("正确")).focus(); await page.keyboard.press("Enter");
  assert.equal(await categoryButton("正确").getAttribute("aria-pressed"),"true");
  many=true; counts.correct+=15;
  await all.click();
  await panel.getByText("全部题目 · 22题").waitFor();
  assert.equal(await rows.count(),10);
  await panel.getByRole("button",{name:"下一页",exact:true}).click();
  const firstOnPage = await rows.first().innerText();
  await rows.first().click();
  await page.keyboard.press("Escape");
  await detail.waitFor({state:"hidden"});
  assert.equal(await rows.first().innerText(),firstOnPage);
  await panel.getByRole("navigation",{name:"批改结果翻页"}).getByText("2 / 3").waitFor();
  await (await reveal("错误")).click();
  many=false; counts.correct-=15;
  for (const width of [320,390,768,1280]) {
    await page.setViewportSize({width,height:800});
    await page.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth,null,{timeout:4000}).catch(async error=>{
      console.error("Overflow after resize", width, await panel.locator(".grade-filter-bar").evaluate(el=>({
        viewport:innerWidth, page:document.documentElement.scrollWidth, bar:el.clientWidth,
        items:[...el.children].map(child=>[child.textContent, Math.round(child.getBoundingClientRect().width)])
      })));
      throw error;
    });
    const bar = panel.getByRole("group",{name:"按批改结果筛选"});
    assert.ok((await bar.boundingBox()).height <= 62);
    for (const button of await bar.getByRole("button").all()) assert.ok((await button.boundingBox()).height >= 44);
    assert.ok(await bar.evaluate(el=>el.scrollWidth<=el.clientWidth),"No horizontal filter scrolling");
    if (width <= 390) {
      await more.click();
      const dropdown = bar.getByRole("group",{name:"更多筛选"});
      const hiddenButtons = dropdown.getByRole("button");
      assert.ok(await hiddenButtons.count() >= 2);
      const first = await hiddenButtons.nth(0).boundingBox(), second = await hiddenButtons.nth(1).boundingBox();
      assert.ok(second.y >= first.y + first.height - 1);
      assert.equal(await dropdown.getByRole("button",{pressed:true}).count(),0);
      const color = await categoryButton("错误").locator(".grade-filter-pill").evaluate(el=>getComputedStyle(el).backgroundColor);
      const correctColor = await categoryButton("正确").locator(".grade-filter-pill").evaluate(el=>getComputedStyle(el).backgroundColor);
      assert.notEqual(color,correctColor);
      await page.screenshot({path:output + `/grading-more-${width}.png`});
      await page.keyboard.press("Escape");
      assert.equal(await more.getAttribute("aria-expanded"),"false");
      await more.click();
      await panel.getByRole("heading",{name:"批改结果",exact:true}).click();
      await dropdown.waitFor({state:"hidden"});
    }
    if (width===1280) assert.equal(await more.count(),0);
    const rowBox = await rows.first().boundingBox();
    assert.ok(rowBox.height>=44 && rowBox.height<=85);
    await panel.screenshot({path:output + `/grading-${width}.png`});
    await rows.first().click();
    assert.ok(await detail.evaluate(el=>el.scrollWidth<=el.clientWidth));
    await detail.getByRole("button",{name:"返回列表"}).click();
  }
  await page.setViewportSize({width:390,height:670});
  await dateInput.fill('2026-11-21');
  await dateBadge.getByText('周六',{exact:true}).waitFor();
  await panel.getByRole('button',{name:'先看需要留意的题',pressed:true}).waitFor();
  const nav=page.getByRole("navigation",{name:"学习资料导航"});
  const navMore=nav.getByRole("button",{name:"更多",exact:true});
  for(const width of [320,390,480,1280]){
    await page.setViewportSize({width,height:670});
    if(width<=480){
      await navMore.click();
      const menu=nav.getByRole("group",{name:"更多课业页签"});
      await menu.getByRole("button",{name:"课程资料库",exact:true}).waitFor();
      const refresh=nav.getByRole("button",{name:"刷新作业状态",exact:true});
      assert.equal(await menu.getByRole("button",{name:"刷新作业状态",exact:true}).count(),0);
      assert.ok(await refresh.isVisible());
      const refreshBox=await refresh.boundingBox(), moreBox=await navMore.boundingBox();
      assert.ok(refreshBox.x>=moreBox.x+moreBox.width-1);
      if(width===390){
        await nav.scrollIntoViewIfNeeded();
        const t=await nav.boundingBox(),m=await menu.boundingBox();
        await page.screenshot({path:output+"/homework-nav-more.png",clip:{x:t.x,y:t.y,width:t.width,height:m.y+m.height-t.y+4}});
      }
      await page.keyboard.press("Escape");
      await menu.waitFor({state:"hidden"});
      const rect=await nav.boundingBox();
      assert.ok(rect.height<60 && rect.x+rect.width<=width);
    }else{
      await navMore.waitFor({state:"hidden"});
      await nav.getByRole("button",{name:"课程资料库",exact:true}).waitFor();
    }
  }
  await page.setViewportSize({width:390,height:670});
  const mistakesTab=nav.getByRole("button",{name:"错题本",exact:true});
  if(!await mistakesTab.isVisible())await navMore.click();
  await mistakesTab.click();
  const book = page.getByRole("region", { name: "错题本", exact: true });
  const advanced = book.getByRole("button",{name:/^更多筛选/});
  const filtersDialog = page.getByRole("dialog",{name:"筛选错题"});
  await advanced.click();
  for (const width of [320,390,1280]) {
    await page.setViewportSize({width,height:670});
    const box=await filtersDialog.boundingBox();
    assert.ok(box.x >= 0 && box.x+box.width <= width && box.y >= 0 && box.y+box.height <= 670);
  }
  await page.setViewportSize({width:390,height:670});
  await filtersDialog.getByRole("button",{name:"数与分数",exact:true}).click();
  await filtersDialog.screenshot({path:output+"/mistake-filter-dialog.png"});
  await filtersDialog.getByRole("button",{name:"关闭筛选"}).click();
  assert.equal(await advanced.innerText(),"更多筛选");
  await advanced.click();
  assert.equal(await filtersDialog.getByRole("button",{name:"数与分数"}).getAttribute("aria-pressed"),"false");
  await filtersDialog.getByRole("button",{name:"数与分数"}).click();
  await filtersDialog.getByRole("button",{name:"日期范围"}).click();
  assert.equal((await filtersDialog.getByLabel("开始日期").boundingBox()).height,40);
  await filtersDialog.getByLabel("开始日期").fill("2026-11-01");
  await filtersDialog.getByRole("button",{name:/应用筛选/}).click();
  await book.getByRole("heading",{name:"我的错题本 · 2题",exact:true}).waitFor();
  await book.getByText(/知识分类 · 数与分数.*2026-11-01/).waitFor();
  await book.getByRole("button",{name:"清除",exact:true}).click();
  await book.getByRole("heading",{name:"我的错题本 · 301题",exact:true}).waitFor();
  const mistakeDetail=page.getByRole("dialog",{name:"错题详情"});
  const toolbar=book.getByRole("group",{name:"错题筛选与排序"});
  const sort=toolbar.getByRole("combobox",{name:/^排序/});
  const subject=toolbar.getByRole("combobox",{name:/^科目/});
  async function pick(trigger,label) {
    await trigger.click();
    await toolbar.getByRole("option",{name:label,exact:true}).click();
    await toolbar.getByRole("listbox").waitFor({state:"hidden"});
  }
  const toggle = number => book.getByRole("button", { name: new RegExp(`^第${number}题 `) });
  await toggle(2).waitFor();
  assert.equal(await book.locator(".mistake-entry").count(), 10);
  assert.equal(await book.locator(".grade-question").count(), 0);
  assert.equal(await book.getByText("第1／31页", { exact: true }).count(), 1);
  const titles = book.locator(".mistake-summary strong");
  assert.deepEqual((await titles.allTextContents()).slice(2, 8), legacyLabels.map(([, title]) => title));
  const stem = book.locator(".mistake-stem-preview").nth(5);
  assert.equal(await stem.textContent(), longStem);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({width, height: 670});
    for (const trigger of await toolbar.getByRole("combobox").all()) {
      await trigger.click();
      const menu=toolbar.getByRole("listbox");
      const styles=await menu.evaluate(el=>{
        const chip=el.parentElement.querySelector(".mistake-filter-chip span");
        const rect=el.getBoundingClientRect();
        return {
          sameFont:getComputedStyle(chip).fontSize===getComputedStyle(el.querySelector("[role=option]")).fontSize,
          sameTint:getComputedStyle(chip).backgroundColor===getComputedStyle(el.querySelector(".mistake-option-pill")).backgroundColor,
          fits:rect.left>=0 && rect.right<=innerWidth
        };
      });
      assert.ok(styles.sameFont && styles.sameTint && styles.fits,JSON.stringify(styles));
      assert.equal(await menu.getByRole("option",{selected:true}).count(),1);
      if(width===390 && (await trigger.getAttribute("aria-label")).startsWith("科目")){
        await trigger.scrollIntoViewIfNeeded();
        const t=await toolbar.boundingBox(),m=await menu.boundingBox();
        await page.screenshot({path:output+"/mistake-open-menu.png",clip:{x:t.x,y:t.y,width:t.width,height:m.y+m.height-t.y+4}});
      }
      await page.keyboard.press("Escape");
      await menu.waitFor({state:"hidden"});
    }
    const boxes=await Promise.all((await toolbar.getByRole("combobox").all()).map(el=>el.boundingBox()));
    assert.equal(boxes.length,3);
    const chips=await toolbar.locator(".mistake-filter-chip > span").evaluateAll(spans=>spans.map(span=>{
      const {width,height,right}=span.getBoundingClientRect();
      return {width,height,right,viewport:innerWidth};
    }));
    assert.equal(chips.length,3);
    assert.ok(chips.every(chip=>chip.height<=32 && chip.width<=100 && chip.right<=chip.viewport));
    assert.ok(boxes.every(b=>b.height>=44 && Math.abs(b.y-boxes[0].y)<2));
    const directionBox=await toolbar.getByRole("button").boundingBox();
    assert.ok(directionBox.height>=44 && Math.abs(directionBox.y-boxes[0].y)<2 && directionBox.x+directionBox.width<=width);
    const layout = await stem.evaluate(element => ({
      overflow: document.documentElement.scrollWidth > innerWidth,
      fits: element.getBoundingClientRect().right < innerWidth,
      ellipsis: getComputedStyle(element).textOverflow === "ellipsis",
      clipped: element.scrollWidth > element.clientWidth,
    }));
    assert.ok(!layout.overflow && layout.fits && layout.ellipsis && (width > 390 || layout.clipped), JSON.stringify(layout));
  }
  await page.setViewportSize({width: 390, height: 670});
  await toolbar.evaluate(el=>el.style.maxWidth="165px");
  const moreSort=toolbar.getByRole("button",{name:"更多",exact:true});
  await moreSort.click();
  await toolbar.getByRole("button",{name:"次数 · 从少到多",exact:true}).click();
  await moreSort.click();
  await toolbar.getByRole("button",{name:"次数 · 从少到多",pressed:true}).waitFor();
  await toolbar.getByRole("button",{name:"日期 · 最新优先",exact:true}).click();
  await toolbar.evaluate(el=>el.style.removeProperty("max-width"));
  await moreSort.waitFor({state:"hidden"});
  await page.screenshot({path: output + "/mistake-title-summary-mobile.png", fullPage: true});
  await book.getByRole("button", { name: /^第4大题 · 第8小题/ }).click();
  await mistakeDetail.getByRole("heading",{name:"第4大题 · 第8小题",exact:true}).waitFor();
  assert.equal(await mistakeDetail.locator(".grade-stem").textContent(),longStem);
  await mistakeDetail.getByRole("button",{name:"上一条"}).click();
  await mistakeDetail.getByRole("heading",{name:"第3题",exact:true}).waitFor();
  await mistakeDetail.getByRole("button",{name:"返回列表"}).click();
  const direction=toolbar.getByRole("button",{name:/切换为/});
  await direction.click();
  await toggle(302).waitFor();
  await book.getByRole("button",{name:"下一页",exact:true}).click();
  await toggle(292).click();
  await page.keyboard.press("Escape");
  await mistakeDetail.waitFor({state:"hidden"});
  assert.equal(await direction.getAttribute("aria-label"),"升序，切换为降序");
  await book.getByText("第2／31页").waitFor();
  const leastRequest=page.waitForRequest(req=>new URL(req.url()).searchParams.get("sort")==="leastFrequent");
  await sort.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await leastRequest;
  const frequentRequest=page.waitForRequest(req=>new URL(req.url()).searchParams.get("sort")==="frequent");
  await direction.click();
  await frequentRequest;
  await pick(sort,"收录日期");
  await toggle(2).waitFor();
  await book.getByRole("button", { name: "下一页", exact: true }).click();
  await toggle(12).waitFor();
  assert.equal(await book.locator(".mistake-entry").count(), 10);
  assert.equal(await book.locator(".grade-question").count(), 0);
  assert.equal(await toggle(2).count(), 0);
  await book.getByRole("button", { name: "上一页", exact: true }).click();
  await toggle(2).waitFor();
  await book.getByRole("button", { name: "下一页", exact: true }).click();
  await toggle(12).waitFor();
  await pick(subject,"数学");
  await toggle(2).click();
  await mistakeDetail.getByText("可能的错因 · 计算错误",{exact:true}).waitFor();
  await mistakeDetail.getByRole("button",{name:"返回列表"}).click();
  const sourceText = `来自作业 · ${fullAssignment}`;
  const row = book.locator(".mistake-scope").first();
  const editScope = row.getByRole("button", { name: /更改本题归属/ });
  await row.getByText(`作业 · ${fullAssignment}`, { exact: true }).waitFor();
  assert.ok(!(await book.innerText()).includes("已上传作业"));
  for (const width of [320, 390, 428]) {
    await page.setViewportSize({ width, height: 640 });
    const layout = await row.evaluate(el => {
      const badge = el.querySelector("button");
      const title = el.querySelector(".mistake-origin");
      const r = el.getBoundingClientRect(), b = badge.getBoundingClientRect(), t = title.getBoundingClientRect();
      return { rowHeight:r.height, hitHeight:b.height, centered:Math.abs((b.top+b.bottom)-(t.top+t.bottom))<1,
        singleLine:getComputedStyle(title).whiteSpace==="nowrap", ellipsis:getComputedStyle(title).textOverflow==="ellipsis",
        clipped:title.scrollWidth>title.clientWidth, pencil:!!badge.querySelector("svg"), overflow:document.documentElement.scrollWidth>innerWidth };
    });
    assert.ok(layout.rowHeight <= 45 && layout.hitHeight >= 44 && layout.centered && layout.singleLine && layout.ellipsis && layout.pencil && !layout.overflow, JSON.stringify(layout));
    if (width === 320) assert.ok(layout.clipped, "Long assignment names fit by truncating at narrow width");
  }
  await editScope.tap();
  const scopeDialog = page.getByRole("dialog", { name: "更改本题归属", exact: true });
  await scopeDialog.getByText(sourceText, { exact: true }).waitFor();
  await scopeDialog.getByRole("button", { name: "取消", exact: true }).tap();
  await scopeDialog.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 390, height: 670 });
  await toggle(2).click();
  await mistakeDetail.getByRole("button", { name: "原题照片", exact: true }).click(); await mistakeDetail.locator("img").waitFor();
  await mistakeDetail.locator("img").scrollIntoViewIfNeeded();await page.waitForFunction(()=>document.querySelector('.mistake-book img')?.naturalWidth>0||document.querySelector('.grade-photo img')?.naturalWidth>0);
  assert.ok((await mistakeDetail.locator('img').getAttribute('src')).endsWith('?size=screen'));assert.ok((await mistakeDetail.getByRole('link',{name:'下载图片',exact:true}).getAttribute('href')).endsWith('?size=screen&download=1'));
  assert.ok(photos >= 1);
  const bigPhoto = mistakeDetail.getByRole('button', { name: '查看高清大图', exact: true });
  await bigPhoto.tap();
  const photoDialog = page.getByRole('dialog', { name: '照片预览', exact: true });
  await photoDialog.getByRole('img').waitFor();
  assert.ok((await photoDialog.getByRole('img').getAttribute('src')).endsWith('/synthetic-page'));
  await photoDialog.getByRole('button', { name: '关闭照片', exact: true }).tap();
  await photoDialog.waitFor({ state: 'hidden' });
  assert.ok(await bigPhoto.evaluate(button => document.activeElement === button));
  await mistakeDetail.getByRole("button",{name:"返回列表"}).click();
  await page.screenshot({ path: output + "/mistake-book-mobile.png", fullPage: true });
  await pick(subject,"英语");
  await book.getByText("这个分类暂时没有已核验的错题。", { exact: true }).waitFor();
  await pick(subject,"数学");
  await toggle(2).click();
  await mistakeDetail.getByRole("button", { name: "和小步聊这题", exact: true }).click();
  await page.locator("#assistant-question").waitFor();
  assert.equal(await page.locator("#assistant-question").inputValue(), "");
  await page.getByRole("button", {name:"帮我看看这里有没有认错"}).waitFor();
  await page.getByRole("button", { name: "关闭小助手", exact: true }).click();
  await mistakeDetail.getByRole("button",{name:"返回列表"}).click();
  failed = true; await page.getByRole("button", { name: "返回首页", exact: true }).click();
  await page.getByRole("button", { name: "查看未完成原因", exact: true }).click();
  const ungraded = categoryButton("未批改");
  await rows.getByText("批改未完成",{exact:true}).waitFor();
  assert.equal(await ungraded.getAttribute("aria-pressed"),"true");
  await (await reveal("正确")).click();
  assert.equal(await rows.count(),1);
  await (await reveal("未批改")).click(); await (await reveal("未批改")).click();
  assert.equal(await all.getAttribute("aria-pressed"),"true");
  await (await reveal("未批改")).click(); await rows.first().click();
  const failures = detail.getByRole("region",{name:"本页批改情况"});
  await failures.getByText("AI返回的内容未能正常解析，没能读到可用的批改回复。",{exact:true}).waitFor();
  assert.match(await failures.innerText(),/独立复核时中断 · 已尝试 3 次/);
  await failures.getByText("查看已保存的初批 · 1 题（待复核）").click();
  await failures.getByText("第1题 · 初判无法判定").waitFor();
  await failures.getByText("查看各次尝试").click();
  for (const attempt of [1,2,3]) await failures.getByText(`第 ${attempt} 次 · 独立复核 · 失败`).waitFor();
  await failures.getByRole("button",{name:"和小步聊这页"}).click();
  assert.equal(await page.getByLabel("想问小步的问题").inputValue(),"");
  await page.getByRole("button",{name:"帮我看看这页原图"}).click();
  await page.getByText("已收到这页的问题。",{exact:true}).waitFor();
  await page.getByRole("button",{name:"关闭小助手"}).click();
  await failures.getByRole("button",{name:"查看原题照片"}).click();
  await failures.locator("img").waitFor();
  await failures.getByRole("button",{name:"重试这页批改"}).click();
  await failures.getByRole("heading",{name:"等待批改"}).waitFor();
  quotaPaused=true;
  await failures.getByText("今天的AI额度已用完，批改会在明天继续，原件已保存。",{exact:true}).waitFor();
  child=true; failed=true; pending=false;
  await page.goto(base,{waitUntil:"networkidle"});
  await page.getByRole("button",{name:"查看未完成原因",exact:true}).click();
  await rows.first().click();
  assert.equal(await failures.getByRole("button",{name:"重试这页批改"}).count(),0);
  await failures.getByText("原图已保存，家长可以重试这一页。").waitFor();
  await failures.getByRole("button",{name:"和小步聊这页"}).click();
  await page.getByRole("button",{name:"这页批改到哪一步了？"}).waitFor();
  await page.getByRole("button",{name:"关闭小助手"}).click();
  child=false; failed=false; signatureCase=true;
  await page.goto(base,{waitUntil:"networkidle"});
  await page.getByRole("button",{name:"查看批改",exact:true}).click();
  await all.click();
  await rows.getByText("签名记录",{exact:true}).click();
  await detail.getByRole("button",{name:"家长核对",exact:true}).click();
  assert.equal(await detail.getByRole("radio").count(),0);
  await detail.getByLabel("卷面签名及日期").fill("新签名，模拟日期");
  await detail.getByLabel("核对依据").fill("模拟核对依据");
  await detail.getByRole("button",{name:"预览更正"}).click();
  await detail.getByText("确认后更新签名记录。").waitFor();
  await detail.getByRole("button",{name:"确认更正签名"}).click();
  await detail.getByText("签名记录已更新。").waitFor();
  assert.doesNotMatch(await detail.innerText(),/入错题本|原答错误/);
  assert.deepEqual(errors, []);
  console.log("GRADING_UI_OK=true daily-progress,category-buttons,zero-category,poll-preserves-filter,keyboard,date-reset,failed-reason-home-entry,per-page-cause-attempt-stage,ungraded-filter-and-reset,child-no-retry,all-verdicts,wrong-book,compact-one-line-source,scope-badge-edit,full-title-in-editor,cause,next-step,subject-filter,lazy-private-photo,assistant-prefill,retry,mobile-and-desktop");
} finally { await browser.close(); }
