import test from "node:test";
import assert from "node:assert/strict";
import {gardenSeason} from "../src/domain/garden-season";

test("garden scenery follows the selected month independently of school holidays",()=>{
 const expected=["winter","winter","spring","spring","spring","summer","summer","summer","autumn","autumn","autumn","winter"];
 for(const year of [2026,2027,2028]){
  expected.forEach((season,index)=>{
   const month=String(index+1).padStart(2,"0");
   const last=new Date(Date.UTC(year,index+1,0)).getUTCDate();
   for(const day of ["01",last])assert.equal(gardenSeason(`${year}-${month}-${day}`),season);
  });
 }
});
