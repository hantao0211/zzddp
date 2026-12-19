import { z } from "zod";
import { aiTransport } from "./transport";
import { AI_INSTRUCTIONS, AI_SYSTEM_INSTRUCTIONS, type AITask } from "@/domain/ai-contracts";

export type AIImage = { fileId: string; mimeType: "image/jpeg" | "image/png" | "image/webp" | "image/gif"; base64: string };
export type AIConfiguration = { provider: "deepseek" | "openai"; apiKey: string; model: string; directInspection?: boolean };
export class AIServiceError extends Error {
  constructor(public code: string, public retryable: boolean, message: string) { super(message); }
}

/** Sanitized diagnostics only: never persist provider bodies, URLs or credentials. */
export function responseReadError(error: unknown, prefix = "RESPONSE"): AIServiceError {
  const name = error instanceof Error ? error.name : "";
  const cause = error instanceof Error ? (error.cause as {code?: string} | undefined)?.code : undefined;
  const timedOut = name === "TimeoutError" || name === "AbortError" || cause === "UND_ERR_BODY_TIMEOUT" || cause === "UND_ERR_HEADERS_TIMEOUT";
  return new AIServiceError(timedOut ? `${prefix}_TIMEOUT` : `${prefix}_NETWORK_ERROR`, true, "AI连接中断，原件保留，可重试处理。");
}

export class AIRecoveryError extends AIServiceError {
  constructor(public primaryCode: string, public secondaryCode: string) {
    super("AI_RECOVERY_FAILED", false, "两个模型本轮处理均未完成，已停止自动尝试。原件已保存，可稍后手动重试。");
  }
}

export function readAIConfiguration(env: Record<string, string | undefined> = process.env): AIConfiguration {
  if (typeof window !== "undefined") throw new Error("AI接口只能在服务器上调用。");
  if (env.STUDY_AI_PROVIDER === "deepseek" && env.DEEPSEEK_API_KEY) return { provider: "deepseek", apiKey: env.DEEPSEEK_API_KEY, model: env.STUDY_AI_MODEL || "deepseek-flash" };
  if (env.STUDY_AI_PROVIDER === "openai" && env.OPENAI_API_KEY && env.STUDY_AI_MODEL) return { provider: "openai", apiKey: env.OPENAI_API_KEY, model: env.STUDY_AI_MODEL };
  throw new AIServiceError("AI_UNCONFIGURED", false, "后台AI尚未配置，原件应保留等待处理，不能伪造识别结果。");
}

function examStopError(reason: string | undefined) {
  switch (reason) {
    case "length":
    case "max_output_tokens":
      return new AIServiceError("EXAM_OUTPUT_LIMIT", true, "本页回复达到长度上限。");
    case "content_filter":
      return new AIServiceError("EXAM_CONTENT_FILTER", false, "AI 服务限制了本页的输出。");
    case "insufficient_system_resource":
      return new AIServiceError("EXAM_PROVIDER_BUSY", true, "AI 服务资源暂时不足。");
    default:
      return new AIServiceError("EXAM_STOP_UNKNOWN", true, "AI 服务未给出可识别的结束原因。");
  }
}

export type AICallScope = { runId?: string; round?: string };
export interface StructuredAI {
  run<T>(task: AITask, schema: z.ZodType<T>, metadata: unknown, images?: AIImage[], scope?: AICallScope): Promise<T>;
}

export function validateAIImages(images: AIImage[]) {
    if (images.length > 20 || images.reduce((size, image) => size + image.base64.length, 0) > 24 * 1024 * 1024 || images.some((image) => !image.base64 || image.base64.length > 14 * 1024 * 1024)) throw new AIServiceError("INVALID_IMAGES", false, "图片数量或大小超限，需要先拆分及压缩页面。");
}

export interface OpenAIAccounting {
  fullTask?: boolean;
  beforeRequest(body: Record<string, unknown>): Promise<void>;
  usage(input: number, output: number): void;
}
export class VisionAI implements StructuredAI {
  constructor(private config: AIConfiguration, private request: typeof fetch = fetch, private accounting?: OpenAIAccounting) {}

