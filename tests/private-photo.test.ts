import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import type { IncomingMessage, ServerResponse } from "node:http";
import { PrivatePhotoPreviews, sendPrivatePhoto } from "../src/server/private-photo";
import { previewSources } from "../src/services/photo-source";

const photo = (seed = 0) => ({ mime: "image/jpeg", bytes: Buffer.alloc(10000, seed) });

test("only same-origin, unmodified image routes opt into preview + original", () => {
  for (const path of ["learning/pages/123-p1", "learning/practice/season-photo/123", "learning/practice/photos/123", "learning/practice/exam-pages/123/photo", "reading/images/123"]) {
    const src = "/assistant-api/" + path;
    assert.deepEqual(previewSources(src), {src: src+"?size=screen", fullSrc: src});
  }
  for (const src of ["blob:abc", "/assistant-api/learning/pages/abc?download=1", "/assistant-api/learning/pages/abc?size=screen", "https://example.org/i", "/assistant-api/practice-room/abc"]) {
    assert.deepEqual(previewSources(src), {src});
  }
});

test("coalesces concurrent identical previews and separates size, content and format", async () => {
  let calls = 0;
  const p = new PrivatePhotoPreviews(async () => Buffer.from([++calls]));
  const a = await Promise.all([p.get(photo(),"screen",true),p.get(photo(),"screen",true)]);
  assert.equal(a[0], a[1]);
  assert.equal(a[0].mime, "image/webp");
  assert.equal((await p.get(photo(),"screen",false)).mime,"image/jpeg");
  await p.get(photo(),"thumb",true);
  await p.get(photo(1),"screen",true);
  await p.get(photo(),"screen",true);
  assert.equal(calls,4);
});

test("LRU caps both count and bytes", async () => {
  for (const [length, limit] of [[128,10],[2 * 1024 * 1024,6]]) {
    let calls=0;
    const p = new PrivatePhotoPreviews(async () => {calls++;return Buffer.alloc(length)});
    const get=(i:number)=>p.get({mime:"image/jpeg",bytes:Buffer.alloc(length+10000,i)},"thumb",true);
    for(let i=0;i<limit;i++) await get(i);
    await get(0);await get(limit);await get(0);await get(1);
    assert.equal(calls,limit+2);
  }
});

test("conversion failure, larger result, unsupported inputs and full requests keep original bytes", async () => {
  const source=photo();
  let calls=0;
  const p=new PrivatePhotoPreviews(async()=>{if(++calls===1)throw Error();return Buffer.alloc(20000)});
  for(const size of ["screen","screen",null,"bad","full"])assert.equal(await p.get(source,size,true),source);
  const other={...source,mime:"image/svg+xml"};
  assert.equal(await p.get(other,"thumb",true),other);
  assert.equal(calls,2);
});

test("queue limits prevent retaining large batches waiting for conversion", async () => {
  let calls=0;
  const p=new PrivatePhotoPreviews(async()=>{calls++;return Buffer.from([1])});
  const results=await Promise.all(Array.from({length:12},(_,i)=>p.get(photo(i),"thumb",true)));
  assert.equal(calls,8);assert.equal(results[8].bytes.length,10000);
  await p.get(photo(9),"thumb",true);assert.equal(calls,9);
});

test("revalidation uses private cache and cannot serve a stale image after replacement", async () => {
  async function request(seed:number, tag?:string){
    let status=0, headers:Record<string,string>={},body:Buffer|undefined;
    const req={headers:{"if-none-match":tag}} as IncomingMessage;
    const res={writeHead(code:number,h:typeof headers){status=code;headers=h},end(b?:Buffer){body=b}} as unknown as ServerResponse;
    await sendPrivatePhoto(req,res,photo(seed),null);
    return {status,headers,body};
  }
  const first=await request(1);
  assert.equal(first.status,200);assert.match(first.headers["Cache-Control"],/private, no-cache/);
  assert.match(first.headers.Vary,/Cookie/);
  const repeat=await request(1,first.headers.ETag);
  assert.equal(repeat.status,304);assert.equal(repeat.body,undefined);
  assert.equal((await request(2,first.headers.ETag)).status,200);
});

test("real renderer shrinks the public tutorial without changing the original", {skip:!existsSync("/usr/bin/convert")}, async () => {
  const bytes=readFileSync("public/tutorials/home-1.png");
  const p=new PrivatePhotoPreviews();
  for(const webp of [true,false])for(const size of ["thumb","screen"]){
    const t=Date.now();
    const out=await p.get({mime:"image/png",bytes},size,webp);
    assert.equal(out.mime,webp?"image/webp":"image/jpeg");
    assert.ok(out.bytes.length<bytes.length);
    const [w,h]=execFileSync("/usr/bin/convert",["-","-format","%w %h","info:"],{input:out.bytes}).toString().split(" ").map(Number);
    assert.ok(Math.max(w,h)<=(size==="thumb"?320:1600));
    console.log("PHOTO_SAMPLE",size,out.mime,bytes.length,out.bytes.length,w,h,Date.now()-t);
  }
  assert.deepEqual(bytes,readFileSync("public/tutorials/home-1.png"));
});
