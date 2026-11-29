import { execFile } from "node:child_process";
import { HomeworkError } from "../homework/store";

const inFlight = new Map<string, Promise<Buffer>>();
export async function renderPracticePdf(html: string): Promise<Buffer> {
  const existing = inFlight.get(html);
  if (existing) return existing;
  if (inFlight.size >= 2) throw new HomeworkError(503, "正在导出其他题单，请稍后重试。");
  const job = new Promise<Buffer>((resolve, reject) => {
    const fail = () => reject(new HomeworkError(503, "PDF 暂时无法生成，请重试或使用打印。"));
    const child = execFile("/usr/bin/weasyprint", ["--quiet", "-", "-"], {
      timeout: 45000, killSignal: "SIGKILL", maxBuffer: 12 * 1024 * 1024, encoding: "buffer",
    }, (error, pdf) => {
      if (error || pdf.subarray(0, 5).toString() !== "%PDF-") fail();
      else resolve(pdf);
    });
    // An early renderer exit is reported by execFile after the process has stopped.
    child.stdin?.on("error", () => {});
    child.stdin?.end(html);
  });
  inFlight.set(html, job);
  try { return await job; } finally { inFlight.delete(html); }
}
