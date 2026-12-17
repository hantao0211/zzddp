import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { privatePreviewStore } from "../src/server/oss-previews";
import { TripPreviewCache } from "../src/server/trip-preview-cache";

const config = { id: "unitPreviewUser", secret: "mock", bucket: "unit-bucket", host: "mock.example.test" };
test("OSS URLs bind a short lifetime, host and object to the signature", async () => {
  const store = privatePreviewStore(config, async () => { throw Error("must not expose this"); });
  const key = "xiaobu/previews/" + "1".repeat(64) + ".webp";
  const now = new Date("2026-12-17T04:00:00Z");
  const signed = new URL(store.readUrl(key, 60, now));
  assert.equal(signed.hostname, config.host);
  assert.equal(signed.searchParams.get("x-oss-expires"), "60");
  assert.equal(signed.searchParams.get("x-oss-date"), "20261217T040000Z");
  assert.match(signed.searchParams.get("x-oss-signature")!, /^[a-f0-9]{64}$/);
  assert.throws(() => store.readUrl("../" + key));
  assert.throws(() => store.readUrl(key, 301));
  await assert.rejects(store.put(key, Buffer.alloc(10)), /^Error: Preview origin unavailable$/);
});

function setup(t: {after: (fn: () => void) => void}) {
  const library = new DatabaseSync(":memory:"), index = new DatabaseSync(":memory:");
  library.exec("CREATE TABLE school_season_photos(id TEXT PRIMARY KEY, season TEXT); INSERT INTO school_season_photos VALUES('school','s'),('trip','travel:s')");
  const calls: string[] = [];
  const mock = { time: 0, status: 200, deletion: 204 };
  const cache = new TripPreviewCache(index, library, {
    readUrl: (key, ttl) => key + "?" + ttl,
    put: async key => { calls.push("put " + key); return mock.status; },
    remove: async key => { calls.push("delete " + key); return mock.deletion; },
  }, () => mock.time);
  t.after(() => { cache.close(); library.close(); });
  const warm = (digest: string, photo="trip", size=64) => cache.warm(photo,digest,"image/webp",Buffer.alloc(size));
  return { cache, index, library, calls, mock, warm };
}

test("only travel photos are eligible, even with a forged query; unlink revokes new links", async t => {
  const { cache, library, calls, warm } = setup(t);
  await warm("x", "school");
  await warm("x", "missing");
  assert.equal(calls.length, 0);
  await Promise.all([warm("x"), warm("x")]);
  await warm("x");
  assert.equal(calls.length, 1);
  assert.match(cache.url("trip","x")!, /^xiaobu\/previews\/[a-f0-9]{64}\.webp\?60$/);
  assert.equal(cache.url("trip","y"), undefined);
  library.exec("DELETE FROM school_season_photos WHERE id='trip'");
  assert.equal(cache.url("trip","x"), undefined);
  await cache.collect();
  assert.equal(calls[1], calls[0].replace("put", "delete"));
});

test("failed uploads never redirect and interrupted cleanup is retried", async t => {
  const { cache, index, mock, warm } = setup(t);
  mock.status = 503;
  mock.deletion = 500;
  await warm("x");
  assert.equal(cache.url("trip","x"), undefined);
  assert.equal(index.prepare("SELECT ready FROM previews").get()?.ready, 0);
  mock.deletion = 204;
  await cache.collect();
  assert.equal(index.prepare("SELECT ready FROM previews").get(), undefined);
});

test("bound stored bytes, object count and retention; expire before issuing another link", async t => {
  const { cache, index, mock, warm } = setup(t);
  for (let n = 0; n < 12; n++) { await warm(String(n)); mock.time += 61000; }
  assert.equal(index.prepare("SELECT COUNT(*) AS n FROM previews").get()?.n, 10);
  assert.equal(cache.url("trip","0"), undefined);
  for (let n = 12; n < 18; n++) { await warm(String(n),"trip",3*1024*1024); mock.time += 61000; }
  assert.equal(index.prepare("SELECT COUNT(*) AS n FROM previews").get()?.n, 4);
  mock.time += 12*3600000;
  assert.equal(cache.url("trip","17"), undefined);
  await cache.collect();
  assert.equal(index.prepare("SELECT * FROM previews").get(), undefined);
});
