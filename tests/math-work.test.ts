import assert from "node:assert/strict";
import test from "node:test";
import { checkMathWork } from "../src/domain/math-work";
import { AI_INSTRUCTIONS } from "../src/domain/ai-contracts";

test("初批、独立盲核和小练习都要求保留作答并逐式验算", () => {
  for (const task of ["grade_homework","verify_homework_grading","grade_practice"] as const) {
    assert.match(AI_INSTRUCTIONS[task], /逐式验算/);
    assert.match(AI_INSTRUCTIONS[task], /不替孩子补写/);
  }
});

test("复核算式考虑运算顺序、括号和小数，不按末尾数字投票", () => {
  function verify(lhs: string, rhs: string) {
    const observation = {studentAnswer:lhs+"="+rhs+"（元）。答：还剩"+rhs+"元。",expectedAnswer:rhs+"元",confidence:"high",verdict:"correct"};
    return checkMathWork("还剩多少元？",observation,observation);
  }
  for (const [left,right] of [["0.1+0.2","0.3"],["12-2×3","6"],["(12-2)×3","30"],["24÷3÷2","4"],["5÷2","2.5"]])
    assert.equal(verify(left,right),"verified",left);
  for (const [left,right] of [["0.1+0.2","3"],["12-2×3","30"],["(12-2)×3","6"],["24÷3÷2","16"],["1÷0","0"]])
    assert.equal(verify(left,right),"conflict",left);
  for (const left of ["12--2","(2+3","x+3","1+1".repeat(50),"1 2+3","3+?"])
    assert.equal(verify(left,"5"),"unknown",left);
});

test("答句单位括号、还需要和还要只在题干目标相符时等价",()=>{
  const read=(studentAnswer:string,expectedAnswer="5天")=>({studentAnswer,expectedAnswer,verdict:"correct",confidence:"high"});
  const a=read("（90－2×20）÷10＝5（天）；答：完成任务还需要5天。");
  const b=read("(90-2×20)÷10=5(天)；答：完成任务还要5(天)");
  assert.equal(checkMathWork("完成任务还要多少天？",a,b),"verified");
  for (const change of ["已经用5天","还要6天","还要5小时","还要5(天","还要5天以上"])
    assert.notEqual(checkMathWork("完成任务还要多少天？",a,read(b.studentAnswer.replace("还要5(天)",change))),"verified");
  assert.notEqual(checkMathWork("原计划用多少天？",a,b),"verified");
  const books=read("12×5×3＝180（本）。答：一共有180本书。","180本");
  const other=read("12×5×3＝180（本）。答：共有180本图书。","180本");
  assert.equal(checkMathWork("书架上一共有多少本图书？",books,other),"verified");
  assert.notEqual(checkMathWork("书架上一共有多少本图书？",books,{...other,studentAnswer:other.studentAnswer.replace("图书","练习册")}),"verified");
});

test("面积横式和旁边的竖式可换行换序，不能忽略部分积或实际单位",()=>{
  const read=(studentAnswer:string)=>({studentAnswer,expectedAnswer:"240平方米",verdict:"correct",confidence:"high"});
  const stem="花圃的面积是多少平方米？";
  const a=read("（12×25）－12×5＝240m²；竖式：12×20，部分积依次为0、24，积为240；答：花圃的面积是240m²。");
  const b=read("竖式：12×20，部分积为0、24，结果为240；12×25－12×5＝240（平方米）；答：花圃的面积是240平方米。");
  const c=read("12×25－12×5＝240（m²）；竖式12×20：0、24、240；答：花圃的面积是240㎡。");
  for(const r of [b,c])assert.equal(checkMathWork(stem,a,r),"verified");
  for(const bad of ["0、25、240","1、24、240","0、24、241","0、24、?"])
    assert.notEqual(checkMathWork(stem,a,read(c.studentAnswer.replace("0、24、240",bad))),"verified");
  for(const bad of ["cm²","米","m2"])assert.notEqual(checkMathWork(stem,a,read(c.studentAnswer.replace("m²",bad))),"verified");
  assert.notEqual(checkMathWork(stem,a,read(c.studentAnswer.replace(/竖式.*；答/u,"答"))),"verified");
});
