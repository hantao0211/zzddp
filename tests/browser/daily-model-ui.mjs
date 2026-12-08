// Isolated administrator flow with synthetic settings. No live AI requests.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const {chromium,webkit}=await import(pathToFileURL(process.env.SMOKE_PLAYWRIGHT_PACKAGE).href);
const base=new URL(process.env.SMOKE_BASE_URL);assert.equal(base.hostname,'127.0.0.1');
for(const engine of [chromium,webkit]){
 const browser=await engine.launch();try{
  for(const width of [320,390,1024]){
   const page=await browser.newPage({viewport:{width,height:844},hasTouch:true,ignoreHTTPSErrors:true});
   const viewer={id:'synthetic-parent',name:'模拟家长',role:'admin'},errors=[];page.on('pageerror',e=>errors.push(e.message));
   let policy={dailyModel:'deepseek-flash',reviewModel:'gpt-6.1-terra',monthlyUsd:3,dailyQuestions:0,retryFailedTasks:true},fail=false,writes=[];
   await page.route('**/assistant-api/**',async route=>{
    const p=new URL(route.request().url()).pathname;
    const overview=()=>({viewer,days:[],memories:[],knowledge:{rules:[],corrections:[],history:[]},limits:{chat:100,asr:30,tts:40},usage:{chat:0,asr:0,tts:0},features:{},modelRouting:{budgetFallbackModel:"deepseek-flash",policy,usedUsd:0,today:0,configured:true,recent:[]}});
    if(p.endsWith('/model-policy')){
     const draft=route.request().postDataJSON();writes.push(draft);
     if(fail)return route.fulfill({status:409,json:{error:'日常模型样图验证未通过，原设置已保留。'}});
     policy=draft;return route.fulfill({json:overview().modelRouting});
    }
    return route.fulfill({json:p.endsWith('/status')?{authenticated:true,viewer}:p.endsWith('/overview')?overview():{items:[]}});
   });
   await page.goto(new URL('/admin/',base).href);await page.getByRole('button',{name:'家庭设置',exact:true}).click();
   await page.getByRole('note').filter({hasText:'预算不足时自动接替：DeepSeek · deepseek-flash'}).waitFor();
   await page.getByText(/预算不足（含设为 0）时，日常任务、复核和中断复测自动使用 DeepSeek/).waitFor();
   const provider=page.getByLabel('日常服务商'),save=page.getByRole('button',{name:'保存模型设置'});assert.equal(await provider.inputValue(),'deepseek');
   await page.getByLabel('日常模型 · DeepSeek').fill('deepseek-custom');await provider.selectOption('openai');
   const model=page.getByLabel('日常模型 · OpenAI');assert.equal(await model.inputValue(),'gpt-6.1-terra');await model.selectOption('gpt-6.1-sol');
   assert.ok(await page.getByLabel('复核模型 · OpenAI').isEnabled());await page.getByLabel('复核模型 · OpenAI').selectOption('gpt-6.1-sol');await page.getByText(/这不属于跨模型验证/).waitFor();await page.getByLabel('复核模型 · OpenAI').selectOption('gpt-6-luna');assert.ok(await page.getByRole('checkbox',{name:/DeepSeek 调用中断/}).isDisabled());
   await page.getByRole('note').filter({hasText:'OpenAI 负责日常任务'}).waitFor();
   await provider.selectOption('deepseek');assert.equal(await page.getByLabel('日常模型 · DeepSeek').inputValue(),'deepseek-custom');await provider.selectOption('openai');assert.equal(await model.inputValue(),'gpt-6.1-sol');
   fail=true;await save.click();await page.getByRole('status').filter({hasText:'原设置已保留'}).waitFor();assert.equal(policy.dailyModel,'deepseek-flash');
   fail=false;await save.click();await page.getByRole('status').filter({hasText:'模型设置已保存'}).waitFor();assert.equal(policy.dailyProvider,'openai');assert.equal(policy.dailyModel,'gpt-6.1-sol');assert.equal(policy.reviewModel,'gpt-6-luna');assert.equal(policy.dailyQuestions,0);
   assert.equal(writes.length,2);await page.reload();await page.getByRole('button',{name:'家庭设置',exact:true}).click();assert.equal(await provider.inputValue(),'openai');assert.equal(await model.inputValue(),'gpt-6.1-sol');assert.equal(await page.getByLabel('复核模型 · OpenAI').inputValue(),'gpt-6-luna');
   const reviewer=page.getByLabel('复核服务商');assert.equal(await reviewer.inputValue(),'openai');await reviewer.selectOption('deepseek');
   await page.getByLabel('复核模型 · DeepSeek').fill('deepseek-review-test');await page.getByLabel('每日自动复核上限（次）').fill('1');await save.click();await page.getByRole('status').filter({hasText:'模型设置已保存'}).waitFor();
   assert.equal(policy.dailyProvider,'openai');assert.equal(policy.reviewProvider,'deepseek');assert.equal(policy.reviewModel,'deepseek-review-test');
   await page.reload();await page.getByRole('button',{name:'家庭设置',exact:true}).click();assert.equal(await reviewer.inputValue(),'deepseek');assert.equal(await page.getByLabel('复核模型 · DeepSeek').inputValue(),'deepseek-review-test');
   await reviewer.selectOption('openai');assert.equal(await page.getByLabel('复核模型 · OpenAI').inputValue(),'gpt-6-luna');await reviewer.selectOption('deepseek');assert.equal(await page.getByLabel('复核模型 · DeepSeek').inputValue(),'deepseek-review-test');
   await provider.selectOption('deepseek');const fallback=page.getByLabel('中断复测模型 · OpenAI');assert.equal(await fallback.inputValue(),'gpt-6-luna');await fallback.selectOption('gpt-6.1-terra');await save.click();await page.getByRole('status').filter({hasText:'模型设置已保存'}).waitFor();assert.equal(policy.retryModel,'gpt-6.1-terra');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));assert.deepEqual(errors,[]);
   if(process.env.SMOKE_OUTPUT_DIR&&width===390)await provider.locator('..').locator('..').screenshot({path:process.env.SMOKE_OUTPUT_DIR+'/'+engine.name()+'-daily-model.png'});
   await page.close();
  }
  console.log(engine.name(),'provider/model switching, retained drafts, failed save, persistence, budget labels and widths passed');
 }finally{await browser.close();}
}
