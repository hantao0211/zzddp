type Entry = { label: string; text: string };
type Group = { location: string; entries: Entry[] };

// The grader stored its observations and the verifier's labels in one field.
// Split only at the verifier's marker. Punctuation inside an answer is significant.
const marker = /(?:^|[；;\n])\s*尚未完整识别\s*[：:]\s*/u;
const position = /^(?:(?:主图|全图|原图|图片|照片|本页)\s*)?(左上|右上|左下|右下|中上|中下|左中|右中|左栏|右栏|中栏|左侧|右侧|上方|下方|上半页|下半页|中间|中部|顶部|底部|页首|页尾|第\s*[一二三四五六七八九十\d]+\s*[页行栏题])(?:角|区域)?[\s·、，,:：-]*/u;

export function readableGradeText(value: string) {
  return value.replace(/familyRules/gi,"家庭约定")
    .replace(/\b[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}(?:-p\d+)?\b/gi,"")
    .trim();
}

export function gradingPageNote(value: string) {
  const [intro,...items] = readableGradeText(value).split(marker);
  const observations = intro.trim().split(/\n+|(?<=[。！？])\s*/u).map(s=>s.trim()).filter(Boolean);
  const byLocation = new Map<string,Group>();
  for (const item of new Set(items.map(s=>s.trim()).filter(Boolean))) {
    const match = position.exec(item);
    const location = match?.[1] ?? "其他位置";
    const body = item.slice(match?.[0].length ?? 0).trim() || item;
    const pair = /^([^：:\n]{1,16})[：:]\s*(.+)$/su.exec(body);
    const entry = {label:pair?.[1].trim() ?? "", text:pair?.[2] ?? body};
    const group = byLocation.get(location) ?? {location,entries:[]};
    if (!group.entries.some(e=>e.label===entry.label && e.text===entry.text)) group.entries.push(entry);
    byLocation.set(location,group);
  }
  return {observations,groups:[...byLocation.values()]};
}
