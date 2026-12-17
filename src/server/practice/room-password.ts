import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { HomeworkStore } from "../homework/store";
import { HomeworkError } from "../homework/store";

// The login verifier stays one-way. Only the parent action opens this separate
// copy. Keep the key outside SQLite and out of the directories serving photos.
function key(store:HomeworkStore, create:boolean) {
  const path=join(store.directory,".room-password-v1.key");
  try {
    const bytes=readFileSync(path);
    if(bytes.length!==32)throw Error("Invalid room key");
    return bytes;
  } catch(e) {
    if(!create||(e as NodeJS.ErrnoException).code!=="ENOENT"||
       store.db.prepare("SELECT 1 FROM room_passwords UNION ALL SELECT 1 FROM room_links LIMIT 1").get())throw e;
    // Called inside the room write transaction, so only one writer initializes it.
    const bytes=randomBytes(32);
    writeFileSync(path,bytes,{flag:"wx",mode:0o600,flush:true});
    return bytes;
  }
}

// Independent bearer credential. Re-copying doesn't invalidate the previous
// link, but resetting a PIN (even to the same digits) destroys its nonce.
export function roomLinkProof(store:HomeworkStore,room:string,issue:boolean) {
  const row=store.db.prepare("SELECT nonce FROM room_links WHERE room=?").get(room);
  if(!row&&!issue)return null;
  const nonce=row?String(row.nonce):randomBytes(32).toString("hex");
  let proof:string;
  try {
    const signingKey=createHmac("sha256",key(store,issue)).update("xiaobu-room-link-v1").digest();
    proof=createHmac("sha256",signingKey).update(room+":"+nonce).digest("hex");
  } catch {
    throw new HomeworkError(503,"暂时无法使用免输链接，请用普通链接和托班密码。");
  }
  if(!row)store.db.prepare("INSERT INTO room_links(room,nonce) VALUES(?,?)").run(room,nonce);
  return proof;
}

export function saveRoomPassword(store:HomeworkStore,room:string,hash:string,password:string) {
  const nonce=randomBytes(12);
  let sealed:Buffer;
  try {
    const cipher=createCipheriv("aes-256-gcm",key(store,true),nonce);
    cipher.setAAD(Buffer.from(room+":"+hash));
    sealed=Buffer.concat([nonce,cipher.update(password,"utf8"),cipher.final(),cipher.getAuthTag()]);
  } catch {
    throw new HomeworkError(503,"无法安全保存托班密码，请检查服务密钥。原授权未变。");
  }
  store.db.prepare("INSERT OR REPLACE INTO room_passwords(room,sealed) VALUES(?,?)").run(room,sealed);
}

export function readRoomPassword(store:HomeworkStore,room:string,hash:string) {
  const row=store.db.prepare("SELECT sealed FROM room_passwords WHERE room=?").get(room);
  if(!row)throw new HomeworkError(409,"旧授权没有保存可查看的密码。忘记密码时请重置一次。");
  try {
    const sealed=Buffer.from(row.sealed as Uint8Array);
    if(sealed.length!==34)throw Error("Invalid ciphertext");
    const cipher=createDecipheriv("aes-256-gcm",key(store,false),sealed.subarray(0,12));
    cipher.setAAD(Buffer.from(room+":"+hash));
    cipher.setAuthTag(sealed.subarray(-16));
    return Buffer.concat([cipher.update(sealed.subarray(12,-16)),cipher.final()]).toString("utf8");
  } catch {
    throw new HomeworkError(503,"暂时无法查看密码，请检查服务密钥。原密码仍可用于登录。");
  }
}
