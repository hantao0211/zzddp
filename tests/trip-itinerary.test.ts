import test from "node:test";
import assert from "node:assert/strict";
import {tripItinerary} from "../src/domain/trip-itinerary";

test("dated Markdown itineraries are grouped by day without table syntax or dummy lodging",()=>{
 const text=["| 日期 | 行程安排 | 住宿 |","|:---|---|---:|",
  ...Array.from({length:12},(_,i)=>`| 2/${i+2} | 车站 → 第 ${i+1} 站，游览 | ${i===11?"—":"小屋"} |`)].join("\r\n");
 const result=tripItinerary("2027-02-02","2027-02-13",text);
 assert.equal(result.scheduled,12);
 assert.deepEqual(result.days[1],{date:"2027-02-03",number:2,activities:["车站 → 第 2 站，游览"],stays:["小屋"]});
 assert.deepEqual(result.days[11].stays,[]);
 assert.deepEqual(result.notes,[]);
});
test("plain dates, repeated dates, day numbers and undated notes across a year boundary",()=>{
 const result=tripItinerary("2026-12-31","2027-01-03","备好围巾\n12月31日（周四） 看雪\n1/1 滑雪，住宿：小屋\n2027-01-01 下午休息\n第3天：徒步\n住宿：山庄\n2/1 留在备注");
 assert.deepEqual(result.days.map(d=>d.activities),[["看雪"],["滑雪","下午休息"],["徒步"],[]]);
 assert.deepEqual(result.days.map(d=>d.stays),[[],["小屋"],["山庄"],[]]);
 assert.deepEqual(result.notes,["备好围巾","2/1 留在备注"]);
});
test("spreadsheet columns, unformatted notes, invalid dates and explicit years",()=>{
 const result=tripItinerary("2027-02-01","2027-02-02","日期\t酒店\t活动\n2/2\t住处乙\t划船\n2/1\t旅馆甲\t逛古镇\n2026-02-01 其他年份\n2/29 无效日期");
 assert.deepEqual(result.days[0].stays,["旅馆甲"]);
 assert.deepEqual(result.days[1].activities,["划船"]);
 assert.deepEqual(result.notes,["2026-02-01 其他年份","2/29 无效日期"]);
 assert.deepEqual(tripItinerary("2027-02-01","2027-02-01","读一首诗").notes,["读一首诗"]);
});

test("both old and new stay labels identify the lodging column and separate notes",()=>{
 for(const label of ["住宿","入住"]){
  const plan=`| 日期 | ${label} | 行程安排 |\n| 2/2 | 山庄 | 滑雪 |\n2/3 徒步\n${label}：小屋`;
  const {days}=tripItinerary("2027-02-02","2027-02-03",plan);
  assert.deepEqual(days.map(d=>d.stays),[["山庄"],["小屋"]]);
  assert.deepEqual(days.map(d=>d.activities),[["滑雪"],["徒步"]]);
 }
});
