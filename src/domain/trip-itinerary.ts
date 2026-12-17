import {addDays} from "./growth-economy";

export type ItineraryDay={date:string;number:number;activities:string[];stays:string[]};
const stayHeading=/^(入住|住宿|住处|住哪儿|酒店|住宿地点|住宿地|住宿安排|入住酒店)$/;
const dateHeading=/^(日期|时间|天数|日程|行程日期|第几天|day)$/i;
const clean=(s:string)=>s.trim().replace(/\*\*|__/g,"").replace(/<br\s*\/?>/gi,"\n").trim();
const filled=(s:string)=>!!s&&!/^[-—–－]+$/.test(s);
function parsePrefix(text:string){
 const input=text.replace(/^(?:[-*•]\s+|#+\s*)/,"");
 const m=input.match(/^(?:(20\d{2})[年.\/-])?(\d{1,2})[月.\/-](\d{1,2})(?!\d)日?/);
 const n=input.match(/^(?:第\s*(\d+)\s*天|d(?:ay)?\s*(\d+))(?!\d)/i);
 const key=m?{year:m[1],md:m[2].padStart(2,"0")+"-"+m[3].padStart(2,"0")}:undefined;
 const token=m||n;
 if(!token)return;
 const rest=input.slice(token[0].length).replace(/^\s*[（(]?(?:周|星期)[一二三四五六日天][）)]?/,"").replace(/^\s*[:：、，,\-—]?\s*/,"");
 return {key,index:n?Number(n[1]||n[2]):0,rest};
}

// Interpret the original note on read. Never rewrite the family's source text.
export function tripItinerary(start:string,end:string,plan:string){
 const length=Math.round((Date.parse(end)-Date.parse(start))/86400000)+1;
 const days:ItineraryDay[]=Array.from({length:length<=140?length:0},(_,i)=>({date:addDays(start,i),number:i+1,activities:[],stays:[]}));
 const notes:string[]=[];
 let headings:string[]=[];
 let current:ItineraryDay|undefined;
 for(const raw of plan.split(/\r?\n/)){
  const line=clean(raw);
  if(!line)continue;
  const table=/[|｜\t]/.test(line);
  const cells=table?line.replace(/^[|｜]|[|｜]$/g,"").split(/[|｜\t]/).map(clean):[line];
  if(table&&cells.every(c=>/^:?-{2,}:?$/.test(c)))continue;
  if(table&&cells.some(c=>dateHeading.test(c))){headings=cells;current=undefined;continue}
  const dateCol=table?Math.max(0,headings.findIndex(c=>dateHeading.test(c))):0;
  const prefix=parsePrefix(cells[dateCol]??"");
  if(!prefix){
   const overnight=line.match(/^(?:住宿|住|入住|酒店)\s*[:：]\s*(.+)$/);
   if(!table&&overnight&&current){if(filled(overnight[1]))current.stays.push(overnight[1]);continue}
   notes.push(cells.filter(filled).join(" · "));
   continue;
  }
  const key=prefix.key;
  current=key?days.find(d=>d.date.slice(5)===key.md&&(!key.year||d.date.startsWith(key.year))):days[prefix.index-1];
  if(!current){notes.push(cells.filter(filled).join(" · "));continue}
  const row=current;
  cells[dateCol]=prefix.rest;
  cells.forEach((value,i)=>{
   if(!filled(value))return;
   if(stayHeading.test(headings[i]??"")||(!headings.length&&cells.length===3&&i===2)){
    row.stays.push(value);return;
   }
   const stay=value.match(/(?:^|[，,；;。\s])(?:住宿|住|酒店|入住)\s*[:：]\s*(.+)$/);
   if(stay&&filled(stay[1]))row.stays.push(stay[1]);
   const activity=stay?value.slice(0,stay.index).trim():value;
   if(filled(activity))row.activities.push(activity);
  });
 }
 return {days,notes:notes.filter(Boolean),scheduled:days.filter(d=>d.activities.length||d.stays.length).length};
}
