import { build } from "esbuild";
import { readFileSync } from "node:fs";
const define = { __GRADING_GUIDANCE__: JSON.stringify(readFileSync(new URL("../docs/grading-guidance.md", import.meta.url), "utf8")) };
await build({ define, entryPoints: ["src/server/assistant/main.ts"], bundle: true, platform: "node", target: "node22", format: "cjs", outfile: "dist/assistant/server.cjs", tsconfig: "tsconfig.json", logLevel: "info" });
await build({ entryPoints: ["src/server/diagnostics/collector.ts"], bundle: true, platform: "node", target: "node22", format: "cjs", outfile: "dist/assistant/diagnostics.cjs", tsconfig: "tsconfig.json", logLevel: "info" });
