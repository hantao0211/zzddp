// Run on the host with the preview credential directory and a complete public/tutorials directory.
import { createHash } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tutorialStore } from "../src/server/oss-previews";
import { tutorialFiles, tutorialKey } from "../src/server/tutorial-assets";

async function sync() {
  const credentials = process.env.CREDENTIALS_DIRECTORY;
  if (!credentials) throw Error();
  const origin = tutorialStore(JSON.parse(readFileSync(join(credentials, "trip-preview.json"), "utf8")));
  const hashes: Record<string, string> = {};
  for (const name of tutorialFiles) {
    const data = readFileSync(join("public", "tutorials", name));
    const png = name.endsWith(".png");
    if (png ? data.readUInt32BE() !== 0x89504e47 : data.toString("ascii", 8, 12) !== "WEBP") throw Error();
    const hash = createHash("sha256").update(data).digest("hex");
    const key = tutorialKey(name, hash);
    const options = { redirect: "error" as const, signal: AbortSignal.timeout(45000) };
    if (await origin.put(key, data) !== 200) throw Error();
    const url = origin.readUrl(key);
    const check = await fetch(url, options);
    if (!check.ok || check.headers.get("content-type") !== (png ? "image/png" : "image/webp") ||
        (png && !check.headers.get("content-disposition")?.startsWith("attachment")) ||
        !data.equals(Buffer.from(await check.arrayBuffer()))) throw Error();
    if (!Object.keys(hashes).length) {
      const anonymous = await fetch(url.split("?")[0], options);
      await anonymous.body?.cancel();
      if (anonymous.status !== 403) throw Error();
    }
    hashes[name] = hash;
    console.log("Verified", name, data.length);
  }
  writeFileSync("tutorial-oss.json.tmp", JSON.stringify(hashes));
  renameSync("tutorial-oss.json.tmp", "tutorial-oss.json");
}
sync().catch(() => { console.error("Tutorial sync failed. No new manifest published."); process.exitCode = 1; });
