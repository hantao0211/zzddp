import test from "node:test";
import assert from "node:assert/strict";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {QuestionText, QuestionNote} from "../src/components/question-layout";
import {PracticeResult} from "../src/components/practice-results";
import type {PracticeAnswer,PracticePart} from "../src/domain/practice";

const text="（1）根据音标填空：\nWe ____ /siː/ a bird.\n（2）写出两个字母：____。";

test("question typography renders explicit slots, phonetics and emphasis without interpreting HTML",()=>{
  const html=renderToStaticMarkup(createElement(QuestionText,{text:text+"\n**提示** <img src=x>"}));
  assert.equal(html.match(/class="question-rule"/g)?.length,2);
  assert.equal(html.match(/class="question-sub"/g)?.length,2);
  assert.match(html,/question-ipa">\/siː\//);
  assert.match(html,/<strong>提示<\/strong> &lt;img src=x&gt;/);
  assert.doesNotMatch(html,/<img|<a /);
  const note=renderToStaticMarkup(createElement(QuestionNote,{text:"19/20 + 1/20 = 1，a_b"}));
  assert.match(note,/19\/20 \+ 1\/20 = 1，a_b/);
  assert.doesNotMatch(note,/question-rule|question-ipa/);
});

test("only matching, complete subquestion positions are interleaved, and hiding grades removes the answers",()=>{
  const first:PracticePart={sub:1,blank:1,verdict:"wrong",studentAnswer:"sea",expectedAnswer:"see",explanation:"",confidence:"high",evidenceIds:[]};
  const second:PracticePart={...first,sub:2,verdict:"blank",studentAnswer:"",expectedAnswer:"ee"};
  const render=(parts:PracticePart[],visible=true)=>{
    const answer:PracticeAnswer={...first,questionId:"q",parts};
    return renderToStaticMarkup(createElement(PracticeResult,{answer,question:text,number:1,visible}));
  };
  assert.match(render([second,first]),/sea[\s\S]*写出两个字母[\s\S]*未答题/);
  assert.match(render([first]),/写出两个字母[\s\S]*sea/);
  assert.match(render([first,{...second,sub:3}]),/写出两个字母[\s\S]*sea/);
  assert.doesNotMatch(render([second,first],false),/sea|未答题|应填/);
});
