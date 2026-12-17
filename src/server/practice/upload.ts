import {createHash} from "node:crypto";
import {z} from "zod";
import {HomeworkError} from "../homework/store";

export function parsePracticeUpload(value:unknown){
  const input=z.object({photos:z.array(z.object({name:z.string().trim().min(1).max(150),image:z.string().max(2800000)}).strict()).min(1).max(3)}).strict().parse(value);
  const parsed=input.photos.map(p=>{const bytes=Buffer.from(p.image,"base64");if(bytes.length<4||bytes.length>2000000||!bytes.subarray(0,3).equals(Buffer.from([255,216,255])))throw new HomeworkError(400,"请选清晰JPEG答卷照片，压缩后每张不超过2MB。");return{...p,bytes,sha:createHash("sha256").update(bytes).digest("hex")};});
  const hashes=parsed.map(p=>p.sha);if(new Set(hashes).size!==hashes.length)throw new HomeworkError(400,"选中了重复照片，请每页只选一次。");
  return parsed;
}
