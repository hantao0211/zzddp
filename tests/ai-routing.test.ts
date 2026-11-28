import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import test from "node:test";
import { z } from "zod";
import { AIServiceError, VisionAI } from "../src/server/ai/provider";
import { DeepSeekSpeech } from "../src/server/assistant/speech";

async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return (server.address() as AddressInfo).port;
}

test("only OpenAI uses the local proxy and cannot fall back when it refuses the tunnel", async (t) => {
  const origin = createServer((req, res) => {
    res.setHeader("connection", "close");
    if (req.url === "/v1/responses") res.end(JSON.stringify({ status: "completed", output: [{ content: [{ type: "output_text", text: "{}" }] }] }));
    else if (req.url === "/chat/completions") res.end(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: "{}" } }] }));
    else res.end(JSON.stringify({ text: "测试" }));
  });
  const originPort = await listen(origin);
  t.after(() => origin.close());
  const proxy = createServer();
  let tunnels = 0;
  let refuse = false;
  proxy.on("connect", (_req, client, head) => {
    tunnels++;
    if (refuse) {
      client.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return;
    }
    const upstream = connect(originPort, "127.0.0.1", () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length) upstream.write(head);
      client.pipe(upstream).pipe(client);
    });
    client.on("close", () => upstream.destroy());
    upstream.on("error", () => client.destroy());
  });
  const proxyPort = await listen(proxy);
  t.after(() => proxy.close());
  const previous = process.env.STUDY_AI_PROXY_URL;
  process.env.STUDY_AI_PROXY_URL = `http://127.0.0.1:${proxyPort}`;
  t.after(() => {
    if (previous === undefined) delete process.env.STUDY_AI_PROXY_URL;
    else process.env.STUDY_AI_PROXY_URL = previous;
  });

  // Keep both destinations on loopback, preserving the production fetch options.
  const request: typeof fetch = (url, init) =>
    fetch(`http://127.0.0.1:${originPort}${new URL(String(url)).pathname}`, init);
  const run = (provider: "openai" | "deepseek") =>
    new VisionAI({ provider, model: "test", apiKey: "synthetic" }, request).run("tutor_answer", z.object({}), {});

  await run("openai");
  assert.equal(tunnels, 1);
  refuse = true;
  await assert.rejects(run("openai"), (err) => err instanceof AIServiceError && err.code === "NETWORK_ERROR");
  assert.equal(tunnels, 2);
  await run("deepseek");
  const speech = new DeepSeekSpeech("synthetic", request);
  assert.equal(await speech.transcribe(new Uint8Array([1]), new AbortController().signal), "测试");
  assert.equal(tunnels, 2);
});
