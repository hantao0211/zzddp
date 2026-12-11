import type {HomeworkDeadlineStatus} from "./homework-deadlines";
const shanghaiDate=(time:number)=>new Date(time+8*3600000).toISOString();
export function deadlineDisplayTime(value:string,now:number){
 const date=shanghaiDate(Date.parse(value)),today=shanghaiDate(now).slice(0,10),tomorrow=shanghaiDate(now+86400000).slice(0,10),day=date.slice(0,10);
 return `${day===today?"今日":day===tomorrow?"明日":day.split("-").map(Number).join("/")} ${date.slice(11,16)}`;
}
export function deadlineTierPresentation(value:HomeworkDeadlineStatus,deadline:string,now:number){
 const secured=value.state==="earned"||value.state==="waiting";
 if(secured&&value.deadline===deadline)return{expired:false,label:value.state==="earned"?"已到账":"待确认，资格保留"};
 if(secured)return{expired:true,label:"未采用"};
 if(now>=Date.parse(deadline))return{expired:true,label:value.state==="unknown"?"截止已过，资格待核对":"已失效"};
 return{expired:false,label:""};
}
/** Refresh on a cutoff or Shanghai midnight, including a tab left open overnight. */
export function nextDeadlineDisplayRefresh(now:number,deadlines:string[]){
 const midnight=Date.parse(shanghaiDate(now).slice(0,10)+"T00:00:00+08:00")+86400000;
 return Math.max(1,Math.min(60000,midnight-now,...deadlines.map(Date.parse).filter(t=>t>now).map(t=>t-now)));
}
