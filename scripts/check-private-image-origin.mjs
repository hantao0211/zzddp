// Offline by default. The only accepted network probe is a public tutorial, never family media.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const sample = readFileSync(new URL("../public/tutorials/home-1.webp", import.meta.url));
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const sha = hash(sample);
export const probePath = "/xiaobu/probe/" + sha + ".webp";

export async function verifyImageOrigin(origin, signed, request = fetch) {
  const root = new URL(origin);
  const url = new URL(signed);
  if (root.protocol !== "https:" || root.href !== root.origin + "/" || root.port ||
      url.origin !== root.origin || url.pathname !== probePath || url.username || url.password ||
      !url.search || url.hash) throw Error("Invalid private image probe");
  const options = { redirect: "error", credentials: "omit", cache: "no-store" };
  const denyAnonymous = async () => {
    const response = await request(new URL(probePath, root), {...options, signal:AbortSignal.timeout(10000)});
    await response.body?.cancel();
    if (![401,403].includes(response.status)) throw Error("Anonymous access was not denied");
  };
  await denyAnonymous();
  const start = performance.now();
  const response = await request(url, {...options, signal:AbortSignal.timeout(15000)});
  if (response.status !== 200 || response.headers.get("content-type")?.split(";")[0] !== "image/webp") {
    await response.body?.cancel();
    throw Error("Invalid sample response");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > sample.length) throw Error("Unexpected sample size");
    chunks.push(chunk);
  }
  if (hash(Buffer.concat(chunks)) !== sha) throw Error("Sample digest mismatch");
  const ms = Math.round(performance.now() - start);
  await denyAnonymous();
  return { size, ms, anonymousAccess: "denied" };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length === 2) {
    console.log(JSON.stringify({mode:"offline", source:"public/tutorials/home-1.webp", probePath, sha256:sha, size:sample.length}));
  } else if (process.argv.length === 3 && process.argv[2] === "--verify" && process.env.XB_IMAGE_ORIGIN) {
    try {
      console.log(await verifyImageOrigin(process.env.XB_IMAGE_ORIGIN, readFileSync(0,"utf8").trim()));
    } catch {
      console.error("图片源验证失败。请核对域名、证书、私有权限、短时签名与样图内容。");
      process.exitCode = 1;
    }
  } else {
    console.error("默认离线。联网校验请设置 XB_IMAGE_ORIGIN，使用 --verify 并从标准输入提供样图临时签名地址。");
    process.exitCode = 1;
  }
}
