import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {probePath,verifyImageOrigin} from "../scripts/check-private-image-origin.mjs";

const root="https://img.example.org", signed=root+probePath+"?signature=sample";
const sample=readFileSync("public/tutorials/home-1.webp");
const ok=(body=sample)=>new Response(body,{headers:{"content-type":"image/webp"}});
const deny=()=>new Response(null,{status:403});

test("private sample must deny unsigned downloads before and after signed download",async()=>{
  const calls=[];
  const result=await verifyImageOrigin(root,signed,async(url,opts)=>{
    calls.push(url.href);
    assert.equal(opts.redirect,"error");
    assert.equal(opts.credentials,"omit");
    return url.search?ok():deny();
  });
  assert.deepEqual(calls,[root+probePath,signed,root+probePath]);
  assert.equal(result.size,sample.length);
});

test("reject cross-origin and non-sample addresses before making requests",async()=>{
  let called=false;
  for(const address of [root+probePath, signed.replace("https","http"),signed.replace("img.","other."),root+"/family?x=1"]){
    await assert.rejects(verifyImageOrigin(root,address,()=>{called=true}));
  }
  assert.equal(called,false);
});

test("reject open buckets, leaked cached responses and replaced objects",async()=>{
  for(const responses of [[ok()],[deny(),ok(),ok()],[deny(),ok("wrong")],[deny(),deny()]]){
    await assert.rejects(verifyImageOrigin(root,signed,async()=>responses.shift()));
  }
});