  async run<T>(task: AITask, schema: z.ZodType<T>, metadata: unknown, images: AIImage[] = []): Promise<T> {
    validateAIImages(images);
    const userText = `${AI_INSTRUCTIONS[task]}\nJSON Schema：${JSON.stringify(z.toJSONSchema(schema))}\n任务数据：${JSON.stringify(metadata)}\n图片顺序：${JSON.stringify(images.map((image) => image.fileId))}`;
    const isDeepSeek = this.config.provider === "deepseek";
    const detailed = ["transcribe_essay","locate_exam_answers","transcribe_exam_answers","read_marked_exam", "generate_practice", "verify_practice", "index_curriculum", "grade_practice", "grade_homework", "verify_homework_grading", "assess_written_completion", "recheck_written_parts"].includes(task);
    const outputLimit = ["tutor_answer", "reading_review", "reading_dialogue"].includes(task) ? 2048 : ["homework_dialogue","review_homework_question"].includes(task) ? 4096 : detailed ? 16000 : 8192;
    const body = isDeepSeek ? {
      model: this.config.model,
      messages: [{ role: "system", content: AI_SYSTEM_INSTRUCTIONS }, { role: "user", content: [{ type: "text", text: userText }, ...images.map((image) => ({ type: "image_url", image_url: { url: `data:${image.mimeType};base64,${image.base64}` } }))] }],
      response_format: { type: "json_object" }, max_tokens: outputLimit,
      ...(["tutor_answer", "homework_dialogue", "review_homework_question", "reading_review", "reading_dialogue", "organize_homework"].includes(task) || (task === "grade_homework" && this.config.directInspection) ? { thinking: { type: "disabled" } } : {}),
    } : {
      model: this.config.model, store: false, instructions: AI_SYSTEM_INSTRUCTIONS,
      input: [{ role: "user", content: [{ type: "input_text", text: userText }, ...images.map((image) => ({ type: "input_image", image_url: `data:${image.mimeType};base64,${image.base64}`, detail: "high" }))] }],
      text: { format: { type: "json_object" } }, max_output_tokens: this.accounting && !this.accounting.fullTask ? 2048 : outputLimit, ...(this.accounting ? { service_tier: "default" } : {}),
    };
    if (!isDeepSeek && this.accounting) await this.accounting.beforeRequest(body);
    let response: Response;
    try {
      response = await this.request(isDeepSeek ? "https://api.deepseek.com/chat/completions" : "https://api.openai.com/v1/responses", {
        ...aiTransport(this.config.provider),
        method: "POST", headers: { Authorization: `Bearer ${this.config.apiKey}`, "Content-Type": "application/json" },
        // Long, asynchronous grading responses can outlast a normal interactive request.
        body: JSON.stringify(body), signal: AbortSignal.timeout(task === "grade_homework" || task === "verify_homework_grading" ? 180_000 : 90_000),
      });
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError")
        throw new AIServiceError("REQUEST_TIMEOUT", true, "AI请求超时，原件保留，可重试处理。");
      throw new AIServiceError("NETWORK_ERROR", true, "AI服务暂时不可达，任务应保留后重试。");
    }
    if (!response.ok) throw new AIServiceError(`HTTP_${response.status}`, response.status === 408 || response.status === 429 || response.status >= 500, `AI服务返回${response.status}，不会将未处理资料标记为已完成。`);
    let payload: { usage?: { input_tokens?: number; output_tokens?: number }; choices?: { finish_reason?: string; message?: { content?: string } }[]; status?: string; incomplete_details?: { reason?: string }; output?: { content?: { type?: string; text?: string }[] }[] };
    try { payload = await response.json(); if (!payload || typeof payload !== "object") throw new Error("Invalid envelope"); }
    catch (error) {
      if (error instanceof SyntaxError || error instanceof Error && error.message === "Invalid envelope")
        throw new AIServiceError("INVALID_ENVELOPE", true, "AI响应格式不完整，结果未发布。");
      throw responseReadError(error);
    }
    const usage = payload.usage;
    if (typeof usage?.input_tokens === "number" && typeof usage.output_tokens === "number" && this.accounting)
      this.accounting.usage(usage.input_tokens, usage.output_tokens);
    if (isDeepSeek && payload.choices?.[0]?.finish_reason === "content_filter")
      throw new AIServiceError(task.includes("exam") ? "EXAM_CONTENT_FILTER" : "CONTENT_FILTER", false, "AI 服务限制了这次输出。");
    if ((isDeepSeek && payload.choices?.[0]?.finish_reason !== "stop") || (!isDeepSeek && payload.status !== "completed")) {
      if (task === "transcribe_exam_answers" || task === "locate_exam_answers" || task === "read_marked_exam" || task === "index_exam_page")
        throw examStopError(isDeepSeek ? payload.choices?.[0]?.finish_reason : payload.incomplete_details?.reason);
      throw new AIServiceError("INCOMPLETE_RESPONSE", true, "AI输出未完整结束，结果未发布。");
    }
    const text = isDeepSeek ? payload.choices?.[0]?.message?.content : payload.output?.flatMap((item) => item.content || []).filter((item) => item.type === "output_text").map((item) => item.text || "").join("");
    try { return schema.parse(JSON.parse(text || "")); }
    catch (error) { if (error instanceof AIServiceError) throw error; throw new AIServiceError("INVALID_RESULT", true, "AI结果不符合数据要求，保留原件等待重试。"); }
  }
}
