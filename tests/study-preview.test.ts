import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { EventEmitter } from "node:events";
import type { ServerResponse } from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TripPreviewCache, openTripPreviews, studyPreview } from "../src/server/trip-preview-cache";
import { tryPagePreview } from "../src/server/private-photo";
import { studyPreviewUrl } from "../src/services/photo-source";

test("accelerate only the application's explicit display URLs", () => {
  for (const path of ["reading/images/a", "learning/pages/a-p1", "learning/practice/photos/a",
    "learning/practice/season-photo/a", "learning/practice/exam-pages/a/photo"]) {
    const src = "/assistant-api/" + path;
    for (const size of ["thumb","screen"]) assert.equal(studyPreviewUrl(src+"?size="+size),src+"?delivery=study&size="+size);
    for (const suffix of ["", "?size=full", "?size=screen&download=1", "?size=screen#abc", "?signature=123"])
      assert.equal(studyPreviewUrl(src+suffix),src+suffix);
  }
  for (const src of ["blob:a", "https://example.org/a?size=thumb", "/assistant-api/practice-room/photos/a?size=screen"])
    assert.equal(studyPreviewUrl(src), src);
});

function fixture(t: {after: (fn: () => void) => void}) {
  const library = new DatabaseSync(":memory:"), homework = new DatabaseSync(":memory:");
  library.exec("CREATE TABLE images(id TEXT); INSERT INTO images VALUES('a'); CREATE TABLE logs(image_id TEXT); INSERT INTO logs VALUES('a'); CREATE TABLE school_season_photos(id TEXT,season TEXT); INSERT INTO school_season_photos VALUES('s','holiday'),('t','travel:holiday')");
  homework.exec("CREATE TABLE submitted_pages(id TEXT,file_id TEXT); INSERT INTO submitted_pages VALUES('p','f'); CREATE TABLE submitted_files(id TEXT,stored INTEGER); INSERT INTO submitted_files VALUES('f',1); CREATE TABLE exam_pages(id TEXT,mime TEXT);INSERT INTO exam_pages VALUES('e','image/jpeg');CREATE TABLE practice_photos(id TEXT);INSERT INTO practice_photos VALUES('q')");
  t.after(() => {library.close();homework.close()});
  return {library,homework};
}

test("shared queue warms distinct previews and revokes withdrawn pages and detached reading evidence", async t => {
  const {library,homework} = fixture(t);
  const index = new DatabaseSync(":memory:");
  const cache = new TripPreviewCache(index,library,{readUrl: key=>key,put:async()=>200,remove:async()=>204},Date.now,homework);
  t.after(()=>cache.close());
  const ids = ["reading:a","page:p","season:s","exam:e","practice:q","t"];
  await Promise.all([...ids,"season:t","s","page:missing","unrelated:x"].map(id => cache.warm(id,"version","image/jpeg",Buffer.alloc(10))));
  for (const id of ids) assert.ok(cache.url(id,"version"),id);
  assert.equal(index.prepare("SELECT count(*) n FROM previews").get()?.n,ids.length);
  library.exec("DELETE FROM logs");
  homework.exec("DELETE FROM submitted_pages; DELETE FROM practice_photos; UPDATE exam_pages SET mime=''");
  for (const id of ["reading:a","page:p","practice:q","exam:e"]) assert.equal(cache.url(id,"version"),undefined);
  await cache.collect();
  assert.equal(index.prepare("SELECT count(*) n FROM previews").get()?.n,2);
});

test("download, full, unconfigured, original path and copied original cannot trigger a cloud upload", async t => {
  const {library,homework} = fixture(t);
  const root=mkdtempSync(join(tmpdir(),"study-preview-"));
  const settings={CREDENTIALS_DIRECTORY:root,ASSISTANT_STATE_DIRECTORY:root,XB_TRIP_PREVIEWS:"1",XB_STUDY_PREVIEWS:"1"};
  const prev={...process.env};
  t.after(()=>{
    for(const k of Object.keys(settings)) if(prev[k]===undefined) delete process.env[k]; else process.env[k]=prev[k];
    rmSync(root,{recursive:true,force:true});
  });
  const url=new URL("https://local.test/?delivery=study&size=thumb");
  assert.equal(studyPreview(homework,url,"page","p"),undefined);
  Object.assign(process.env,settings);
  writeFileSync(join(root,"trip-preview.json"),JSON.stringify({host:"mock.example.test",bucket:"mock-bucket",id:"mockPreviewUser",secret:"test"}));
  const cache=openTripPreviews(library,homework)!;
  assert.ok(cache);
  try {
    assert.equal(studyPreview(library,url,"reading","a")?.cache,cache);
    assert.equal(studyPreview(homework,url,"page","p")?.cache,cache);
    for (const query of ["?delivery=study&size=thumb&download=1","?delivery=study","?size=screen","?delivery=study&size=full"])
      assert.equal(studyPreview(homework,new URL(query,url),"page","p"),undefined);
    const res=new EventEmitter() as ServerResponse;
    mkdirSync(join(root,"pages"));mkdirSync(join(root,"previews"));
    const source=join(root,"pages","p.jpg"),derived=join(root,"previews","p.jpg");
    for(const p of [source,derived]) writeFileSync(p,Buffer.alloc(100));
    for(const p of [source,derived])assert.equal(await tryPagePreview(res,homework,url,"p",root,p,100,"etag"),false);
    assert.equal(res.listenerCount("finish"),0);
    writeFileSync(derived,Buffer.alloc(50));
    assert.equal(await tryPagePreview(res,homework,url,"p",root,derived,50,"etag"),false);
    assert.equal(res.listenerCount("finish"),1);
  } finally { cache.close(); }
});
