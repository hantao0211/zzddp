const uploadClock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function examDateLabel(date: string | null, uploadedAt?: string) {
  if (date) return date;
  const timestamp = Date.parse(uploadedAt ?? "");
  return Number.isFinite(timestamp) ? "上传于 " + uploadClock.format(timestamp) : "";
}
