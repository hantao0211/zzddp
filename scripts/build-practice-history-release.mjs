// Add only the paged state handler to the verified service. Keep unrelated
// archived grading changes out of this release, as in build-practice-pages-release.
import {build} from "esbuild";
import {createHash} from "node:crypto";
import {readFileSync, writeFileSync} from "node:fs";

const [input, output] = process.argv.slice(2);
const service = readFileSync(input,"utf8");
const list = "const items = this.store.list();";
const response = "subjects: subjects2, items, nextPoints,";
if (createHash("sha256").update(service).digest("hex") !== "f3de88614efb12c3acd40734dae4deb4e69a5fd627b3dc13c89c072420aa4b7e" ||
    [list,response].some(token => service.split(token).length !== 2)) throw Error("Unexpected service version");
const helper = await build({
  entryPoints:["src/server/practice/history.ts"], bundle:true, platform:"node", target:"node22",
  format:"iife", globalName:"practiceHistoryModule", write:false,
});
const patched = service.replace(list, () => helper.outputFiles[0].text +
  "\nconst historyState = practiceHistoryModule.practiceHistoryState(this.store, url2.searchParams);")
  .replace(response,"subjects: subjects2, ...historyState, nextPoints,");
writeFileSync(output,patched,{flag:"wx"});
