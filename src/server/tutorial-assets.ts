import type { ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tutorialStore } from "./oss-previews";

export const tutorialFiles = new Set(
  ["home", "reading", "growth", "assistant", "practice", "materials", "mall", "room"]
    .flatMap(topic => [1, 2].flatMap(page => ["webp", "png"].map(ext => `${topic}-${page}.${ext}`)))
);

export function tutorialKey(name: string, hash: string) {
  if (!tutorialFiles.has(name) || !/^[a-f0-9]{64}$/.test(hash)) throw Error("Invalid tutorial asset");
  return `xiaobu/previews/tutorials/${hash}/${name}`;
}

// The deployment publishes this manifest only after checking every signed download.
// No client-supplied object keys or family photo IDs are accepted.
export function openTutorials(directory = dirname(process.argv[1]), credentials = process.env.CREDENTIALS_DIRECTORY) {
  if (!credentials) return;
  try {
    const hashes = JSON.parse(readFileSync(join(directory, "tutorial-oss.json"), "utf8"));
    const origin = tutorialStore(JSON.parse(readFileSync(join(credentials, "trip-preview.json"), "utf8")));
    const keys = new Map([...tutorialFiles].map(name => [name, tutorialKey(name, hashes[name])]));
    return (name: string) => {
      const key = keys.get(name);
      if (key) return origin.readUrl(key, 180);
    };
  } catch { return; }
}

export function handleTutorial(method: string | undefined, path: string, response: ServerResponse,
  sign?: (name: string) => string | undefined) {
  const prefix = "/assistant-api/tutorials/";
  if (method !== "GET" || !path.startsWith(prefix)) return false;
  const name = path.slice(prefix.length);
  if (!tutorialFiles.has(name)) {
    response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify({error:"没有这张教程图片。"}));
    return true;
  }
  const location = sign?.(name);
  response.writeHead(302, {
    Location: location || "/tutorials/" + name,
    "Referrer-Policy": "no-referrer",
    "Cache-Control": location ? "private, max-age=60" : "no-store",
  });
  response.end();
  return true;
}
