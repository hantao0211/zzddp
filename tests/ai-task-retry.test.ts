import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { ReviewPolicy } from "../src/server/ai/review-policy";
import { HomeworkStore } from "../src/server/homework/store";
import type { AIImage } from "../src/server/ai/provider";

const schema = z.object({ value: z.string() });
const photo: AIImage = {fileId:"synthetic",mimeType:"image/png",base64:"dGVzdA=="};
const meta = {page:"synthetic-page", part:2};

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(),"xiaobu-retry-"));
  const store = new HomeworkStore(dir, Date.now);
  t.after(() => { store.close(); rmSync(dir,{recursive:true,force:true}); });
  const calls = { counted:0, generated:0 };
  const replies = {
    primary: () => new Response("<html>"),
    secondary: () => Response.json({status:"completed",usage:{input_tokens:120, output_tokens:8},
      output:[{content:[{type:"output_text",text:JSON.stringify({value:"recovered"})}]}]})
  };
  const client = () => new ReviewPolicy(store,{provider:"deepseek",model:"daily",apiKey:"test"},{OPENAI_API_KEY:"test"},async (url,init) => {
    if (String(url).includes("deepseek.com")) return replies.primary();
    const body = JSON.parse(String(init?.body));
    assert.ok(body.input[0].content[0].text.includes("synthetic-page"));
    assert.equal(body.input[0].content[1].image_url,"data:image/png;base64,"+photo.base64);
    if (String(url).endsWith("/input_tokens")) { calls.counted++; return Response.json({input_tokens:120}); }
    assert.equal(String(url),"https://api.openai.com/v1/responses");
    assert.equal(body.store,false);
    calls.generated++; return replies.secondary();
  });
  const policy = client();
  async function enable(dailyQuestions=3,monthlyUsd=3) {
    store.db.prepare("INSERT OR REPLACE INTO model_policy(id,config) VALUES(1,?)")
      .run(JSON.stringify({...policy.policy,monthlyUsd,dailyQuestions,retryFailedTasks:true}));
  }
  return {store,client,policy,calls,replies,enable};
}

test("malformed DeepSeek check recovers on the same evidence once across concurrency and restart",async t=>{
  const f=setup(t); await f.enable(1);
  const run=(policy:ReviewPolicy,part=2)=>policy.dailyClient().run("verify_homework_grading",schema,{...meta,part},[photo]);
  assert.deepEqual(await Promise.all([run(f.policy),run(f.policy)]),[{value:"recovered"},{value:"recovered"}]);
  assert.deepEqual(await run(f.client()),{value:"recovered"});
  await assert.rejects(run(f.policy,3),{code:"AI_RECOVERY_FAILED",primaryCode:"INVALID_ENVELOPE"});
  assert.deepEqual(f.calls,{generated:1,counted:1});
  const usage=f.policy.overview();
  assert.equal(usage.today,1);
  assert.ok(usage.usedUsd>0 && usage.usedUsd<0.01);
  assert.equal(usage.recent[0].outcome,"已返回复测结果");
});

test("old settings, cancellation, exhausted budgets, successful primary and content limits do not generate retries",async t=>{
  const f=setup(t);
  const run=(signal?:AbortSignal)=>f.policy.dailyClient(signal).run("read_marked_exam",schema,meta,[photo]);
  await assert.rejects(run());
  await f.enable(0); await assert.rejects(run());
  await f.enable(3,0); await assert.rejects(run());
  await f.enable(3,0.01); await assert.rejects(run());
  assert.equal(f.calls.generated,0);
  await f.enable();
  await assert.rejects(run(AbortSignal.abort()));
  f.replies.primary=()=>Response.json({choices:[{finish_reason:"content_filter"}]});
  await assert.rejects(run(),/限制/);
  f.replies.primary=()=>Response.json({choices:[{finish_reason:"stop",message:{content:'{"value":"uncertain"}'}}]});
  assert.deepEqual(await run(),{value:"uncertain"});
  assert.equal(f.calls.generated,0);
});

test("an invalid OpenAI result leaves an interrupted job with one recorded attempt",async t=>{
  const f=setup(t); await f.enable();
  f.replies.primary=()=>new Response("",{status:503});
  f.replies.secondary=()=>Response.json({status:"completed",output:[]});
  for(const policy of [f.policy,f.client()]) await assert.rejects(policy.dailyClient().run("extract_homework",schema,meta,[photo]),{code:"AI_RECOVERY_FAILED",primaryCode:"HTTP_503",secondaryCode:"INVALID_RESULT"});
  assert.equal(f.calls.generated,1);
  assert.equal(f.policy.overview().recent[0].status,"failed");
});

test("a readable response for the wrong target triggers a checked retry; distinct blind rounds never share one vote",async t=>{
  const f=setup(t); await f.enable();
  f.replies.primary=()=>Response.json({choices:[{finish_reason:"stop",message:{content:'{"value":"other target"}'}}]});
  const checked=schema.refine(data=>data.value==="recovered","wrong target");
  const run=(round:string)=>f.policy.dailyClient().run("verify_homework_grading",checked,meta,[photo],{runId:"job",round});
  await Promise.all([run("one"),run("two")]);
  await run("two");
  assert.equal(f.calls.generated,2);
  assert.equal(f.policy.recoveredGradingRound("job"),true);
  assert.equal(f.policy.recoveredGradingRound("other"),false);
});
