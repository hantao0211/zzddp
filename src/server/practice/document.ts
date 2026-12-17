import {practiceRewardNote,printedPracticeOffer,type PracticeRates,type PracticeOffer} from "../../domain/practice-room";
import {paperMark} from "../../domain/practice-code";
import {practiceSheetCSS} from "../../domain/practice-sheet-layout";
import { handwritingLayout, handwritingCSS } from "../../domain/practice-handwriting";
import {formatPracticeQuestionText} from "../../domain/practice-question-text";
import type {PracticePaper} from "../../domain/practice";
const escape=(value:string)=>value.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]!);
function worksheetQuestion(text: string, subject: string) {
  return handwritingLayout(text, subject).map(({segments,space}) => {
    const content = segments.map(part => {
      if (part.width === undefined) return escape(part.text);
      const blank = `<span class="xb-writing-blank" style="width:${part.width}mm"></span>`;
      return part.parentheses ? escape(part.text[0]) + blank + escape(part.text.slice(-1)) : blank;
    }).join("");
    return `<span class="xb-writing-group" style="padding-bottom:${space}mm">${content}</span>`;
  }).join("");
}
export function practiceDocument(paper:PracticePaper,stage:string,date:string,answers=false,id?:string,trial=false,rules?:PracticeRates,offer?:PracticeOffer){
 const mark=id&&paperMark(id,answers);
 const code=mark?`<svg xmlns="http://www.w3.org/2000/svg" class="xb-paper-code" viewBox="0 0 ${mark.n} ${mark.n}"><path fill="black" d="${mark.d}"/></svg>`:"";
 return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${escape(paper.title)}${answers?" · 参考答案":""}</title><style>${practiceSheetCSS}${handwritingCSS}</style><body class="practice-document-sheet"><header class="practice-document-heading">${code}<p>小步学习 · ${escape(stage)} · ${escape(paper.subject)} · 课内</p><h1>${escape(paper.title)}${answers?" · 参考答案":""}</h1>${id?`<div class="xb-paper-id">卷号 ${escape(id.toUpperCase())}</div>`:""}<p>${escape(date)} · 预计${paper.questions.reduce((n,q)=>n+q.estimatedMinutes,0)}分钟 · ${answers?"与练习题单分开保存":"姓名：____________　实际用时：________"}</p>${!trial&&!answers&&offer?"<p><strong>"+escape(printedPracticeOffer(offer))+"</strong></p>":""}</header>${paper.questions.map((q,i)=>`<article class="${answers?"answers":"xb-worksheet-question"}"><h2>${answers ? (i+1)+". "+escape(formatPracticeQuestionText(q.question)) : worksheetQuestion((i+1)+". "+q.question,paper.subject)}</h2>${answers?`<div class="practice-document-answer"><p><strong>参考答案：</strong>${escape(q.answer)}</p><p><strong>解题思路：</strong>${escape(q.explanation)}</p></div>`:""}</article>`).join("")}<footer class="practice-document-footer">${trial?"测试卷仅供演示，不计入学习记录，不发小脚步。":answers?"参考答案供核对，发现题意或答案有疑问可请家长复核。":escape(practiceRewardNote(rules))}</footer></body></html>`;}
