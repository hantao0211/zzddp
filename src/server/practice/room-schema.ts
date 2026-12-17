import type { HomeworkStore } from "../homework/store";

// Keep the original daily slot for the family. Only a room allocation may
// create an extra slot. Existing rowids also determine queue order.
export function installPracticeRooms(homework: HomeworkStore) {
  const db = homework.db;
  homework.transaction(() => {
    if (!db.prepare("PRAGMA table_info(practice_tasks)").all().some(c => c.name === "room_slot")) {
      const schema = String(db.prepare("SELECT sql FROM sqlite_schema WHERE name='practice_tasks'").get()!.sql);
      const next = schema.replace(/UNIQUE\s*\(date,\s*subject,\s*scope\)/i,
        "room_slot TEXT NOT NULL DEFAULT '', UNIQUE(date,subject,scope,room_slot)");
      if (next === schema) throw Error("Unexpected practice_tasks schema");
      const indexes = db.prepare("SELECT sql FROM sqlite_schema WHERE tbl_name='practice_tasks' AND type IN ('index','trigger') AND sql IS NOT NULL").all();
      db.exec(next.replace("practice_tasks", "practice_tasks_v2"));
      db.exec(`INSERT INTO practice_tasks_v2 SELECT *, '' FROM practice_tasks ORDER BY rowid;
        DROP TABLE practice_tasks;
        ALTER TABLE practice_tasks_v2 RENAME TO practice_tasks;`);
      for (const index of indexes) db.exec(String(index.sql));
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS practice_rooms (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, invite TEXT UNIQUE NOT NULL, hash TEXT NOT NULL,
        starts TEXT NOT NULL, ends TEXT NOT NULL, subjects TEXT NOT NULL, answers INTEGER NOT NULL,
        upload INTEGER NOT NULL, total INTEGER NOT NULL CHECK(total>=0), revoked INTEGER NOT NULL DEFAULT 0,
        revision INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS room_trials (
        room TEXT PRIMARY KEY REFERENCES practice_rooms(id) ON DELETE CASCADE,
        id TEXT NOT NULL UNIQUE, subject TEXT NOT NULL, date TEXT NOT NULL, paper TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ready', photos TEXT, fingerprint TEXT, result TEXT,
        version INTEGER NOT NULL DEFAULT 0
      );
      UPDATE room_trials SET status='failed',photos=NULL WHERE status='grading';
      CREATE TABLE IF NOT EXISTS room_passwords (
        room TEXT PRIMARY KEY REFERENCES practice_rooms(id) ON DELETE CASCADE, sealed BLOB NOT NULL
      );
      CREATE TABLE IF NOT EXISTS room_links (
        room TEXT PRIMARY KEY REFERENCES practice_rooms(id) ON DELETE CASCADE, nonce TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS room_sessions (
        digest TEXT PRIMARY KEY, room TEXT NOT NULL REFERENCES practice_rooms(id), expires INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS room_requests (
        id TEXT PRIMARY KEY, room TEXT NOT NULL REFERENCES practice_rooms(id), kind TEXT NOT NULL,
        created TEXT NOT NULL, decision TEXT, actor TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS room_pending ON room_requests(room,kind) WHERE decision IS NULL;
      CREATE TABLE IF NOT EXISTS room_sheets (
        room TEXT NOT NULL REFERENCES practice_rooms(id), task TEXT NOT NULL REFERENCES practice_tasks(id),
        request TEXT, PRIMARY KEY(room,task), UNIQUE(room,request)
      );
      CREATE TABLE IF NOT EXISTS room_attempts (key TEXT PRIMARY KEY, until INTEGER NOT NULL, hits INTEGER NOT NULL);
    `);
  });
}

// Compute the balance from the actual verified papers, including after a
// worker restart. Failed drafts return their slot. Grading failures do not.
export function checkRoomSlot(homework: HomeworkStore, room: string, today: string) {
  const row = homework.db.prepare(`SELECT total,revoked,starts,ends,
    (SELECT COUNT(*) FROM room_sheets s JOIN practice_tasks t ON t.id=s.task
      WHERE s.room=r.id AND s.request IS NOT NULL AND (t.paper IS NOT NULL OR t.status!='failed')) used
    FROM practice_rooms r WHERE id=?`).get(room);
  return row && !row.revoked && String(row.starts)<=today && String(row.ends)>=today && Number(row.used)<Number(row.total);
}
