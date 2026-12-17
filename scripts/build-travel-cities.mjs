// unzip -p cities1000.zip cities1000.txt | node scripts/build-travel-cities.mjs
// https://download.geonames.org/export/dump/cities1000.zip (CC BY 4.0)
import {createInterface} from "node:readline";
import {writeFileSync} from "node:fs";

const cities=[];
const jpNames=new Map([
 ["Chitose","千岁"],["Toyako-onsemmachi","洞爷湖温泉"],["Kutchan","俱知安"],
 ["Niseko Town","二世谷"],["Higashikawa","东川町"],["Shimo-furano","富良野"],
 ["Naka-furano","中富良野"],["Kami-furano","上富良野"]
]);
for await(const line of createInterface({input:process.stdin})){
 const [,name,ascii,aliases,lat,lon,,feature,country,,,,,,population]=line.split("\t");
 if(!/^[A-Z]{2}$/.test(country)||!/^PPL(A[23]?|C)?$/.test(feature))continue;
 if(country==="CN"&&!/^PPL(A[23]?|C)$/.test(feature))continue;
 if(!["JP","CN"].includes(country)&&Number(population)<15000&&!/^PPL(C|A)$/.test(feature))continue;
 const han=aliases.split(",").filter(s=>/^[\p{Script=Han}]{2,12}$/u.test(s));
 const base=han.find(s=>han.includes(s+"市"))??han.find(s=>s.endsWith("市"))??han[0];
 const label=(country==="JP"?jpNames.get(ascii):undefined)??base??name;
 cities.push([Math.round(Number(lat)*1000),Math.round(Number(lon)*1000),country,label]);
}
if(cities.length<20000)throw Error("Incomplete GeoNames input");
const credit="Adapted from GeoNames cities1000, https://www.geonames.org/ (CC BY 4.0 https://creativecommons.org/licenses/by/4.0/). Filtered cities, selected aliases and rounded coordinates.";
writeFileSync("public/travel-cities-v1.json",JSON.stringify({credit,cities}));
