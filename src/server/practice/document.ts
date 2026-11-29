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
export function practiceDocument(paper:PracticePaper,stage:string,date:string,answers=false){return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${escape(paper.title)}${answers?" · 参考答案":""}</title><style>${handwritingCSS}@page{size:A4;margin:18mm}*{box-sizing:border-box}body{font-family:"Songti SC","SimSun","WenQuanYi Zen Hei",sans-serif;font-size:16px;line-height:1.8;max-width:760px;margin:24px auto;padding:0 20px;color:#222;background:white}h1{font-size:25px;margin:0 0 8px}header{border-bottom:2px solid #444;padding-bottom:14px}header p{margin:5px 0;font-size:14px}article{margin-top:22px}article.answers{break-inside:avoid}article h2{font-size:17px;white-space:pre-wrap;font-weight:500}article h2{overflow-wrap:anywhere}article.xb-worksheet-question{border-bottom:1px dashed #aaa}.text{white-space:pre-wrap}footer{font-size:12px;border-top:1px solid #aaa;margin-top:26px;padding-top:8px}@media print{body{max-width:none;margin:0;padding:0}}@media(prefers-color-scheme:dark){body{color:#222;background:white}}</style><header><p>小步学习 · ${escape(stage)} · ${escape(paper.subject)} · 课内</p><h1>${escape(paper.title)}${answers?" · 参考答案":""}</h1><p>${escape(date)} · 预计${paper.questions.reduce((n,q)=>n+q.estimatedMinutes,0)}分钟 · ${answers?"与练习题单分开保存":"姓名：____________　实际用时：________"}</p></header>${paper.questions.map((q,i)=>`<article class="${answers?"answers":"xb-worksheet-question"}"><h2>${answers ? (i+1)+". "+escape(formatPracticeQuestionText(q.question)) : worksheetQuestion((i+1)+". "+q.question,paper.subject)}</h2>${answers?`<p class="text"><b>参考答案：</b>${escape(q.answer)}</p><p class="text"><b>解题思路：</b>${escape(q.explanation)}</p>`:""}</article>`).join("")}<footer>按当前学习阶段与课内错题设计。${answers?"参考答案供核对，发现题意或答案有疑问可请家长复核。":"认真尝试即可，不必为了奖励追求全对。做完后回到这份小练习上传答卷。"}</footer></html>`;}
