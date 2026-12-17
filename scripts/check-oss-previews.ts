// Run on the origin with a dedicated preview credential. No user-supplied objects or photos.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { privatePreviewStore } from "../src/server/oss-previews";

async function main() {
  const sample = readFileSync("public/tutorials/home-1.webp");
  if (createHash("sha256").update(sample).digest("hex") !== "2ae198f6ccbe8e72a4da169ad67cf46b0ad1812999853b5e2df4986080d34fe2")
    throw Error("Wrong sample");
  if (process.argv[2] !== "--verify" || !process.env.XB_PREVIEW_CREDENTIAL) throw Error("Missing config");
  const { id, secret } = JSON.parse(readFileSync(process.env.XB_PREVIEW_CREDENTIAL, "utf8"));
  const store = privatePreviewStore({ id, secret, bucket: process.env.XB_PREVIEW_BUCKET || "", host: process.env.XB_PREVIEW_HOST || "" });
  const key = "xiaobu/previews/" + randomBytes(32).toString("hex") + ".webp";
  const options = () => ({ redirect: "error" as const, credentials: "omit" as const, signal: AbortSignal.timeout(10000) });
  async function check(label: string, url: string, status: number) {
    const start = performance.now();
    const response = await fetch(url, options());
    console.log(label, response.status, Math.round(performance.now() - start) + "ms");
    if (response.status !== status) throw Error("Unexpected status");
    if (status !== 200) return response.body?.cancel();
    if (response.headers.get("content-type") !== "image/webp" ||
        !response.headers.get("cache-control")?.includes("no-store") ||
        Number(response.headers.get("content-length")) !== sample.length ||
        !sample.equals(Buffer.from(await response.arrayBuffer()))) throw Error("Unexpected response");
    console.log("bytes verified", sample.length);
  }
  try {
    const put = await store.put(key, sample);
    console.log("upload", put);
    if (put !== 200) throw Error("Upload failed");
    const url = store.readUrl(key, 12);
    await check("anonymous", url.split("?")[0], 403);
    await check("signed", url, 200);
    await sleep(14000);
    await check("expired", url, 403);
  } finally {
    const status = await store.remove(key);
    console.log("cleanup", status);
    if (status !== 204) throw Error("Cleanup failed");
  }
  await check("deleted", store.readUrl(key), 404);
}

main().catch(() => { console.error("Preview probe failed. No business traffic switched."); process.exitCode = 1; });
