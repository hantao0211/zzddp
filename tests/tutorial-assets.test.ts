import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createAssistantServer } from "../src/server/assistant/server";
import { AssistantStore } from "../src/server/assistant/store";
import { privatePreviewStore, tutorialStore } from "../src/server/oss-previews";
import { openTutorials, tutorialFiles, tutorialKey } from "../src/server/tutorial-assets";

const config = { id:"tutorialMockAccount", secret:"test-only", bucket:"test-tutorials", host:"images.example.test" };
const hash = "a".repeat(64);

test("only paired public tutorial assets can use the gallery signer", async () => {
  assert.deepEqual(new Set(readdirSync("public/tutorials").filter(s=>/\.(webp|png)$/.test(s))), tutorialFiles);
  const key = tutorialKey("room-2.png", hash);
  assert.throws(()=>tutorialKey("room-2.png", "bad"));
  assert.throws(()=>tutorialKey("../room-2.png", hash));
  assert.throws(()=>privatePreviewStore(config).readUrl(key));
  const store = tutorialStore(config, async (_,init)=>{
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("content-type"),"image/png");
    assert.equal(headers.get("content-disposition"),'attachment; filename="room-2.png"');
    return new Response();
  });
  assert.throws(()=>store.readUrl("xiaobu/previews/"+hash+".webp"));
  assert.equal(await store.put(key,Buffer.from("test")),200);
});

test("tutorials work before login and fall back without a complete verified manifest", async t => {
  const dir = mkdtempSync(join(tmpdir(),"tutorial-test-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  writeFileSync(join(dir,"trip-preview.json"),JSON.stringify(config));
  const manifest = join(dir,"tutorial-oss.json");
  writeFileSync(manifest,JSON.stringify({"room-1.webp":hash}));
  assert.equal(openTutorials(dir,dir),undefined);
  writeFileSync(manifest,JSON.stringify(Object.fromEntries([...tutorialFiles].map(name=>[name,hash]))));
  const signed = openTutorials(dir,dir);
  assert.ok(signed);
  let enabled = true;
  const server = createAssistantServer({
    origin:"https://family.test",accessHash:"ab".repeat(16)+":"+"c".repeat(64),
    store:new AssistantStore(dir),ai:()=>{throw Error("Unexpected AI call");},
    tutorialUrl:name=>enabled?signed(name):undefined,
  });
  await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>{server.close();});
  const address = server.address();
  assert.ok(address && typeof address!=="string");
  const fetchAsset = (name:string)=>new Promise<{status?:number;location:string;cache?:string}>((resolve,reject)=>{
    get("http://127.0.0.1:"+address.port+"/assistant-api/tutorials/"+name,{
      headers:{ Host:"family.test","X-Forwarded-Proto":"https" }
    },res=>{
      res.resume();
      resolve({status:res.statusCode,location:res.headers.location||"",cache:res.headers["cache-control"]});
    }).on("error",reject);
  });
  for (const name of tutorialFiles) {
    const result = await fetchAsset(name);
    assert.equal(result.status,302);
    assert.equal(result.cache,"private, max-age=60");
    const url = new URL(result.location);
    assert.equal(url.hostname,config.host);
    assert.equal(url.pathname,"/"+tutorialKey(name,hash));
    assert.equal(url.searchParams.get("x-oss-expires"),"180");
  }
  for (const name of ["room-3.png","trips-1.webp","%2Froom-1.webp",hash+".webp"])
    assert.equal((await fetchAsset(name)).status,404);
  enabled=false;
  assert.deepEqual(await fetchAsset("practice-1.webp"),{status:302,location:"/tutorials/practice-1.webp",cache:"no-store"});
});
