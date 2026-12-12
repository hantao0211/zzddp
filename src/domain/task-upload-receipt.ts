import type { DailyReport, HomeworkSnapshot } from "./homework";

/** Upload receipt is independent of model recognition. Only a server-resolved
 * destination may attach an unrecognized photo; a saved/stale title is not proof. */
export function taskUploadReceipt(snapshot: HomeworkSnapshot, task: DailyReport["tasks"][number]) {
  const uploads = snapshot.uploads.filter(u => u.date === snapshot.date && u.kind === "homework"
    && u.resolvedTaskId === task.id && u.status !== "uploading" && u.files.some(f => f.stored));
  const pages = uploads.flatMap(u => u.files.filter(f => f.stored).flatMap(f => f.pages));
  const failed = uploads.filter(u => u.status === "failed");
  const processing = uploads.some(u => ["queued", "converting", "recognizing", "retrying"].includes(u.status));
  const unrecognized = uploads.some(u => u.status !== "processed" && u.status !== "needs_rescan");
  // Recognition success does not mean this upload has reached the daily report.
  const awaitingOrganization = uploads.some(u => u.status === "processed" &&
    (snapshot.report?.organizedUploadIds ? !snapshot.report.organizedUploadIds.includes(u.id)
      : !snapshot.report?.updatedAt || u.createdAt > snapshot.report.updatedAt));
  return { uploads, pages, failed, processing, unrecognized, awaitingOrganization,
    fileCount: uploads.reduce((n,u) => n + u.files.filter(f => f.stored).length, 0) };
}
