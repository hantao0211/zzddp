// Extend the verified v80 bundle without releasing unrelated archived grading changes.
import {build,transform} from "esbuild";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync} from "node:fs";

const [input,output]=process.argv.slice(2);
let service=readFileSync(input,"utf8");
if(createHash("sha256").update(service).digest("hex")!=="dbab1d76049bd509d4583705238b5276feb2192c52513f55ebb4a81258a18cd8")
  throw Error("Expected verified v80 service");
function replaceOnce(before,after){
  if(!before||service.split(before).length!==2)throw Error("Unexpected service block: "+before.slice(0,60));
  service=service.replace(before,()=>after);
}
function section(text,start,end,from=0){
  const a=text.indexOf(start,from),b=text.indexOf(end,a+start.length);
  if(a<0||b<0)throw Error("Missing method: "+start);
  return text.slice(a,b);
}

// Use the service's own schemas and error class so existing validation and
// request/error handling keep the same object identities.
const bindings=new Map([
  ["zod","export const z=existingPractice.z;"],
  ["../../domain/practice","export const PracticePaperSchema=existingPractice.PracticePaperSchema;"],
  ["../../domain/ai-contracts","export const PracticeVerificationSchema=existingPractice.PracticeVerificationSchema;"],
  ["../homework/store","export const HomeworkError=existingPractice.HomeworkError;"],
]);
const module=await build({
  entryPoints:["src/server/practice/generation.ts"],bundle:true,platform:"node",target:"node22",
  format:"iife",globalName:"practiceGeneration",write:false,
  plugins:[{name:"bind-service",setup(ctx){
    ctx.onResolve({filter:/.*/},args=>bindings.has(args.path)?{path:args.path,namespace:"service"}:undefined);
    ctx.onLoad({filter:/.*/,namespace:"service"},args=>({contents:bindings.get(args.path)}));
  }}],
});
const marker="var PracticeStore = class {";
replaceOnce(marker,"const existingPractice={z:external_exports,PracticePaperSchema,PracticeVerificationSchema,HomeworkError};\n"+
  module.outputFiles[0].text+"\nconst {canRetryPractice,previousPracticeDraft}=practiceGeneration;\n"+marker);
const store=readFileSync("src/server/practice/store.ts","utf8");
for(const [start,end,liveStart,liveEnd] of [
  [" claim(){"," savePaper(","  claim() {","  savePaper("],
  [" retry(id:string,viewer:Viewer)"," manualComplete(","  retry(id2, viewer) {","  manualComplete("],
]){
  const method=section(store,start,end);
  const js=await transform("class PracticeMethods {"+method+"\n}",{loader:"ts",target:"node22"});
  replaceOnce(section(service,liveStart,liveEnd,service.indexOf(marker)),js.code.slice(js.code.indexOf("{")+1,js.code.lastIndexOf("}")));
}
replaceOnce('rewardPoints: expired ? 0 : nextPoints, rewardEligible: !expired && r.rewarded === null && nextPoints > 0, retryAllowed: r.status === "failed" && r.attempts < 2,',
  'rewardPoints: expired || !p ? 0 : nextPoints, rewardEligible: !!p && !expired && r.rewarded === null && nextPoints > 0, retryAllowed: canRetryPractice(r),');
const worker=service.indexOf("var PracticeWorker = class {");
replaceOnce(section(service,"      row = this.store.homework.transaction(", "      if (!row) {",worker),"      row = this.store.claim();\n");
replaceOnce("await this.generate(row, ai);","await practiceGeneration.generatePractice(this.store,this.materials,this.execution,row,ai);");
replaceOnce(section(service,"      if (row) this.store.fail(row,", "      return !!row;",worker),
  "      if (row) this.store.fail(row,practiceGeneration.practiceFailure(row,e));\n");
replaceOnce(section(service,"  async generate(row, ai) {","  async grade(row, ai) {",worker),"");
writeFileSync(output,service,{flag:"wx"});
