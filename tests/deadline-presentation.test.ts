import test from "node:test";
import assert from "node:assert/strict";
import {deadlineDisplayTime,deadlineTierPresentation,nextDeadlineDisplayRefresh} from "../src/domain/deadline-presentation";
import type {HomeworkDeadlineStatus} from "../src/domain/homework-deadlines";
const at=(date:string)=>Date.parse(date+"+08:00");
const tier="2026-12-11T22:00:00+08:00";
const value:HomeworkDeadlineStatus={name:"模拟限时奖励",state:"open",points:2,deadline:tier,tiers:[{deadline:tier,points:2},{deadline:"2026-12-12T22:00:00+08:00",points:1}]};
test("relative labels follow Shanghai date across midnight and year boundaries",()=>{
 const now=at("2026-12-11T23:59:59");assert.equal(deadlineDisplayTime(tier,now),"今日 22:00");assert.equal(deadlineDisplayTime("2026-12-12T14:00:00Z",now),"明日 22:00");assert.equal(deadlineDisplayTime("2026-12-13T22:00:00+08:00",now),"2026/12/13 22:00");assert.equal(deadlineDisplayTime("2027-01-01T00:00:00+08:00",at("2026-12-31T23:59:59")),"明日 00:00");assert.equal(deadlineDisplayTime(tier,at("2026-12-12T00:00:00")),"2026/12/11 22:00");
});
test("expired tiers respect exact cutoff while earned and timely submissions retain qualification",()=>{
 assert.equal(deadlineTierPresentation(value,tier,at("2026-12-11T21:59:59")).expired,false);
 assert.deepEqual(deadlineTierPresentation(value,tier,at("2026-12-11T22:00:00")),{expired:true,label:"已失效"});
 for(const state of ["earned","waiting"] as const)assert.equal(deadlineTierPresentation({...value,state},tier,at("2026-12-13T22:00:00")).expired,false);
 assert.match(deadlineTierPresentation({...value,state:"unknown"},tier,at("2026-12-13T22:00:00")).label,/资格待核对/);
});
test("open pages update at the next cutoff and midnight instead of waiting for reload",()=>{
 assert.equal(nextDeadlineDisplayRefresh(at("2026-12-11T21:59:59"),[tier]),1000);
 assert.equal(nextDeadlineDisplayRefresh(at("2026-12-11T23:59:59"),[tier]),1000);
 assert.equal(nextDeadlineDisplayRefresh(at("2026-12-11T20:00:00"),[tier]),60000);
});
