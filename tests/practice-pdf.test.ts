// The deployed PDF renderer and Poppler are distribution packages.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { HomeworkStore } from "../src/server/homework/store";
import { ReadingStore } from "../src/server/reading/store";
import { PracticeStore } from "../src/server/practice/store";
import { PracticeHTTP } from "../src/server/practice/http";

test("authenticated worksheet PDF and parent key use A4, Chinese text, and reviewed answers", {skip: !existsSync("/usr/bin/weasyprint")}, async () => {
  const dir = mkdtempSync(join(tmpdir(), "practice-pdf-"));
  const homework = new HomeworkStore(join(dir, "learning")), reading = new ReadingStore(join(dir, "reading"));
  const store = new PracticeStore(homework, reading), api = new PracticeHTTP(store);
  const id = "11111111-1111-4111-8111-111111111112", date = "2026-11-20";
  const questions = Array.from({length:6}, (_,i) => ({
    id:"q"+i, question:i===1?"填写合适的单词。\n（1） Please ____ a book.\n（2） I like to ____.\n作答区：\n（1）____ （2）____":i?"说明理由并写出计算过程。":"在横线上填数：56×__=43×__。",
    estimatedMinutes:2, answer:"ORIGINAL-"+i, explanation:"参考思路",
  }));
  const paper = {subject:"数学",title:"手写练习",questions};
  const correction = {questionId:"q0",expectedAnswer:"CORRECTED",explanation:"家长核对：使用更正后的答案"};
  homework.db.prepare("INSERT INTO practice_tasks(id,date,subject,status,stage,profile,sources,paper,result,actor,created_at,updated_at) VALUES(?,?,?,'graded','completed',?,'[]',?,?,'test',?,?)")
    .run(id,date,paper.subject,'{"grade":4,"semester":1}',JSON.stringify(paper),JSON.stringify({answers:[correction]}),date,date);
  const server=createServer((req,res)=>void api.handle(req,res,{id:"qa",username:"qa",name:"模拟",role:req.headers["x-test-role"]==="parent"?"parent":"child"}));
  try {
    await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
    const address=server.address();assert.ok(address && typeof address==="object");
    const url=`http://127.0.0.1:${address.port}/assistant-api/learning/practice/items/${id}/document?format=pdf`;
    assert.equal((await fetch(url+"&answers=1")).status,403);
    const repeats = await Promise.all(Array.from({length: 4}, async () => {
      const response = await fetch(url);
      assert.equal(response.status, 200);
      return Buffer.from(await response.arrayBuffer());
    }));
    for (const pdf of repeats) assert.deepEqual(pdf, repeats[0]);
    for (const answers of [false,true]) {
      const res=await fetch(url+(answers?"&answers=1":""),{headers:{"x-test-role":answers?"parent":"child"}});
      assert.equal(res.status,200);assert.equal(res.headers.get("content-type"),"application/pdf");
      assert.match(decodeURIComponent(res.headers.get("content-disposition")??""),answers?/参考答案\.pdf/:/练习题单\.pdf/);
      const input=Buffer.from(await res.arrayBuffer());
      assert.equal(input.subarray(0,5).toString(),"%PDF-");
      const text=execFileSync("pdftotext",["-","-"],{input,encoding:"utf8"}).replace(/\s/g,"");
      assert.ok(text.includes("在横线上填数"));assert.ok(text.includes("计算过程"));assert.ok(!text.includes("作答区"));assert.ok(text.includes("Please"));
      assert.equal(text.includes("CORRECTED"),answers);assert.equal(text.includes("ORIGINAL-1"),answers);
      assert.ok(!text.includes("ORIGINAL-0"));
      const info=execFileSync("pdfinfo",["-"],{input,encoding:"utf8"});
      assert.match(info,/Page size:.*A4/);
      if (!answers) {
        const pages=Number(info.match(/Pages:\s+(\d+)/)?.[1]);
        assert.ok(pages>=1&&pages<=2,"typical practice fits one double-sided A4 sheet");
        const firstPage = execFileSync("pdftotext", ["-f","1","-l","1","-","-"], {input,encoding:"utf8"}).replace(/\s/g,"");
        assert.ok(firstPage.includes("在横线上填数"), "first question shares the title page");
      }
    }
  } finally { server.closeAllConnections();server.close();homework.close();reading.close();rmSync(dir,{recursive:true,force:true}); }
});
