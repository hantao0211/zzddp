// Keep the verified v75 service while the older archived grading changes await
// their separate release. Use the same family-only helper as the standard build.
import {build} from "esbuild";
import {createHash} from "node:crypto";
import {readFileSync, writeFileSync} from "node:fs";

const [input,output] = process.argv.slice(2);
const original = readFileSync(input,"utf8");
const route = "send(res, this.store.submit(id2, await body(req), viewer));";
if (createHash("sha256").update(original).digest("hex") !== "9bf32524ece629ca07bb6aa38c72c49d430dd05fe397796c74ba1efe4eaf3566" ||
    original.split(route).length!==2) throw Error("Unexpected service version");
const result = await build({
  entryPoints:["src/server/practice/answer-pages.ts"], bundle:true, platform:"node", target:"node22",
  format:"iife", globalName:"practicePages", write:false,
  plugins:[{name:"use-service-error",setup(ctx){
    ctx.onResolve({filter:/^\.\.\/homework\/store$/},()=>({path:"error",namespace:"service"}));
    ctx.onLoad({filter:/.*/,namespace:"service"},()=>({contents:"export const HomeworkError = existingHomeworkError;"}));
  }}],
});
const helper="const existingHomeworkError = HomeworkError;\n"+result.outputFiles[0].text;
const patched = original
  .replace("submit(id2, value, viewer) {","submit(id2, value, viewer, allowCompleted = false) {")
  .replace('if (r.status === "graded" && r.result) {','if (!allowCompleted && r.status === "graded" && r.result) {')
  .replace(route,()=>helper+"\nsend(res, practicePages.submitFamilyPages(this.store, id2, await body(req), viewer));");
writeFileSync(output,patched,{flag:"wx"});
