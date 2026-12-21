import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { studyPreview, type TripPreviewCache } from "./trip-preview-cache";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { WorkPool } from "./work/concurrency";

type Photo = { mime: string; bytes: Buffer };
type Size = "thumb" | "screen";
type Renderer = (photo: Photo, size: Size, webp: boolean) => Promise<Buffer>;
const MiB = 1024 * 1024;

const render: Renderer = (photo, size, webp) => new Promise((resolve, reject) => {
  const edge = size === "thumb" ? 320 : 1600;
  const format = photo.mime.slice(6);
  const child = execFile("/usr/bin/convert", [
    "-limit", "memory", "32MiB", "-limit", "map", "64MiB", "-limit", "disk", "128MiB",
    "-limit", "area", "16MP", "-define", `jpeg:size=${edge * 2}x${edge * 2}`,
    format + ":-[0]", "-auto-orient", "-strip", "-resize", `${edge}x${edge}>`,
    "-background", "white", "-alpha", "remove", "-alpha", "off",
    "-quality", size === "thumb" ? "74" : "84", webp ? "webp:-" : "jpeg:-",
  ], { encoding: "buffer", timeout: 10000, maxBuffer: 3 * MiB, env: { NODE_ENV: process.env.NODE_ENV, MAGICK_THREAD_LIMIT: "1" } },
  (error, stdout) => error ? reject(error) : resolve(stdout));
  child.stdin?.on("error", reject).end(photo.bytes);
});

const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("base64url");

// The caller must resolve the photo through its authenticated store on every request,
// even for a browser cache hit. Only derived bytes are retained across requests.
export class PrivatePhotoPreviews {
  private readonly pool = new WorkPool(1);
  private readonly cache = new Map<string, Photo>();
  private readonly pending = new Map<string, Promise<Photo>>();
  private held = 0;
  private queued = 0;

  constructor(private readonly renderer: Renderer = render) {}

  async get(photo: Photo, size: string | null, webp: boolean): Promise<Photo> {
    if ((size !== "thumb" && size !== "screen") || !/^image\/(jpeg|png|webp)$/.test(photo.mime)
        || photo.bytes.length < 8192) return photo;
    const key = [digest(photo.bytes), photo.mime, size, webp].join(":");
    const hit = this.cache.get(key);
    if (hit) {
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit;
    }
    const active = this.pending.get(key);
    if (active) return active;
    if (this.pending.size >= 8 || this.queued + photo.bytes.length > 24 * MiB) return photo;
    this.queued += photo.bytes.length;
    const task = this.pool.run(async () => {
      const bytes = await this.renderer(photo, size, webp);
      if (!bytes.length || bytes.length >= photo.bytes.length) return photo;
      const result = { mime: webp ? "image/webp" : "image/jpeg", bytes };
      this.held += bytes.length;
      this.cache.set(key, result);
      while (this.cache.size > 10 || this.held > 12 * MiB) {
        const oldest = this.cache.keys().next().value!;
        this.held -= this.cache.get(oldest)!.bytes.length;
        this.cache.delete(oldest);
      }
      return result;
    }).catch(() => photo).finally(() => {
      this.pending.delete(key);
      this.queued -= photo.bytes.length;
    });
    this.pending.set(key, task);
    return task;
  }
}

const previews = new PrivatePhotoPreviews();

type Delivery = { cache: TripPreviewCache; id: string };

function serveCached(res: ServerResponse, delivery: Delivery, etag: string, photo: Photo) {
  const location = delivery.cache.url(delivery.id, etag);
  if (location) {
    res.removeHeader("ETag");
    res.writeHead(302, { Location: location, "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer", Vary: "Cookie, Authorization, Accept" });
    res.end();
    return true;
  }
  res.once("finish", () => { void delivery.cache.warm(delivery.id, etag, photo.mime, photo.bytes); });
  return false;
}

// PagePreviews can return the source path or copy the original into a preview
// file when resizing is not beneficial. Neither case is eligible for OSS.
export async function tryPagePreview(res: ServerResponse, db: DatabaseSync, url: URL, id: string,
  directory: string, path: string, size: number, etag: string) {
  const delivery = studyPreview(db, url, "page", id);
  if (!delivery || size <= 0 || size > 3 * 1024 * 1024 || !path.startsWith(join(directory, "previews") + "/")) return false;
  try {
    const source = await stat(join(directory, "pages", id + ".jpg"));
    if (size >= source.size) return false;
    const bytes = await readFile(path);
    if (bytes.length !== size) return false;
    return serveCached(res, delivery, etag, { mime: "image/jpeg", bytes });
  } catch { return false; }
}

export async function sendPrivatePhoto(req: IncomingMessage, res: ServerResponse, source: Photo, size: string | null,
  delivery?: Delivery, noStore = false) {
  const webp = req.headers.accept?.split(",").some(item => {
    const [mime, ...params] = item.trim().split(";");
    return mime === "image/webp" && !params.some(p => /^\s*q=0(?:\.0*)?\s*$/.test(p));
  }) ?? false;
  const photo = await previews.get(source, size, webp);
  const etag = '"' + digest(photo.bytes) + '"';
  const headers = {
    "Cache-Control": noStore ? "private, no-store, no-transform" : "private, no-cache, no-transform",
    "Vary": "Cookie, Authorization, Accept",
    "ETag": etag,
    "Content-Disposition": "inline",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
  };
  if (!noStore && req.headers["if-none-match"]?.split(",").some(tag => tag.trim() === etag)) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  if (delivery && photo !== source && (size === "thumb" || size === "screen") &&
      serveCached(res, delivery, etag, photo)) return;
  res.writeHead(200, { ...headers, "Content-Type": photo.mime, "Content-Length": photo.bytes.length });
  res.end(photo.bytes);
}
