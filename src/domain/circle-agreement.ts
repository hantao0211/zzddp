import type { GradingReading } from "./grading";
type Observation=Pick<GradingReading,"verdict"|"confidence"|"studentAnswer"|"expectedAnswer">;
const compact=(text:string)=>text.normalize("NFKC").replace(/[\s，,、。;；()（）]/gu,"").replace(/(?<!\d)\.|\.(?!\d)/g,"");
const lengthPattern="([0-9]{1,6}(?:\\.[0-9]{1,4})?)(mm|cm|dm|m|毫米|厘米|分米|米)";
function lengthValue(number:string,unit:string){
 const parts=number.split("."),scale=10n**BigInt(parts[1]?.length??0),factor=({mm:1n,cm:10n,dm:100n,m:1000n,"毫米":1n,"厘米":10n,"分米":100n,"米":1000n} as Record<string,bigint>)[unit];
 let n=BigInt(parts.join(""))*factor,d=scale;if(n<=0n)return "";let a=n,b=d;while(b){[a,b]=[b,a%b];}return String(n/a)+"/"+String(d/a);
}
type CircleTarget={center:string;through?:string;radius?:string;length?:string};
function targetCircle(stem:string):CircleTarget|null{
 const match=/^(?:请)?(?:用圆规)?以(?:点)?([A-Z])(?:点)?为圆心(?:以)?(?:线段)?([A-Z]{2})(?:的)?(?:长|长度)?为半径画(?:出)?(?:一|1)?(?:个)?圆$/.exec(compact(stem));
 if(!match){
  const numeric=new RegExp("^(?:请)?(?:用圆规)?以(?:点)?([A-Z])(?:点)?为圆心画(?:出)?(?:一|1)?(?:个)?半径为"+lengthPattern+"的圆$").exec(compact(stem));
  if(!numeric)return null;const length=lengthValue(numeric[2],numeric[3]);return length?{center:numeric[1],length}:null;
 }
 const [,center,radius]=match;
 if(radius[0]===radius[1]||!radius.includes(center))return null;
 return {center,through:radius[0]===center?radius[1]:radius[0],radius:[...radius].sort().join("")};
}
// Consume only explicit positive facts. Unrecognised extra constraints stay unresolved.
function describesCircle(text:string,target:NonNullable<ReturnType<typeof targetCircle>>){
 let rest=compact(text);if(!rest.includes("圆"))return false;
 const centers:string[]=[],points:string[]=[],radii:string[]=[],lengths:string[]=[];
 rest=rest.replace(/以(?:点)?([A-Z])(?:点)?为圆心|圆心(?:为|是|位于|在)([A-Z])(?:点)?/g,(_,a:string,b:string)=>{centers.push(a||b);return "";});
 rest=rest.replace(/(?:经)?过([A-Z])点|([A-Z])点(?:在|位于|落在)圆(?:周上|周|上)/g,(_,a:string,b:string)=>{points.push(a||b);return "";});
 rest=rest.replace(/(?:以)?(?:线段)?([A-Z]{2})(?:的)?(?:长度|长)?(?:为|作为|作|是)半径|半径(?:为|是|等于)([A-Z]{2})/g,(_,a:string,b:string)=>{radii.push([...(a||b)].sort().join(""));return "";});
 rest=rest.replace(new RegExp("半径(?:为|是|等于|标为)?"+lengthPattern,"g"),(_,number:string,unit:string)=>{lengths.push(lengthValue(number,unit));return "";});
 rest=rest.replace(new RegExp("并标有[“\"]"+lengthPattern+"r[”\"]","g"),(_,number:string,unit:string)=>{lengths.push(lengthValue(number,unit));return "";});
 rest=rest.replace(/连接圆心与圆周并标注|已经|已画出|画出了|画出|画了|一个|所画|图中|可见|已|画|的|圆周|圆/g,"");
 return !rest&&centers.length>0&&centers.every(c=>c===target.center)&&(target.length?lengths.length>0:points.length>0||radii.length>0)
  &&points.every(p=>p===target.through)&&radii.every(r=>r===target.radius)&&lengths.every(n=>!!n&&n===target.length);
}
export const isCircleDrawingQuestion=(stem:string)=>targetCircle(stem)!==null;

/** Same single circle: centre + radius segment, or the equivalent point on its circumference. */
export function circleDrawingAgreement(stem:string,...readings:Observation[]){
 const target=targetCircle(stem);
 return !!target&&readings.length>=2&&readings.some(r=>r.confidence==="high")&&readings.every(r=>
  r.verdict==="correct"&&r.confidence!=="low"&&describesCircle(r.studentAnswer,target)&&describesCircle(r.expectedAnswer,target));
}
