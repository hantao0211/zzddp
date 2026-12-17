// Real HTTP flow against an isolated synthetic family; no child data or paid AI.
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(process.env.SMOKE_PLAYWRIGHT_PACKAGE).href);
const base=process.env.SMOKE_BASE_URL,output=process.env.SMOKE_OUTPUT_DIR,directory=process.env.READING_QA_DIRECTORY;
assert.ok(base.endsWith(':3443'));assert.ok(directory.endsWith('/xiaobu-reading-qa'));await mkdir(output,{recursive:true});
const password='Synthetic-reading-2026',setupCode=(await readFile(directory+'/parent-setup-code','utf8')).trim();
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--host-resolver-rules=MAP 192.0.2.10 127.0.0.1','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']});
try{
 const context=await browser.newContext({viewport:{width:390,height:844},permissions:['microphone']}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.goto(base+'/reading/',{waitUntil:'networkidle'});
 async function api(path,method='GET',body){return page.evaluate(async({path,method,body})=>{const r=await fetch('/assistant-api/'+path,{method,credentials:'same-origin',...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});return{status:r.status,data:await r.json()};},{path,method,body});}
 assert.equal((await api('parent-setup','POST',{setupCode,username:'qa-admin',name:'模拟家长',password})).status,200);
 for(const role of ['child','parent'])assert.equal((await api('admin/accounts','POST',{username:'qa-'+role,name:'模拟'+role,role,password})).status,200);
 await page.goto(base+'/reading/?view=manage',{waitUntil:'networkidle'});
 const rewardNav=page.getByRole('navigation',{name:'阅读与奖励导航'});
 await page.getByRole('heading',{name:'成长小结 · 阅读分钟成就'}).waitFor();
 assert.equal(await page.getByLabel('每日打卡奖励（个小脚步）',{exact:true}).count(),0);
 assert.equal(await page.getByLabel('每多少页奖励1个小脚步').count(),0);
 async function selectRewardTab(name){
   const button=rewardNav.getByRole('button',{name,exact:true});
   if(!await button.isVisible())await rewardNav.getByRole('button',{name:'更多',exact:true}).click();
   await button.click();
 }
 const goals=page.getByRole('group',{name:'阅读目标与奖励'});
 const week=await goals.getByLabel('每周累计有效阅读（分钟）',{exact:true}).boundingBox();
 const points=await goals.getByLabel('每周奖励（个小脚步）',{exact:true}).boundingBox();
 const month=await goals.getByLabel('每月累计有效阅读（分钟）',{exact:true}).boundingBox();
 assert.ok(week&&points&&month);
 assert.ok(Math.abs(week.y-points.y)<2&&week.x+week.width<=points.x);
 assert.ok(month.y-week.y>=week.height&&month.y-week.y<70);
 await selectRewardTab('阅读奖励');
 await page.getByLabel('每多少页奖励1个小脚步').waitFor();
 for(const title of ['打卡与连续阅读','阅读赠送加速卡','阅读补卡规则']) await page.getByRole('heading',{name:title,exact:true}).waitFor();
 assert.equal(await page.getByLabel('累计有效阅读（分钟）').count(),0);
 assert.equal(await page.getByLabel('每天首份（个小脚步）').count(),0);
 await page.getByLabel('每日打卡奖励（个小脚步）',{exact:true}).fill('3');await page.getByRole('button',{name:'保存规则',exact:true}).click();await page.getByText('阅读奖励规则已保存。',{exact:true}).waitFor();
 await selectRewardTab('商品兑换');await page.getByText('上架新商品',{exact:true}).click();await page.getByLabel('商品名称',{exact:true}).fill('模拟亲子活动');await page.getByLabel('所需小脚步',{exact:true}).fill('3');await page.getByRole('button',{name:'确认约定并上架',exact:true}).click();await page.getByText('新一期已上架，价格和期限已约定。',{exact:true}).waitFor();
 await api('session','DELETE');assert.equal((await api('session','POST',{username:'qa-child',password})).status,200);await page.reload({waitUntil:'networkidle'});
 assert.equal(await page.getByRole('button',{name:'家长设置',exact:true}).count(),0);
 await page.getByRole('button',{name:'添加第一本书',exact:true}).click();const dialog=page.locator('.reading-dialog');await dialog.getByText('自动查书名或ISBN（选填）',{exact:true}).click();await dialog.getByLabel('书名或ISBN',{exact:true}).fill('模拟阅读书');await dialog.getByRole('button',{name:'查找',exact:true}).click();await dialog.locator('.reading-search-results button').first().click();await dialog.getByRole('button',{name:'加入我的书架',exact:true}).click();await dialog.waitFor({state:'hidden'});
 await page.locator('.reading-entry-trigger').click();
 await page.getByLabel('开始页',{exact:true}).fill('1');await page.getByLabel('结束页',{exact:true}).fill('5');await page.getByLabel('时长（分钟）',{exact:true}).fill('9');await page.getByRole('button',{name:'开始阅读计时',exact:true}).click();await page.reload({waitUntil:'networkidle'});await page.locator('.reading-entry-trigger').click();await page.getByRole('button',{name:'结束计时并计入',exact:true}).waitFor();await page.getByRole('button',{name:'结束计时并计入',exact:true}).click();
 await page.getByLabel('开始页',{exact:true}).fill('1');await page.getByLabel('结束页',{exact:true}).fill('5');await page.getByLabel('时长（分钟）',{exact:true}).fill('10');
 await page.getByRole('button',{name:'说一说（最多30秒）',exact:true}).click();await page.getByRole('button',{name:'结束录音',exact:true}).waitFor();await page.waitForTimeout(1100);await page.getByRole('button',{name:'结束录音',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#reading-summary').value.includes('主动向朋友求助'));
 await page.getByRole('button',{name:'完成阅读打卡',exact:true}).click();await page.locator('.reading-save-receipt').waitFor();await page.getByRole('button',{name:'返回手帐',exact:true}).click();await page.locator('.reading-feedback').first().waitFor();await page.getByText('内容准确性暂未核对',{exact:true}).first().waitFor();
 let state=(await api('reading/state')).data;assert.equal(state.growth.balance,3);assert.equal(state.stats.minutes,10);assert.equal(state.stats.currentStreak,1);assert.equal(state.books[0].uniquePages,5);const logId=state.logs[0].id;
 await page.getByRole('button',{name:'修改记录',exact:true}).first().click();await page.getByLabel('时长（分钟）',{exact:true}).fill('12');await page.getByText('添加章节、感想或阅读依据（选填）',{exact:true}).click();await page.getByLabel('相关原文',{exact:true}).fill('主人公遇到困难后主动向朋友求助，大家一起解决了问题。');
 const jpeg=Buffer.from(await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=200;canvas.height=100;const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,200,100);ctx.fillStyle='black';ctx.fillText('Synthetic reading evidence',10,40);return canvas.toDataURL('image/jpeg').split(',')[1];}),'base64');await page.locator('input[type=file]').setInputFiles({name:'synthetic-page.jpg',mimeType:'image/jpeg',buffer:jpeg});await page.getByText('synthetic-page.jpg',{exact:false}).waitFor();await page.getByRole('button',{name:'保存修改',exact:true}).click();await page.locator('.reading-save-receipt').waitFor();await page.getByRole('button',{name:'返回手帐',exact:true}).click();await page.getByText('已对照提供的片段',{exact:true}).first().waitFor();assert.equal(await page.locator('.reading-extras[open]').count(),0);await page.getByText('今天已打卡',{exact:true}).waitFor();
 state=(await api('reading/state')).data;assert.equal(state.growth.balance,3);assert.equal(state.stats.minutes,12);assert.equal(state.logs[0].id,logId);assert.ok(state.logs[0].imageId);
 for(const width of [320,390,768,1280]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Reading page must fit');assert.equal(await page.getByRole('button',{name:'小助手',exact:true}).count(),1);await page.screenshot({path:output+`/reading-${width}.png`,fullPage:true});}
 await page.getByRole('button',{name:'和小步聊这次阅读',exact:true}).first().click();await page.locator('#assistant-question').waitFor();await page.getByRole('button',{name:'发送问题',exact:true}).click();await page.getByText('我们就聊这次阅读。你已经说清楚了发生的事情，可以再说说你最喜欢哪个细节。',{exact:true}).waitFor();await page.getByText('已关联这次阅读',{exact:true}).waitFor();await page.getByRole('button',{name:'关闭小助手',exact:true}).click();
 await page.getByRole('button',{name:'成长与奖励',exact:true}).click();await page.getByRole('button',{name:'申请兑换',exact:true}).click();await page.locator('dialog[open]').getByRole('button',{name:'确认申请兑换',exact:true}).click();await page.getByText('兑换申请已提交，等待家长确认。',{exact:true}).waitFor();state=(await api('reading/state')).data;assert.equal(state.growth.balance,0);assert.equal(state.redemptions[0].status,'pending');assert.equal((await api('reading/rules','PATCH',{dailyPoints:99,backfillCounts:true,milestones:[]})).status,403);
 for(const width of [320,390,768,1280]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Growth page must fit');await page.screenshot({path:output+`/growth-${width}.png`,fullPage:true});}
 await api('session','DELETE');assert.equal((await api('session','POST',{username:'qa-parent',password})).status,200);await page.goto(base+'/reading/?view=manage',{waitUntil:'networkidle'});await selectRewardTab('商品兑换');await page.getByRole('button',{name:'取消并返还',exact:true}).click();await page.getByText('已返还 3 个小脚步。',{exact:true}).waitFor();assert.equal((await api('reading/state')).data.growth.balance,3);
 const reward=(await api('reading/state')).data.rewards[0];const req=await api('reading/redemptions','POST',{id:crypto.randomUUID(),rewardId:reward.id,revision:reward.revision});assert.equal(req.status,200);await page.reload({waitUntil:'networkidle'});await page.getByRole('button',{name:'同意兑换',exact:true}).click();await page.getByRole('button',{name:'标记已兑现',exact:true}).click();await page.getByText(/已兑现/).first().waitFor();
 for(const width of [320,390,768,1280]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Parent controls must fit');await page.screenshot({path:output+`/reading-parent-${width}.png`,fullPage:true});}

 // Child UX: submit, withdraw and see a compassionate parent response without losing currency.
 await api('session','DELETE');assert.equal((await api('session','POST',{username:'qa-child',password})).status,200);await page.goto(base+'/reading/?view=mall',{waitUntil:'networkidle'});
 assert.ok(await page.getByRole('button',{name:'我要许愿',exact:true}).isVisible());
 assert.ok(await page.locator('.reading-points .lucide-footprints').count());
 assert.equal(await page.locator('.reading-growth-details[open]').count(),0);
 assert.equal(await page.locator('body').innerText().then(t=>t.includes('积分')),false);
 await page.getByRole('button',{name:'我要许愿',exact:true}).click();let wishDialog=page.locator('.reading-wish-dialog');await wishDialog.getByLabel('我的心愿',{exact:true}).fill('模拟家庭观星');await wishDialog.getByLabel('想说的话（选填）',{exact:true}).fill('想在周末一起找星座');
 for(const width of [320,390,768,1280]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Wish form must fit');const b=await wishDialog.boundingBox();assert.ok(b.x>=0&&b.x+b.width<=width+1);await page.screenshot({path:output+`/wish-form-${width}.png`,fullPage:true});}
 await wishDialog.getByRole('button',{name:'送给家长',exact:true}).click();await wishDialog.waitFor({state:'hidden'});await page.getByText('等家长看看',{exact:true}).waitFor();state=(await api('reading/state')).data;const wishId=state.wishes[0].id;assert.equal(state.growth.balance,0);assert.equal(state.rewards.length,1);
 // A second wish is withdrawn by the child and cannot later be approved.
 await page.getByRole('button',{name:'我要许愿',exact:true}).click();wishDialog=page.locator('.reading-wish-dialog');await wishDialog.getByLabel('我的心愿',{exact:true}).fill('模拟先撤回的心愿');await wishDialog.getByRole('button',{name:'送给家长',exact:true}).click();await wishDialog.waitFor({state:'hidden'});await page.locator('.reading-wish-row').filter({has:page.getByRole('heading',{name:'模拟先撤回的心愿',exact:true})}).getByRole('button',{name:'撤回心愿',exact:true}).click();assert.equal((await api('reading/state')).data.wishes.find(w=>w.title==='模拟先撤回的心愿').status,'withdrawn');await page.getByText('其他心愿 · 1个',{exact:true}).click();await page.getByText('已撤回',{exact:true}).waitFor();await page.getByText('其他心愿 · 1个',{exact:true}).click();
 // A third wish is deferred; the parent must give the child an explanation.
 await page.getByRole('button',{name:'我要许愿',exact:true}).click();wishDialog=page.locator('.reading-wish-dialog');await wishDialog.getByLabel('我的心愿',{exact:true}).fill('模拟远途旅行');await wishDialog.getByRole('button',{name:'送给家长',exact:true}).click();await wishDialog.waitFor({state:'hidden'});
 assert.equal((await api('reading/wishes/'+wishId,'PATCH',{status:'approved',title:'伪造定价',cost:1})).status,403);
 await api('session','DELETE');assert.equal((await api('session','POST',{username:'qa-parent',password})).status,200);await page.goto(base+'/reading/?view=manage',{waitUntil:'networkidle'});await selectRewardTab('审批心愿');await page.getByText('2个等你看看',{exact:true}).waitFor();
 const wishRow=page.locator('.reading-wish-row').filter({has:page.getByRole('heading',{name:'模拟家庭观星',exact:true})});await wishRow.getByRole('button',{name:'看看心愿',exact:true}).click();wishDialog=page.locator('.reading-wish-dialog');await wishDialog.getByLabel('商城奖励名称',{exact:true}).fill('模拟周末观星夜');await wishDialog.getByLabel('兑换需要几个小脚步',{exact:true}).fill('3');await wishDialog.getByLabel('给孩子的话',{exact:true}).fill('等天气晴朗，我们一起去公园。');
 for(const width of [320,390,768,1280]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Wish approval must fit');await page.screenshot({path:output+`/wish-approval-${width}.png`,fullPage:true});}
 await wishDialog.getByRole('button',{name:'通过并加入商城',exact:true}).click();await wishDialog.waitFor({state:'hidden'});state=(await api('reading/state')).data;const approvedWish=state.wishes.find(w=>w.id===wishId);assert.equal(approvedWish.status,'approved');assert.equal(state.rewards.length,2);assert.equal(state.growth.balance,0);
 await page.locator('.reading-wish-row').filter({has:page.getByRole('heading',{name:'模拟远途旅行',exact:true})}).getByRole('button',{name:'看看心愿',exact:true}).click();wishDialog=page.locator('.reading-wish-dialog');await wishDialog.getByRole('button',{name:'这次先等等',exact:true}).click();await wishDialog.getByRole('alert').waitFor();await wishDialog.getByLabel('给孩子的话',{exact:true}).fill('这个月没有长假，我们先去附近野餐好吗？');await wishDialog.getByRole('button',{name:'这次先等等',exact:true}).click();await wishDialog.waitFor({state:'hidden'});
 // Earn via the normal reading flow, then redeem the wish-created reward.
 await api('reading/rules','PATCH',{dailyPoints:3,backfillCounts:true,milestones:[]});await api('session','DELETE');assert.equal((await api('session','POST',{username:'qa-child',password})).status,200);await page.goto(base+'/reading/?view=mall',{waitUntil:'networkidle'});await page.getByText('家长有话说',{exact:true}).waitFor();await page.getByText('家长说：这个月没有长假，我们先去附近野餐好吗？',{exact:true}).waitFor();await page.locator('.reading-rewards article').filter({has:page.getByRole('heading',{name:'模拟周末观星夜',exact:true})}).getByRole('button',{name:'查看模拟周末观星夜详情',exact:true}).waitFor();
 state=(await api('reading/state')).data;const yesterday=new Date(Date.parse(state.today+'T00:00:00Z')-86400000).toISOString().slice(0,10);assert.equal((await api('reading/logs','POST',{id:crypto.randomUUID(),version:0,bookId:state.books[0].id,date:yesterday,startPage:6,endPage:7,minutes:5,summary:'今天读到人物遇到困难后主动向朋友求助。'})).data.pointsAdded,3);await page.reload({waitUntil:'networkidle'});
 const mallReward=page.locator('.reading-rewards article').filter({has:page.getByRole('heading',{name:'模拟周末观星夜',exact:true})});assert.ok(await mallReward.locator('.lucide-footprints').count());await mallReward.getByRole('button',{name:'查看模拟周末观星夜详情',exact:true}).click();await page.locator('dialog[open]').getByRole('button',{name:'确认申请兑换',exact:true}).click();await page.getByText('兑换申请已提交，等待家长确认。',{exact:true}).waitFor();state=(await api('reading/state')).data;assert.equal(state.growth.balance,0);assert.equal(state.redemptions[0].rewardTitle,'模拟周末观星夜');
 for(const width of [320,390,768,1280]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Wish growth state must fit');await page.screenshot({path:output+`/wishes-${width}.png`,fullPage:true});}
 console.log('WISHES_UI_OK=true child-submit,withdraw,parent-approval,deferred-explanation,automatic-mall-listing,currency-icons,child-permissions,normal-earning-and-redemption,phone-tablet-desktop');
 assert.deepEqual(errors,[]);console.log('READING_UI_OK=true book-lookup,version-selection,checkin,timer-restoration,voice,private-photo,async-review,source-boundary,edit-no-extra-points,reading-assistant,streak-points,redemption,refund,approval,fulfillment,child-permissions,phone-tablet-desktop');await context.close();
}finally{await browser.close();}
