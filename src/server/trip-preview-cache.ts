import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { privatePreviewStore } from "./oss-previews";

type Origin = ReturnType<typeof privatePreviewStore>;
type Entry = { object: string; photo: string; digest: string; expires: number; size: number; ready: number };
const hour = 3600_000;

// The private index is separate from the journal. Record intent before PUT so even an
// interrupted upload is collected after restart. Never sign against the index alone.
export class TripPreviewCache {
  private busy = false;
  private retryAfter = 0;
  private readonly timer: NodeJS.Timeout;
  constructor(private index: DatabaseSync, private library: DatabaseSync, private origin: Origin, private now = Date.now, private homework?: DatabaseSync) {
    index.exec(`CREATE TABLE IF NOT EXISTS previews(
      object TEXT PRIMARY KEY, photo TEXT NOT NULL, digest TEXT NOT NULL,
      expires INTEGER NOT NULL, size INTEGER NOT NULL, ready INTEGER NOT NULL)`);
    this.timer = setInterval(() => void this.collect(), 60000);
    this.timer.unref();
    void this.collect();
  }

  close() { clearInterval(this.timer); this.index.close(); }

  private allowed(photo: string) {
    const [area, id] = photo.split(":");
    if (id) {
      if (!this.homework) return false;
      switch (area) {
        case "reading": return !!this.library.prepare("SELECT 1 FROM images JOIN logs ON logs.image_id=images.id WHERE images.id=?").get(id);
        case "season": return !!this.library.prepare("SELECT 1 FROM school_season_photos WHERE id=? AND season NOT GLOB 'travel:*'").get(id);
        case "page": return !!this.homework.prepare("SELECT 1 FROM submitted_pages p JOIN submitted_files f ON f.id=p.file_id WHERE p.id=? AND f.stored=1").get(id);
        case "exam": return !!this.homework.prepare("SELECT 1 FROM exam_pages WHERE id=? AND mime<>''").get(id);
        case "practice": return !!this.homework.prepare("SELECT 1 FROM practice_photos WHERE id=?").get(id);
        default: return false;
      }
    }
    return !!this.library.prepare("SELECT 1 FROM school_season_photos WHERE id=? AND season GLOB 'travel:*'").get(photo);
  }

  url(photo: string, digest: string) {
    try {
      if (!this.allowed(photo)) return;
      const found = this.index.prepare("SELECT object FROM previews WHERE photo=? AND digest=? AND ready=1 AND expires>?")
        .get(photo, digest, this.now() + 60000);
      if (found) return this.origin.readUrl(String(found.object), 60);
    } catch { /* The local preview is always available. */ }
  }

  private async discard(object: string) {
    this.index.prepare("UPDATE previews SET ready=0 WHERE object=?").run(object);
    const status = await this.origin.remove(object);
    if (status !== 204 && status !== 404) throw Error("Preview cleanup pending");
    this.index.prepare("DELETE FROM previews WHERE object=?").run(object);
  }

  async collect() {
    if (this.busy) return;
    this.busy = true;
    try {
      for (const row of this.index.prepare("SELECT * FROM previews").all() as Entry[]) {
        if (!row.ready || row.expires <= this.now() || !this.allowed(row.photo)) {
          try { await this.discard(row.object); } catch { this.retryAfter = this.now() + 60000; }
        }
      }
    } catch { this.retryAfter = this.now() + 60000; }
    finally { this.busy = false; void this.drain(); }
  }

  // A page may show several thumbnails at once. Keep one transfer active and
  // bound waiting bytes separately from the on-disk cache.
  private waiting = new Map<string, { photo: string; digest: string; mime: string; bytes: Buffer }>();
  private queuedBytes = 0;
  private async drain() {
    while (!this.busy && this.waiting.size) {
      const [key, next] = this.waiting.entries().next().value!;
      this.waiting.delete(key);
      this.queuedBytes -= next.bytes.length;
      await this.upload(next.photo, next.digest, next.mime, next.bytes);
    }
  }

  async warm(photo: string, digest: string, mime: string, bytes: Buffer) {
    const key = photo + "/" + digest;
    if (this.waiting.has(key) || this.waiting.size >= 9 || this.queuedBytes + bytes.length > 6 * 1024 * 1024) return;
    this.waiting.set(key, {photo, digest, mime, bytes});
    this.queuedBytes += bytes.length;
    await this.drain();
  }

  private async upload(photo: string, digest: string, mime: string, bytes: Buffer) {
    if (this.busy || this.now() < this.retryAfter || !bytes.length || bytes.length > 3 * 1024 * 1024 ||
        (mime !== "image/jpeg" && mime !== "image/webp")) return;
    this.busy = true;
    try {
      if (!this.allowed(photo)) return;
      const rows = this.index.prepare("SELECT * FROM previews ORDER BY expires").all() as Entry[];
      if (rows.some(row => row.photo === photo && row.digest === digest)) return;
      let held = rows.reduce((sum, row) => sum + row.size, 0);
      while (rows.length >= 10 || held + bytes.length > 12 * 1024 * 1024) {
        const oldest = rows.shift()!;
        // Don't evict an image another viewer may still be loading.
        if (oldest.expires > this.now() + 12 * hour - 60000) return;
        await this.discard(oldest.object);
        held -= oldest.size;
      }
      if (!this.allowed(photo)) return;
      const object = "xiaobu/previews/" + randomBytes(32).toString("hex") + (mime === "image/webp" ? ".webp" : ".jpg");
      this.index.prepare("INSERT INTO previews VALUES(?,?,?,?,?,0)").run(object, photo, digest, this.now() + 12 * hour, bytes.length);
      const status = await this.origin.put(object, bytes);
      if (status !== 200 || !this.allowed(photo)) {
        this.retryAfter = this.now() + 60000;
        await this.discard(object);
        return;
      }
      this.index.prepare("UPDATE previews SET ready=1 WHERE object=?").run(object);
    } catch { this.retryAfter = this.now() + 60000; }
    finally { this.busy = false; }
  }
}

// Reading, practice and homework share the same bounded index, including v60 travel entries.
const byDatabase = new WeakMap<DatabaseSync, TripPreviewCache>();
export function studyPreview(db: DatabaseSync, url: URL, area: "page"|"reading"|"exam"|"practice"|"season", id: string) {
  const cache = byDatabase.get(db);
  const size = url.searchParams.get("size");
  if (!cache || url.searchParams.get("delivery") !== "study" || url.searchParams.has("download") ||
      (size !== "thumb" && size !== "screen")) return;
  return {cache, id: area + ":" + id};
}

export function openTripPreviews(library: DatabaseSync, homework?: DatabaseSync) {
  const root = process.env.CREDENTIALS_DIRECTORY;
  if (!root || process.env.XB_TRIP_PREVIEWS !== "1") return;
  try {
    const config = JSON.parse(readFileSync(join(root, "trip-preview.json"), "utf8"));
    const origin = privatePreviewStore(config);
    const file = join(process.env.ASSISTANT_STATE_DIRECTORY || "/var/lib/xiaobu-assistant", "trip-preview.sqlite");
    const study = process.env.XB_STUDY_PREVIEWS === "1" ? homework : undefined;
    const cache = new TripPreviewCache(new DatabaseSync(file), library, origin, Date.now, study);
    if (study) {
      byDatabase.set(library, cache);
      byDatabase.set(study, cache);
    }
    return cache;
  } catch {
    console.warn("Travel preview storage unavailable. Using local photos.");
  }
}
