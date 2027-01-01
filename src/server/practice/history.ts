import {practiceHistory} from "../../domain/practice-history";
import type {PracticeRow, PracticeStore} from "./store";

export function practiceHistoryState(store: PracticeStore, params: URLSearchParams, showSolutions=false) {
  if (!params.has("page")) return {items: store.list(showSolutions)};
  store.syncRewards();
  const page = Number(params.get("page"));
  const query = {
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    onlyReady: params.get("ready") === "1", showExpired: params.get("expired") === "1",
  };
  // Compute expiry from the same publication timestamp as the submission guard.
  // Read only metadata for counting, never all questions or answer photos.
  type IndexRow = Pick<PracticeRow, "id" | "subject" | "status" | "date" | "version" | "updated_at" | "rewarded"> & {paper: number};
  const rows = store.db.prepare(`SELECT id,subject,status,date,version,updated_at,
    paper IS NOT NULL AS paper,rewarded
    FROM practice_tasks ORDER BY date DESC, rowid DESC`).all() as IndexRow[];
  const index = rows.map(row => store.submissionWindow(row).expired ? {...row, status:"expired" as const} : row);
  const today = store.today();
  const {items, history} = practiceHistory(index, today, query, params.get("selected") ?? undefined);
  const points = store.rewards.next(today);
  const hydrate = ({id}: {id:string}) => store.view(id, points, showSolutions);
  return {items: items.map(hydrate), history: {...history, pinned: history.pinned.map(hydrate)}};
}
