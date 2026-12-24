import { ReviewPolicy } from "../ai/review-policy";
import { enableDiagnostics, record } from "../diagnostics/events";
import { PracticeRooms } from "../practice/rooms";
import {PracticeStore} from "../practice/store";
import {PracticeHTTP} from "../practice/http";
import {PracticeWorker} from "../practice/worker";
import { ReadingStore } from "../reading/store";
import { ReadingHTTP } from "../reading/http";
import { ReadingWorker } from "../reading/worker";
import { Accounts } from "./accounts";
import { readAutoGrading } from "../../domain/grading";
import { readWrittenCompletion } from "../../domain/written-completion";
import { readReviewPolicy } from "../../domain/review-policy";
import { HomeworkConversation } from "../homework/conversation";
import { join } from "node:path";
import { HomeworkStore } from "../homework/store";
import { HomeworkWorker } from "../homework/worker";
import { ServerImages } from "../homework/images";
import { HomeworkHTTP } from "../homework/http";
import { HomeworkRewards } from "../homework/rewards";
import { readAIConfiguration } from "../ai/provider";
import { AssistantStore, readAssistantLimits } from "./store";
import { DeepSeekSpeech } from "./speech";
import { openTutorials } from "../tutorial-assets";
import { createAssistantServer } from "./server";

enableDiagnostics();
try {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 13)) throw new Error("Node 22.13 or newer required");
  process.umask(0o077);
  const config = readAIConfiguration();
  const origin = process.env.ASSISTANT_ORIGIN;
  if (!origin) throw new Error("ASSISTANT_ORIGIN must be configured for this deployment");
  const homeworkStore = new HomeworkStore(join(process.env.ASSISTANT_STATE_DIRECTORY || "/var/lib/xiaobu-assistant", "learning"), Date.now, readReviewPolicy(), readWrittenCompletion(), readAutoGrading());
  const modelPolicy = new ReviewPolicy(homeworkStore,config);
  const worker = new HomeworkWorker(homeworkStore, () => modelPolicy.dailyClient(), new ServerImages(homeworkStore),modelPolicy);
  const port = Number(process.env.ASSISTANT_PORT || 3091);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid port");
  const reading = new ReadingStore(join(process.env.ASSISTANT_STATE_DIRECTORY || "/var/lib/xiaobu-assistant", "reading"));
  const practices=new PracticeStore(homeworkStore,reading);
  const practiceWorker=new PracticeWorker(practices,()=>modelPolicy.dailyClient());
  const homeworkRewards = new HomeworkRewards(homeworkStore, reading);
  const readingWorker = new ReadingWorker(reading, () => modelPolicy.dailyClient());
  const practiceHTTP=new PracticeHTTP(practices,()=>modelPolicy.dailyClient());
  const server = createAssistantServer({
    tutorialUrl: openTutorials(),
    rooms: new PracticeRooms(practices,practiceHTTP.lessons),
    reading: new ReadingHTTP(reading),
    accounts: new Accounts(process.env.ASSISTANT_STATE_DIRECTORY || "/var/lib/xiaobu-assistant"),
    modelPolicy,
    serviceInfo: { provider: config.provider, model: config.model },
    homework: new HomeworkHTTP(homeworkStore, homeworkRewards,practiceHTTP),
    learning: new HomeworkConversation(homeworkStore, new ServerImages(homeworkStore)),
    origin,
    accessHash: process.env.ASSISTANT_ACCESS_HASH || "",
    store: new AssistantStore(process.env.ASSISTANT_STATE_DIRECTORY || "/var/lib/xiaobu-assistant", Date.now, readAssistantLimits()),
    ai: signal => modelPolicy.dailyClient(signal),
    speech: config.provider === "deepseek" ? new DeepSeekSpeech(config.apiKey) : undefined,
  });
  worker.start(); readingWorker.start(); homeworkRewards.start();practiceWorker.start();
  server.listen(port, "127.0.0.1", () => record({ event: "service.ready" }));
  server.on("error", () => { record({ event: "service.listen", error: true }); process.exitCode = 1; });
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => { worker.stop(); readingWorker.stop(); homeworkRewards.stop();practiceWorker.stop(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 5000).unref(); });
} catch { record({ event: "service.start", error: true }); console.error("Assistant configuration or private state unavailable"); process.exitCode = 1; }
