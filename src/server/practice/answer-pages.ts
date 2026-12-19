import type { Viewer } from "../../domain/accounts";
import type { PracticeStore } from "./store";
import { HomeworkError } from "../homework/store";

// Family submissions only. Resolve retained pages locally, never trust a photo ID
// outside this sheet's current submission. The normal upload parser still checks
// the complete batch (limits, duplicates, format and hashes).
function includeAnswerPages(store: PracticeStore, id: string, value: unknown) {
  if (!value || typeof value !== "object" || !("previous" in value)) return value;
  const { previous, keep, photos } = value as Record<string, unknown>;
  if (Object.keys(value).some(k => !["previous","keep","photos"].includes(k)) ||
      !Array.isArray(previous) || !Array.isArray(keep) || !Array.isArray(photos) ||
      previous.length > 3 || keep.length + photos.length > 3 || !photos.length ||
      new Set(keep).size !== keep.length) {
    throw new HomeworkError(400, "请添加新照片，连同保留的页面每次最多交 3 张。");
  }
  const current = store.currentPhotos(store.row(id));
  if (previous.length !== current.length || current.some((p,i) => p.id !== previous[i])) {
    throw new HomeworkError(409, "这份答卷已更新，请重新核对要保留的照片。");
  }
  if (keep.some(key => !current.some(p => p.id === key))) {
    throw new HomeworkError(400, "只能保留这份答卷当前的照片。");
  }
  const retained = current.filter(p => keep.includes(p.id)).map(p => ({
    name:p.name, image:store.photo(p.id).bytes.toString("base64"),
  }));
  return {photos:[...retained,...photos]};
}

export function submitFamilyPages(store: PracticeStore, id: string, value: unknown, viewer: Viewer) {
  const batch = includeAnswerPages(store,id,value);
  // Only an explicit family submission based on the current pages can reopen
  // a completed sheet. Legacy requests and teacher uploads retain their locks.
  return store.submit(id,batch,viewer,batch !== value);
}
