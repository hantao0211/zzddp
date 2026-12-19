import type {PracticeView} from "./practice";

export const practicePageSize = 6;
type Sheet = Pick<PracticeView, "id" | "subject" | "date" | "status"> & {paper: unknown; rewarded: number | null};
export const firstPracticePage = {page: 1, onlyReady: false, showExpired: false};
export type PracticeQuery = typeof firstPracticePage;

// Input stays newest first within each group. Keep the picker and open dialog
// independent of the page, even when a submitted sheet leaves the ready list.
export function practiceHistory<T extends Sheet>(rows: T[], today: string, query: PracticeQuery, selected?: string) {
  const ready = rows.filter(row => row.status === "ready");
  const onlyReady = query.onlyReady && ready.length > 0;
  const visible = onlyReady ? ready : ready.concat(rows.filter(row =>
    row.status !== "ready" && (query.showExpired || row.status !== "expired")));
  const pages = Math.max(1, Math.ceil(visible.length / practicePageSize));
  const page = Math.min(pages, Math.max(1, onlyReady === query.onlyReady ? query.page : 1));
  const items = visible.slice((page - 1) * practicePageSize, page * practicePageSize);
  const todaySubjects = new Set<string>();
  const pinned = rows.filter(row => {
    const latest = row.date === today && !todaySubjects.has(row.subject);
    if (latest) todaySubjects.add(row.subject);
    return (latest || row.id === selected) && !items.includes(row);
  });
  const targets = rows.filter((row,i) => (i < 60 || row.status === "ready") && row.paper && ["ready","failed","graded"].includes(row.status))
    .map(({id, subject, date}) => ({id, subject, date}));
  return {items, history: {
    page, pages, onlyReady, showExpired: query.showExpired, total: visible.length,
    ready: ready.length, hasExpired: rows.some(row => row.status === "expired"), targets, pinned,
    rewardTotal: rows.reduce((sum,row) => sum + Math.max(0,row.rewarded ?? 0),0),
  }};
}
