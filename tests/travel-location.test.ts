import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {nearbyCity,type TravelCity} from "../src/domain/travel-location";

test("travel locations match the nearby city without a remote lookup",()=>{
 const cities:TravelCity[]=JSON.parse(readFileSync("public/travel-cities-v1.json","utf8")).cities;
 assert.equal(nearbyCity(cities,43.19,141.002),"日本 · 小樽");
 assert.equal(nearbyCity(cities,43.06,141.35),"日本 · 札幌");
 assert.equal(nearbyCity(cities,31.23,121.47),"中国 · 上海");
 assert.equal(nearbyCity(cities,0,0),undefined);
 assert.equal(nearbyCity(cities,91,141),undefined);
});

test("location matching handles the date line and rejects distant cities",()=>{
 const rows:TravelCity[]=[[5000,-179960,"FJ","甲"],[5000,179850,"FJ","乙"]];
 assert.equal(nearbyCity(rows,5,179.99),"斐济 · 甲");
 assert.equal(nearbyCity(rows,6,179.99),undefined);
});
