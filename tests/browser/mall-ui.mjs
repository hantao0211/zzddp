// Run after practice-ui against the SAME isolated synthetic family, never live state.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const {chromium,webkit}=await import(pathToFileURL(process.env.SMOKE_PLAYWRIGHT_PACKAGE).href),base=process.env.SMOKE_BASE_URL,output=process.env.SMOKE_OUTPUT_DIR;
assert.equal(base,'https://127.0.0.1:3443');await mkdir(output,{recursive:true});const engine=process.env.SMOKE_BROWSER==='webkit'?webkit:chromium,browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]}),errors=[],password='Synthetic-practice-2026';
async function api(page,path,method='GET',body){return page.evaluate(async({path,method,body})=>{const r=await fetch('/assistant-api/'+path,{method,credentials:'same-origin',...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});return{status:r.status,data:await r.json()};},{path,method,body});}
async function context(name){const state=output+(name==='qa-admin'?'/parent-state.json':'/child-state.json');const c=await browser.newContext({...(existsSync(state)?{storageState:state}:{}),viewport:{width:390,height:844},isMobile:true,hasTouch:true,ignoreHTTPSErrors:true}),p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>void d.accept());await p.goto(base,{waitUntil:'networkidle'});if(!(await api(p,'status')).data.authenticated)assert.equal((await api(p,'session','POST',{username:name,password})).status,200);await p.evaluate(()=>window.dispatchEvent(new Event('xiaobu:session-changed')));return[c,p];}
try{const[pc,parent]=await context('qa-admin');assert.equal((await api(parent,'reading/economy/setup','POST',{})).status,200);const day=(await api(parent,'reading/state')).data.today;for(const key of ['badminton','english-class']){const existing=(await api(parent,'reading/state')).data.activities.claims.some(v=>v.key===key&&v.status==='approved'&&v.date===day);if(!existing)assert.equal((await api(parent,'reading/activities','POST',{id:crypto.randomUUID(),key,date:day})).status,200);}
 const[cc,child]=await context('qa-child');await child.evaluate(()=>window.dispatchEvent(new Event('xiaobu:session-changed')));assert.equal(await child.getByText('故事时间',{exact:true}).count(),0);assert.equal(await child.getByRole('navigation',{name:'底部学习导航'}).locator('a,button').count(),4);assert.equal(await child.getByRole('navigation',{name:'底部学习导航'}).getByRole('button',{name:'小助手',exact:true}).count(),0);await child.getByRole('button',{name:'问问小步',exact:true}).tap();await child.locator('#assistant-question').fill('模拟商城聊天草稿');await child.getByRole('button',{name:'关闭小助手',exact:true}).tap();
 await child.getByRole('link',{name:'心愿商城',exact:true}).tap();await child.getByRole('heading',{name:'我的心愿商城',exact:true}).waitFor();const grid=child.locator('.mall-grid');await grid.locator('article').first().waitFor();
 const moviePrice=grid.getByRole('button',{name:'查看一起看电影详情'}).locator('.mall-price');
 assert.equal(await moviePrice.textContent(),'消耗×10');
 const shoppingPrice=grid.getByRole('button',{name:'查看日常购物卡详情'}).locator('.mall-price');
 assert.equal(await shoppingPrice.textContent(),'每2元×1');
 await grid.getByRole('button',{name:'查看日常购物卡详情'}).tap();
 const shoppingDialog=child.getByRole('dialog',{name:'兑换 · 日常购物卡'});
 for(const colorScheme of ['dark','light']){
   await child.emulateMedia({colorScheme});
   const colors=await shoppingDialog.evaluate(dialog=>{
     const rgb=el=>getComputedStyle(el).backgroundColor.match(/[\d.]+/g).map(Number);
     return {title:rgb(dialog.querySelector(':scope > header')),paper:rgb(dialog)};
   });
   assert.equal(colors.title[3]??1,1,'The sticky title bar must be opaque');
   assert.ok(colors.title.slice(0,3).every((channel,i)=>channel<colors.paper[i]),colorScheme+' title should be darker than the paper');
 }
 const currentTerms=shoppingDialog.locator('.exchange-contract');
 for(const text of [/申请截止/,/天内使用/,/每月额度/,/分次购买/]){
   assert.ok(await currentTerms.getByText(text).first().isVisible());
 }
 const rows=currentTerms.locator('dl.reward-facts').first();
 assert.deepEqual((await rows.locator('dt').allTextContents()).slice(0,3),['兑换频率','申请截止','使用期限']);
 assert.match(await rows.locator('dd').nth(1).innerText(),/^\d{4}\/\d{1,2}\/\d{1,2}$/);
 for(const width of [320,375,390,430]){
   await child.setViewportSize({width,height:844});
   const actions=await shoppingDialog.locator('.exchange-actions > button').evaluateAll(buttons=>buttons.map(button=>{
     const box=button.getBoundingClientRect();
     const text=document.createRange();
     text.selectNodeContents(button.lastChild);
     return {top:box.top,height:box.height,lines:text.getClientRects().length};
   }));
   assert.equal(actions.length,2);
   assert.equal(actions[0].top,actions[1].top);
   assert.ok(actions.every(action=>action.height>=44&&action.lines===1));
 }
 await child.setViewportSize({width:390,height:844});
 const amountField=shoppingDialog.getByRole('spinbutton');
 const apply=shoppingDialog.getByRole('button',{name:'确认申请兑换'});
 await amountField.fill('9');
 const before=await apply.boundingBox();
 for(const value of ['99','101','','9']){
   await amountField.fill(value);
   assert.deepEqual(await apply.boundingBox(),before);
 }
 await shoppingDialog.getByRole('button',{name:'关闭兑换'}).tap();
 for(const scheme of ['light','dark']){await child.emulateMedia({colorScheme:scheme});for(const width of [320,390,768,1280]){await child.setViewportSize({width,height:900});assert.ok(await child.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));const cards=await grid.locator('article').evaluateAll(nodes=>nodes.slice(0,2).map(n=>({x:n.getBoundingClientRect().x,y:n.getBoundingClientRect().y,w:n.getBoundingClientRect().width})));assert.ok(Math.abs(cards[0].y-cards[1].y)<2,'two products share a mobile row');assert.ok(cards[1].x>cards[0].x);await child.screenshot({path:output+`/mall-${scheme}-${width}.png`,fullPage:true});}}
 await child.setViewportSize({width:390,height:844});await child.getByRole('button',{name:'商城使用教程',exact:true}).tap();let help=child.locator('.study-tutorial');await help.locator('img').evaluate(i=>i.decode());await help.getByRole('button',{name:'下一页',exact:true}).tap();await help.locator('img').evaluate(i=>i.decode());await child.keyboard.press('Escape');
 await child.getByRole('button',{name:'查看一起看电影详情',exact:true}).tap();let detail=child.getByRole('dialog',{name:'兑换 · 一起看电影',exact:true});await detail.getByText(/每月限1次/).waitFor();await detail.getByRole('button',{name:'确认申请兑换',exact:true}).tap();await detail.waitFor({state:'hidden'});let state=(await api(child,'reading/state')).data;const request=state.redemptions.find(r=>r.rewardTitle==='一起看电影'),old=state.rewards.find(r=>r.title==='一起看电影');assert.equal(request.cost,10);
 await grid.getByText('本月名额已用完',{exact:true}).waitFor();
 await child.getByRole('button',{name:'查看一起看电影详情',exact:true}).tap();
 await detail.getByRole('status').filter({hasText:'本月名额已用完'}).waitFor();
 const historyButton=detail.getByRole('button',{name:'查看约定与更正记录',exact:true});
 assert.equal(await historyButton.evaluate(b=>getComputedStyle(b).backgroundColor),'rgb(128, 86, 108)');
 assert.ok((await historyButton.boundingBox()).height>=44);
 assert.equal(await detail.getByRole('status').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');

 const exchangeButton=detail.getByRole('button',{name:'确认申请兑换',exact:true});
 assert.ok(await exchangeButton.isVisible());
 assert.ok(await exchangeButton.isDisabled());
 assert.equal(await exchangeButton.getAttribute('aria-describedby'),await detail.getByRole('status').getAttribute('id'));
 await detail.getByRole('button',{name:'关闭兑换',exact:true}).tap();
 await parent.getByRole('link',{name:'心愿商城',exact:true}).tap();await parent.getByRole('heading',{name:'我的心愿商城',exact:true}).waitFor();await parent.getByRole('button',{name:'家长设置',exact:true}).tap();await parent.getByRole('navigation',{name:'阅读与奖励导航'}).getByRole('button',{name:'商品兑换'}).tap();const section=parent.locator('section.card').filter({has:parent.getByRole('heading',{name:'家庭商品与本期约定',exact:true})});await section.locator('.economy-row').filter({hasText:'一起看电影'}).getByRole('button',{name:'编辑商品约定',exact:true}).tap();await section.getByRole('textbox',{name:'奖励说明（选填）',exact:true}).fill('观影时间和家长商量。');await section.getByLabel('所需小脚步',{exact:true}).fill('8');await section.getByLabel('使用期限（天，家长同意后起算）',{exact:true}).fill('20');await section.getByLabel('更正原因（必填）',{exact:true}).fill('模拟：之前定价误填，已和孩子说明。');await section.getByRole('button',{name:'发布更正版本',exact:true}).tap();await parent.getByText('约定已保存，孩子可查看当前版本，旧兑换按原约定兑现。',{exact:true}).waitFor();state=(await api(parent,'reading/state')).data;const next=state.rewards.find(r=>r.id===old.id);assert.equal(next.description,"观影时间和家长商量。");assert.equal(state.redemptions.find(r=>r.id===request.id).description,old.description);assert.equal(next.cost,8);assert.equal(next.useDays,20);assert.equal(next.version,2);assert.equal(state.redemptions.find(r=>r.id===request.id).cost,10);assert.equal((await api(child,'reading/rewards/'+old.id,'PATCH',{})).status,403);
 await parent.getByRole('button',{name:'同意兑换',exact:true}).tap();await parent.getByText(/使用截止/).waitFor();state=(await api(parent,'reading/state')).data;const saved=state.redemptions.find(r=>r.id===request.id);assert.equal(saved.useDays,45);assert.ok(saved.useUntil);
 await child.bringToFront();await child.waitForFunction(()=>{const button=[...document.querySelectorAll('.mall-item')].find(n=>n.textContent.includes('一起看电影'));return button?.querySelector('.reading-token>span')?.textContent==='×8';});await child.getByRole('button',{name:'查看一起看电影详情',exact:true}).tap();detail=child.getByRole('dialog',{name:'兑换 · 一起看电影'});await detail.getByText(/之前定价误填/).waitFor();await detail.getByRole('button',{name:'查看约定与更正记录'}).tap();const history=child.getByRole('dialog',{name:'一起看电影 · 历期约定'});await history.getByText(/第2版/).waitFor();await history.getByRole('button',{name:'关闭历期约定'}).tap();assert.equal(await detail.count(),1);await detail.getByRole('button',{name:'关闭兑换'}).tap();
 await child.getByRole('button',{name:'课外阅读',exact:true}).tap();await child.getByRole('heading',{name:'我的阅读手帐'}).waitFor();await child.getByRole('button',{name:'问问小步',exact:true}).tap();assert.equal(await child.locator('#assistant-question').inputValue(),'模拟商城聊天草稿');await child.getByRole('button',{name:'关闭小助手',exact:true}).tap();await child.getByRole('button',{name:'成长与奖励',exact:true}).tap();await child.getByRole('heading',{name:'我的小脚步'}).waitFor();assert.equal(await child.locator('.mall-grid').count(),0);assert.equal(await child.getByText('故事时间',{exact:true}).count(),0);assert.deepEqual(errors,[]);await pc.close();await cc.close();console.log('MALL_UI_OK=true four-tabs,top-chat,draft-preserved,two-column-phone-cards,full-detail,tutorials,live-price-deadline-correction,visible-reason,old-redemption-contract,child-permissions,light-dark,320-390-768-1280');
}finally{await browser.close();}
