import { createHash, createHmac } from "node:crypto";

type Config = { bucket: string; host: string; id: string; secret: string };
type Method = "GET" | "PUT" | "DELETE";
const region = "cn-shanghai";
const version = "OSS4-HMAC-SHA256";
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const mac = (key: string | Buffer, s: string) => createHmac("sha256", key).update(s).digest();
const mime = (key: string) => key.endsWith(".webp") ? "image/webp" : key.endsWith(".png") ? "image/png" : "image/jpeg";

// Server configuration only. Neither the host nor the object path can come from a client URL.
// https://help.aliyun.com/zh/oss/developer-reference/add-signatures-to-urls
export function privatePreviewStore(config: Config, request = fetch) {
  return objectStore(config, request, false);
}

export function tutorialStore(config: Config, request = fetch) {
  return objectStore(config, request, true);
}

function objectStore(config: Config, request: typeof fetch, tutorial: boolean) {
  const { bucket, host, id, secret } = config;
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) ||
      !/^(?:[a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,63}$/.test(host) ||
      !/^[A-Za-z0-9]{12,64}$/.test(id) || !secret) throw Error("Invalid preview configuration");

  function sign(method: Method, key: string, ttl: number, now: Date) {
    const valid = tutorial
      ? /^xiaobu\/previews\/tutorials\/[a-f0-9]{64}\/[a-z]+-[12]\.(webp|png)$/.test(key)
      : /^xiaobu\/previews\/[a-f0-9]{64}\.(webp|jpg)$/.test(key);
    if (!valid ||
        !Number.isInteger(ttl) || ttl < 1 || ttl > 300) throw Error("Invalid preview request");
    const target = method === "GET" ? host : bucket + ".oss-" + region + ".aliyuncs.com";
    const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
    const parts = [stamp.slice(0, 8), region, "oss", "aliyun_v4_request"];
    const scope = parts.join("/");
    const query = "x-oss-additional-headers=host&x-oss-credential=" + encodeURIComponent(id + "/" + scope)
      + "&x-oss-date=" + stamp + "&x-oss-expires=" + ttl + "&x-oss-signature-version=" + version;
    const headers = (method === "PUT" ? "content-type:" + mime(key) + "\n" : "") + "host:" + target + "\n";
    const canonical = [method, "/" + bucket + "/" + key, query, headers, "host", "UNSIGNED-PAYLOAD"].join("\n");
    let signingKey = Buffer.from("aliyun_v4" + secret);
    for (const part of parts) signingKey = mac(signingKey, part);
    const signature = mac(signingKey, [version, stamp, scope, digest(canonical)].join("\n")).toString("hex");
    return "https://" + target + "/" + key + "?" + query + "&x-oss-signature=" + signature;
  }

  async function write(method: "PUT" | "DELETE", key: string, data?: Buffer) {
    const url = sign(method, key, 60, new Date());
    try {
      const response = await request(url, {
        method, redirect: "error", credentials: "omit", signal: AbortSignal.timeout(tutorial ? 45000 : 10000),
        ...(data ? { headers: { "Content-Type": mime(key), "Cache-Control": tutorial ? "private, max-age=3600" : "private, no-store",
          ...(tutorial && key.endsWith(".png") ? { "Content-Disposition": 'attachment; filename="' + key.split("/").pop() + '"' } : {}) },
          body: new Uint8Array(data) } : {}),
      });
      await response.body?.cancel();
      return response.status;
    } catch {
      // Never pass transport errors up to the application logger: they can include a signed URL.
      throw Error("Preview origin unavailable");
    }
  }

  return {
    readUrl: (key: string, ttl = 90, now = new Date()) => sign("GET", key, ttl, now),
    put: (key: string, data: Buffer) => write("PUT", key, data),
    remove: (key: string) => write("DELETE", key),
  };
}
