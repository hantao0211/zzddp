// One-off bridge for the archived service. Keep the live grading and photo handlers
// byte-for-byte intact until a full rebuild has passed its own release review.
import {build} from "esbuild";
import {createHash} from "node:crypto";
import {readFileSync, writeFileSync} from "node:fs";
import {resolve} from "node:path";

const [input,output] = process.argv.slice(2);
if (!input || !output || resolve(input)===resolve(output)) throw Error("Provide the archived server and a separate output path");
const original = readFileSync(input,"utf8");
if (createHash("sha256").update(original).digest("hex") !== "ecc200f87a1e700024002aaaafee61b0e0a401db7949a1659a51428bb84c2d8c")
  throw Error("Unexpected service version");
const result = await build({
  entryPoints:["src/server/tutorial-assets.ts"], bundle:true, platform:"node", target:"node22",
  format:"iife", globalName:"tutorialAssets", write:false,
});
const setup = "function createAssistantServer(options) {\n";
const route = "      const userId = options.store.userId(token2);";
if (original.split(setup).length!==2 || original.split(route).length!==2 || original.indexOf(setup)>original.indexOf(route))
  throw Error("Unexpected server integration points");
const patched = original
  .replace(setup,()=>setup+result.outputFiles[0].text+"  const tutorialUrl = tutorialAssets.openTutorials();\n")
  .replace(route,()=>"      if (tutorialAssets.handleTutorial(request.method, path, response, tutorialUrl)) return;\n"+route);
writeFileSync(output,patched,{flag:"wx"});
