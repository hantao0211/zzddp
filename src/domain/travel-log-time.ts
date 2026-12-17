import {previousDay} from "./reading";

// A journal entry can be filed under a different day from when it was written.
export function travelLogTime(createdAt:string|undefined,day:string,today:string,trial=false){
 const ms=createdAt?Date.parse(createdAt):NaN;
 if(!Number.isFinite(ms))return {list:"早前记录",detail:"早前记录"};
 const stamp=new Date(ms+8*3600000).toISOString();
 const recorded=stamp.slice(0,10),clock=stamp.slice(11,16);
 const date=recorded.slice(recorded.slice(0,4)===today.slice(0,4)?5:0).replaceAll("-","/");
 const relative=recorded===today?"今天":recorded===previousDay(today)?"昨天":date;
 const note=trial||recorded===day?"":recorded<day?"提前记录":"补记";
 return {
  list:note?recorded.slice(5).replace("-","/")+" "+note+" · "+clock:clock,
  detail:relative+" "+clock+(note?" · "+note:"")
 };
}
