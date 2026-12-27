import assert from "node:assert/strict";
import test from "node:test";
import {RewardTimerAlertTracker} from "../src/domain/reward-timer-alert";
import type {RewardTimerView} from "../src/domain/reward-timer";
const start=Date.parse("2026-12-12T00:00:00Z");
function row(state:RewardTimerView['state'],left=60000,id="a") {return{id,rewardTitle:"模拟游戏",timer:{state,durationMinutes:1,remainingMs:left,observedAt:new Date(start).toISOString(),endsAt:state==='running'?new Date(start+left).toISOString():null,version:1,canControl:true}};}
test('historical finished and already expired timers do not ring on first load',()=>{const t=new RewardTimerAlertTracker();assert.deepEqual(t.accept([row('finished',0),row('running',0,'b')],start),[]);assert.equal(t.nextDeadline(),Infinity)});
test('confirmed completion rings once, including server finishing before client clock',()=>{const t=new RewardTimerAlertTracker();t.accept([row('running')],start);assert.equal(t.nextDeadline(),start+60000);assert.equal(t.accept([row('finished',0)],start+59990).length,1);assert.deepEqual(t.accept([row('finished',0)],start+61000),[])});
test('pause and cancellation remove watches; resume installs new deadline',()=>{const t=new RewardTimerAlertTracker();t.accept([row('running')],start);assert.deepEqual(t.accept([row('paused',20000)],start+100000),[]);assert.equal(t.nextDeadline(),Infinity);t.accept([row('running',120000)],start+100000);assert.equal(t.nextDeadline(),start+120000);assert.deepEqual(t.accept([],start+130000),[])});
test('timer corrections replace deadline; separate redemptions finish independently',()=>{const t=new RewardTimerAlertTracker();t.accept([row('running'),row('running',120000,'b')],start);t.accept([row('running',180000),row('running',120000,'b')],start+59000);assert.equal(t.accept([row('running',180000),row('running',120000,'b')],start+120000)[0].id,'b');assert.equal(t.nextDeadline(),start+180000)});
test('ready/waiting timers never notify; fresh account/session has no prior watches',()=>{const t=new RewardTimerAlertTracker();assert.deepEqual(t.accept([row('ready'),row('waiting',60000,'b')],start+100000),[]);assert.deepEqual(new RewardTimerAlertTracker().accept([row('finished',0)],start+100000),[])});
test("manual full-use does not play the end-of-countdown sound",()=>{
 const tracker=new RewardTimerAlertTracker();
 tracker.accept([row("running")],start);
 const done=row("finished",0);
 assert.deepEqual(tracker.accept([{...done,timer:{...done.timer,finishedByParent:true}}],start+1000),[]);
 assert.equal(tracker.nextDeadline(),Infinity);
});
