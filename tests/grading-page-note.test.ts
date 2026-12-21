import assert from "node:assert/strict";
import test from "node:test";
import { gradingPageNote } from "../src/domain/grading-page-note";

test("page notes group both old and new location labels without repeating the verifier prefix",()=>{
  const intro="这页有两段练习。本次按familyRules检查已写内容。";
  const note=intro+"；"+["左上标题：春游","右下第一行：甲；乙","主图左上标题：春游","左上第二行：小河旁","右下第二行：时间 7:30"]
    .map(s=>"尚未完整识别："+s).join("；");
  assert.deepEqual(gradingPageNote(note),{
    observations:["这页有两段练习。","本次按家庭约定检查已写内容。"],
    groups:[
      {location:"左上",entries:[{label:"标题",text:"春游"},{label:"第二行",text:"小河旁"}]},
      {location:"右下",entries:[{label:"第一行",text:"甲；乙"},{label:"第二行",text:"时间 7:30"}]}
    ]
  });
});

test("plain notes, answer blanks and unlocated items survive formatting",()=>{
  assert.deepEqual(gradingPageNote("检查（ ）和()。\n对照原图。"),{observations:["检查（ ）和()。","对照原图。"],groups:[]});
  assert.deepEqual(gradingPageNote("尚未完整识别: 结尾一段；尚未完整识别：第3题（2）: x=4").groups,[
    {location:"其他位置",entries:[{label:"",text:"结尾一段"}]},
    {location:"第3题",entries:[{label:"（2）",text:"x=4"}]}
  ]);
  assert.deepEqual(gradingPageNote(""),{observations:[],groups:[]});
});

test("identical writing in separate locations stays separate and private identifiers are hidden",()=>{
  const note="照片 00000000-0000-0000-0000-000000000000-p1。；尚未完整识别：全图左栏 同一句；尚未完整识别：右栏 同一句";
  const data=gradingPageNote(note);
  assert.doesNotMatch(JSON.stringify(data),/0000/);
  assert.deepEqual(data.groups.map(g=>[g.location,g.entries[0].text]),[["左栏","同一句"],["右栏","同一句"]]);
});
