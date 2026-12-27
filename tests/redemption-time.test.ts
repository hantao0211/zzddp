import {test} from "node:test";
import assert from "node:assert/strict";
import {redemptionTime} from "../src/components/reward-terms";

test("redemption applications use Beijing dates and a 24-hour clock including seconds",()=>{
  assert.equal(redemptionTime("2026-12-31T16:00:07.987Z"),"2027/1/1 00:00:07");
  assert.equal(redemptionTime("2026-12-25T09:08:06+08:00"),"2026/12/25 09:08:06");
  assert.equal(redemptionTime("2026-12-25T15:59:59Z"),"2026/12/25 23:59:59");
});

test("no invented midnight for date-only or unavailable redemption history",()=>{
  assert.equal(redemptionTime("2026-01-02"),"2026/1/2");
  assert.equal(redemptionTime(""),"时间未记录");
});
