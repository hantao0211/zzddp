import { Agent, ProxyAgent, type Dispatcher } from "undici";

const direct = new Agent();
let openAIProxy: ProxyAgent | undefined;

export function aiTransport(provider: "deepseek" | "openai"): { dispatcher: Dispatcher; redirect: "error" } {
  if (provider === "deepseek") return { dispatcher: direct, redirect: "error" };
  openAIProxy ??= new ProxyAgent(process.env.STUDY_AI_PROXY_URL ?? "http://127.0.0.1:7890");
  return { dispatcher: openAIProxy, redirect: "error" };
}
