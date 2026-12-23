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
