import test from "node:test";
import assert from "node:assert/strict";
import {travelLogTime} from "../src/domain/travel-log-time";

test("travel log relative dates use the Beijing creation day, not the itinerary day",()=>{
 const today="2027-01-01";
 assert.deepEqual(travelLogTime("2026-12-31T16:01:00Z",today,today),{list:"00:01",detail:"今天 00:01"});
 assert.equal(travelLogTime("2026-12-31T11:14:00Z","2026-12-31",today).detail,"昨天 19:14");
 assert.deepEqual(travelLogTime("2026-12-31T11:14:00Z","2027-02-02",today),{list:"12/31 提前记录 · 19:14",detail:"昨天 19:14 · 提前记录"});
 assert.equal(travelLogTime("2026-12-30T11:14:00Z","2026-12-20",today).detail,"2026/12/30 19:14 · 补记");
 assert.equal(travelLogTime("2027-01-01T11:14:00Z",today,"2027-02-05").detail,"01/01 19:14");
 assert.equal(travelLogTime(undefined,today,today).detail,"早前记录");
 assert.equal(travelLogTime("invalid",today,today).list,"早前记录");
});
