// Earlier worksheets sometimes echoed a source key directly before a Chinese verb.
// Redact identifiers only in the display copy. Links always use structured references.
const opaqueKey = /(?:[a-f0-9]{64}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})/gi;

export function practiceExplanation(text: string, sourceIds: readonly string[] = []) {
  if (!text) return "";
  let clean = text;
  for (const id of sourceIds) {
    if (id.length >= 16 && clean.includes(id)) clean = clean.replaceAll(id, "\u0000");
  }
  clean = clean.replace(opaqueKey, "\u0000");
  if (!clean.includes("\u0000")) return text;
  return clean
    .replace(/(?:来源错题|原错题|错题来源|来源题目|来源题|来源|错题)\s*(?:编号|ID)?\s*[:：]?\s*[(（【\[\x60“"]?\s*\0(?:\s*[,，、;；]\s*\0)*\s*[)）】\]\x60”"]?\s*/gi,
      (prefix: string, offset: number, input: string) => /^(?:考[查察]|涉及|要求|是|的)/.test(input.slice(offset + prefix.length)) ? "原题" : "")
    .replace(/\0/g, "")
    .replace(/^\s*[，,：:；;。]\s*/, "")
    .trim();
}
