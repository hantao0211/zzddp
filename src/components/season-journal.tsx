"use client";
import {useEffect,useState,useRef,type ReactNode} from "react";
import {MapPinned,Plus,ArrowLeft,Award,CalendarDays,CheckCircle2,Footprints,Flag,Gift,Flower2,NotebookPen,BookOpen,Camera,ChevronRight,RefreshCw,PenLine} from "lucide-react";
import {dailyRates,dayRateLabels,seasonCards,seasonDayResult,repairDifference,planDay,workSubjects,workSubject,workHeading,SprintSchema,sprintWindow,type SprintActivity,CalendarSchema,seasonActive,seasonMode,seasonWeekly,stageInfo,currentStage,examStart,subjects,buildPlan,draftSchema,emptyWork,modes,newCalendar,type Calendar,type Draft,type PlanTask,type Season,type SeasonView} from "@/domain/season";
import {scheduleDates,type Schedule} from "@/domain/season-schedule";
import {addDays} from "@/domain/growth-economy";
import {shanghaiDay} from "@/domain/homework";
import {homeworkPost,homeworkRequest,uploadHomework} from "@/services/homework-gateway";
import {prepareChatPhoto} from "@/services/chat-photo";
import {PhotoActions} from "./photo-input";
import {PhotoPreviewButton} from "./photo-preview";
import {RewardCelebration} from "./reading-achievements";
import {savedTripsForDay} from "@/domain/season-travel";
import {DeleteTrip,HolidayTrips,SavedTrips,TripEditor} from "./holiday-trips";
import {HolidayGoals} from "./holiday-goals";
import css from "./season-journal.module.css";

const endpoint="/practice/season";
const md=(d:string)=>d.slice(5).replace("-","/");
type Save=(action:string,data?:Record<string,unknown>)=>Promise<boolean>;
type Block={trial?:boolean;s:Season;parent:boolean;save:Save;v:SeasonView};
function Points({n}:{n:number}){return <b className={css.points}><Footprints size={16}/>+{n}</b>}
function DateField({label,value,set,disabled=false}:{label:string;value:string;set:(d:string)=>void;disabled?:boolean}){
 return <label>{label}<input type="date" disabled={disabled} value={value} onChange={e=>set(e.target.value)}/></label>
}
function Num({label,value,set,min=0,max=100,disabled=false}:{label:string;value:number;set:(v:number)=>void;min?:number;max?:number;disabled?:boolean}){
 return <label>{label}<input type="number" min={min} max={max} inputMode="numeric" disabled={disabled} value={Number.isNaN(value)?"":value} onChange={e=>set(e.target.valueAsNumber)}/></label>
}
function Button({children,click,main=false,disabled=false}:{children:ReactNode;click:()=>void;main?:boolean;disabled?:boolean}){
 return <button type="button" className={"button compact "+(main?"primary":"secondary")} disabled={disabled} onClick={click}>{children}</button>
}
function Gallery({photos}:{photos?:string[]}){return photos?.length?<div className={css.row}>{photos.map((p,i)=><PhotoPreviewButton key={p} src={p.startsWith("blob:")?p:"/assistant-api/learning/practice/season-photo/"+p} alt={"原图 "+(i+1)}>查看照片 {i+1}</PhotoPreviewButton>)}</div>:null}
function Pick({files,set}:{files:File[];set:(files:File[])=>void}){
 return <div><PhotoActions count={files.length} add={more=>set([...files,...more])} disabled={false}/>{files.map((f,i)=><div className={css.row} key={i}><small>{i+1}. {f.name}</small><button type="button" className="text-button" onClick={()=>set(files.filter((_,j)=>i!==j))}>移除</button></div>)}</div>
}
function Dates({days,set,label,low,high}:{days:string[];set:(x:string[])=>void;label:string;low:string;high:string}){
 return <div className={css.stack}><label>{label}<input type="date" min={low} max={high} value="" onChange={e=>{if(e.target.value)set([...new Set([...days,e.target.value])].sort())}}/></label>
 {!!days.length&&<div className={css.wrap}>{days.map(d=><button type="button" className="text-button" key={d} aria-label={"移除 "+d} onClick={()=>set(days.filter(a=>a!==d))}>{md(d)} ×</button>)}</div>}</div>
}
export function CalendarEditor({existing,initial,save,trial}:{existing?:Season;initial:Calendar;save:Save;trial?:boolean}){
 const [c,set]=useState(initial);
 const [date,setDate]=useState(c.home);
 const [err,error]=useState("");
 const change=(patch:Partial<Calendar>)=>set({...c,...patch});
 const ex=c.breaks.find(x=>x.date===date);
 const locked=!!existing?.approved;
 const updateBreak=(mode:typeof modes[number],note:string)=>change({breaks:[...c.breaks.filter(b=>b.date!==date),{date,mode,note}].sort((a,b)=>a.date.localeCompare(b.date))});
 return <div className={css.stack}>
 {!trial&&c.kind==="寒假"&&<><strong>寒假安排</strong>
 <div className={css.grid}>{(["home","start","end","back"] as const).map((key,i)=><DateField key={key} label={["居家准备开始","正式放假","假期最后一天","开学恢复课业"][i]} value={c[key]} set={day=>change({[key]:day})}/>)}</div></>}
 <details><summary>特别安排 · {c.breaks.length} 天</summary>
 <div className={css.grid}><DateField label="选择日期" value={date} set={setDate}/><label>当天安排<select value={ex?.mode??""} onChange={e=>e.target.value?updateBreak(e.target.value as typeof modes[number],ex?.note||""):change({breaks:c.breaks.filter(x=>x.date!==date)})}><option value="">跟随日历</option>{modes.map(m=><option key={m}>{m}</option>)}</select></label></div>
 {ex&&<label>活动或提醒<input maxLength={80} placeholder="例如返校领作业" value={ex.note} onChange={e=>updateBreak(ex.mode,e.target.value)}/></label>}
 <div className={css.wrap}>{c.breaks.map(x=><button key={x.date} className="text-button" onClick={()=>setDate(x.date)}>{md(x.date)} {x.mode}</button>)}</div></details>
 {!trial&&<details><summary>期末考期、努力章与寄语</summary>
 {c.exams.map((x,i)=>{
 const patch=(v:Partial<typeof x>)=>{const exams=structuredClone(c.exams);exams[i]={...x,...v};change({exams})};
 return <section key={i} className={css.entry}><strong>{subjects[i]}{x.confirmed?"":" · 预计"}</strong>
 <div className={css.grid}><DateField label="开始" value={x.date} set={date=>patch({date,end:x.end<date?date:x.end})}/><DateField label="结束" value={x.end} set={end=>patch({end})}/></div>
 <div className={css.wrap}><label className={css.tick}><input type="checkbox" checked={x.confirmed} onChange={e=>patch({confirmed:e.target.checked})}/>考期已确定</label><label className={css.tick}><input type="checkbox" checked={x.finished} onChange={e=>patch({finished:e.target.checked})}/>已经考完</label></div>
 <label>努力目标<input value={x.goal} maxLength={100} onChange={e=>patch({goal:e.target.value})}/></label>
 <label>家长寄语<input value={x.letter} maxLength={160} onChange={e=>patch({letter:e.target.value})}/></label></section>
 })}
 <div className={css.grid}><Num label="每科努力章" value={c.effort} set={effort=>change({effort})}/><Num label="期末回顾" value={c.reflection} set={reflection=>change({reflection})}/></div><small>成绩目标仍在课业的考试里程碑设置，已兑现的奖励保留。</small></details>}
 <details open={!existing}><summary>阶段截止与小脚步</summary>
 {c.deadlines.map((d,i)=><div className={css.grid} key={i}><DateField label={"第 "+(i+1)+" 站截止（含）"} disabled={locked} value={d} set={v=>{const deadlines=[...c.deadlines] as Calendar["deadlines"];deadlines[i]=v;change({deadlines})}}/><Num disabled={locked} label="阶段奖励" value={c.prizes[i]} set={v=>{const prizes=[...c.prizes] as Calendar["prizes"];prizes[i]=v;change({prizes})}}/></div>)}
 <h4>{c.kind}每日计划奖励（小脚步）</h4>
 <div className={css.grid}>{(Object.keys(dayRateLabels) as (keyof typeof dayRateLabels)[]).map(k=><Num key={k} disabled={locked} label={dayRateLabels[k]} value={dailyRates(c)[k]} set={n=>change({[k]:n})}/>)}</div>
 <small>{c.kind}作业计划和假期提升计划当天都要有任务。按两类任务全部完成的日期计算，每个计划日只奖励一次。寒假送 2 张补作业卡，暑假送 3 张，补齐后可用卡补到按时档。</small>
 <div className={css.grid}><Num disabled={locked} label="阶段提前奖" value={c.early} set={early=>change({early})}/><Num disabled={locked} label="每次预习" value={c.preview} set={preview=>change({preview})}/><Num label="每日建议分钟" min={10} max={240} value={c.minutes} set={minutes=>change({minutes})}/></div><small>每站提前至少一天可得阶段提前奖。确认计划后锁定阶段日期和奖励。</small></details>
 {err&&<p role="alert">{err}</p>}
 <Button main click={()=>{const result=CalendarSchema.safeParse(c);if(!result.success)return error(result.error.issues[0].message);error("");void save("calendar",{calendar:c})}}>{trial?"应用到本次试用":"保存学习日历"}</Button>
 </div>
}
function Stamps({s,parent,save,v}:{s:Season;parent:boolean;save:Save;v:SeasonView}){
 const c=s.calendar;
 const [which,select]=useState(()=>[0,1,2,3].find(i=>s.stamps[i]?.approved&&!s.stamps[i]?.claimed)??[0,1,2,3].find(i=>!s.stamps[i]?.claimed)??0);
 const x=s.stamps[which],e=c.exams[which],reward=which===3?c.reflection:c.effort;
 const [text,set]=useState(""),[message,say]=useState("");
 const ended=c.exams.every(a=>a.finished||a.confirmed&&v.today>a.end);
 return <section className={css.stack}>
 <div className={css.badges}>{[...subjects,"回顾"].map((n,i)=>{
 const b=s.stamps[i],exam=c.exams[i];
 return <button type="button" key={i} aria-pressed={which===i} onClick={()=>{select(i);set("");say("")}}><span className={b?.claimed?css.claimed:""}>{b?.claimed?<Flower2 size={17}/>:null}{n}</span><small>{b?.claimed?"已盖章":b?.approved?"待领取":b?.returned?"再补充":b?"待确认":exam?.finished||exam?.confirmed&&v.today>exam.end?"已考完":exam?(exam.confirmed?"":"约")+md(exam.date):"考后"}</small></button>
 })}</div>
 <div className={css.rose}>
 <div className={css.row}><strong>{e?.goal||"说说一个进步，再讲懂一道题"}</strong>{!x?.claimed&&<Points n={reward}/>}</div>
 {e&&<small>{subjects[which]} · {e.confirmed?"":"预计 "}{md(e.date)}{e.end!==e.date?"–"+md(e.end):""}{e.finished?" · 已考完":""}</small>}
 {x&&<p>{x.text}</p>}{x?.returned&&<small>{x.returned}</small>}
 {x?.claimed?<strong className={css.note}>{x.message}</strong>:x?.approved?<Button main click={()=>save("stamp",{index:which})}><Gift size={16}/>领取{which===3?"回顾奖励":"努力章"}</Button>:x&&!x.returned?parent?<><textarea aria-label="确认寄语或补充要求" maxLength={160} rows={2} value={message} onChange={e=>say(e.target.value)} placeholder={e?.letter||"写给孩子的话（选填）"}/><div className={css.row}><Button click={()=>save("revise",{index:which,text:message})}>请再补充</Button><Button main click={()=>save("endorse",{index:which,text:message})}>确认达成</Button></div></>:<small>已交给家长，确认后就能领章。</small>:which===3&&!ended?<small>等三科考完再来回顾，预计日期不会自动结束考试。</small>:<>
 <textarea aria-label="我的收获" placeholder="我是怎么做的？有什么新收获？" rows={2} maxLength={600} value={text} onChange={e=>set(e.target.value)}/>
 <Button disabled={!text.trim()} main click={()=>save("effort",{index:which,text})}>交给家长确认</Button></>}
 </div></section>
}

function PlanPhotos({s}:{s:Season}){
 if(!s.scans.length)return null;
 return <details><summary>原图 · {s.scans.length} 张</summary>
 {(["school","student",undefined] as const).map(kind=>{
  const photos=s.scans.filter(id=>s.scanKinds?.[id]===kind);
  return photos.length?<div key={kind??"old"}><strong>{kind==="school"?"作业清单":kind?"我写的计划":"原有资料"}</strong><Gallery photos={photos}/></div>:null;
 })}</details>
}

function WorkFold({initial,summary,children}:{initial:boolean;summary:ReactNode;children:ReactNode}){
 const [open,setOpen]=useState(initial);
 return <details className={css.entry} open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary>{summary}</summary>{children}
 </details>
}

function Planner({s,parent,save,v,trial}:Block){
 const [input,set]=useState<Draft>(s.draft??{work:[emptyWork()],off:[],notes:""});
 const [manual,setManual]=useState(false);
 const [keys,setKeys]=useState(()=>input.work.map((_,i)=>i));
 const nextKey=useRef(keys.length);
 const [rules,setRules]=useState<Record<number,Schedule|undefined>>({});
 const [step,go]=useState(s.proposed?"review":s.planning??(s.draft?"student":"school"));
 const [files,pick]=useState<File[]>([]);
 const c=s.calendar,school=step==="school",review=step==="review";
 const newList=school&&!s.draft?.work.some(w=>w.title.trim());
 const showWork=!newList||manual;
 const low=v.today>c.home?v.today:c.home;
 const ranges=input.work.map((w,i)=>{
  const rule=rules[keys[i]];
  return rule?scheduleDates(c,w,low,[...s.off,...input.off],rule):null;
 });
 const draft={...input,work:input.work.map((w,i)=>({...w,dates:ranges[i]?.dates??w.dates}))};
 const parsed=draftSchema.safeParse(draft);
 const invalid=ranges.findIndex(r=>r?.error);
 const changeStep=(to:"school"|"student"|"review")=>{pick([]);go(to)};
 const rows=draft.work.filter(w=>w.title.trim());
 const scanBase=showWork&&rows.length?draftSchema.safeParse({...draft,work:rows}):null;
 const scan=()=>save("scan",{source:step,files,school:school?files.length:0,draft:scanBase?.data});
 let warnings:string[]=[],error="",tasks=s.proposed??[];
 if(invalid>=0)error=input.work[invalid].title+" 的日期需要调整。";
 else if(parsed.success){
  try{
   const built=buildPlan(c,{...parsed.data,off:[...s.off,...draft.off]},s.tasks,low);
   warnings=built.warnings;if(!s.proposed)tasks=built.tasks;
  }catch(e){error=(e as Error).message}
 }else error="请填好名称、数量和每次用时。";
 const dates=[...new Set(tasks.map(t=>t.date))];
 return <div className={css.stack}>
 <div className={css.steps}>{["作业清单","我来计划","逐日核对"].map((x,i)=><span key={x} aria-current={i===(school?0:review?2:1)?"step":undefined}>{i+1} {x}</span>)}</div>
 {!review&&<section className={school?css.sage:css.lilac}>
 <h3>{school?<><NotebookPen size={18}/> 学校布置了什么？</>:<><PenLine size={18}/> 我的{c.kind}作业安排</>}</h3>
 <p>{school?"拍下作业清单，或手动添加。":"你来定每次做多少，日期可以自动排，不用一天一天选。也可以拍下自己写的计划。"}</p>
 <div className={css.scanBox}>
 <strong>{school?"作业清单":"我写的计划"}{files.length?" · 已选 "+files.length+" 张":""}</strong>
 <Pick files={files} set={pick}/>
 {!!files.length&&<Button main disabled={files.length>3||scanBase?.success===false||invalid>=0} click={scan}>{trial?"留在本页对照填写":school?"识别并追加作业":"按我的计划安排"}</Button>}
 {!!files.length&&<small>{files.length>3?"每次最多选 3 张。":trial?"测试照片只供对照，请手动填写。":"识别后可以修改，核对后再提交。"}</small>}
 </div>
 {newList&&<label className={css.tick}><input type="checkbox" checked={manual} onChange={e=>setManual(e.target.checked)}/>手动添加</label>}
 {newList&&!manual&&rows.length>0&&<small>手填内容已收起，重新勾选可继续编辑。仅识别照片会替换这些内容。</small>}
 </section>}
 <PlanPhotos s={s}/>
 {draft.notes&&<p className={css.sand}>{draft.notes}</p>}
 {!review&&showWork&&<>
 <div className={css.row}><h3>{school?"核对作业总量":"我想这样做"}</h3>
 {!school&&<button className="text-button" onClick={()=>changeStep("school")}>修改作业清单</button>}</div>
 {input.work.map((w,i)=>{
 const patch=(p:Partial<typeof w>)=>set({...input,work:input.work.map((row,j)=>i===j?{...row,...p}:row)});
 const id=keys[i],rule=rules[id],range=ranges[i];
 const apply=(choice?:Schedule,days:string[]=[])=>{setRules({...rules,[id]:choice});patch({dates:days})};
 const high=w.due&&w.due<c.deadlines[2]?w.due:c.deadlines[2];
 const mode=rule?.mode??(w.dates.length?"manual":"auto");
 const chosen=draft.work[i].dates;
 const planned=tasks.filter(t=>t.id.startsWith((s.tasks.length+i)+"-")).map(t=>t.date);
 const count=w.batch>0?Math.ceil(w.count/w.batch):0;
 return <WorkFold key={step+id} initial={i===0||!w.title} summary={<>{i+1}. {workHeading(w)||"填写学校作业"} · 共 {w.count||0} {w.unit}</>}>
 {school?<><div className={css.workName}>
 <label>作业名称<input maxLength={100} placeholder="例如：口算练习册" value={w.title} onChange={e=>patch({title:e.target.value})}/></label>
 <label>科目<select value={w.subject??""} onChange={e=>patch({subject:(e.target.value||undefined) as typeof w.subject})}>
 <option value="">自动选择</option>{workSubjects.map(x=><option key={x} value={x}>{x}</option>)}</select></label></div>
 {!w.subject&&w.title.trim()&&<small>{workSubject(w)?"自动选择了"+workSubject(w)+"，可在上方修改。":"暂时看不出科目，可以手动选，也可以直接保存。"}</small>}
 <div className={css.workRange}><label>单位<select value={w.unit} onChange={e=>patch({unit:e.target.value as typeof w.unit})}>{["页","篇","次","课","项","题"].map(u=><option key={u}>{u}</option>)}</select></label>
 <Num label={"从第几"+w.unit} min={1} max={9999} value={w.from} set={from=>patch({from})}/>
 <Num label={"共几"+w.unit} min={1} max={1000} value={w.count} set={count=>patch({count})}/>
 <DateField label="截止日（选填）" value={w.due||""} set={due=>patch({due:due||null})}/></div>
 <label className={css.tick}><input type="checkbox" checked={w.oral} onChange={e=>patch({oral:e.target.checked})}/>口头或实践作业，完成后打卡</label>
 {draft.work.length>1&&<button className="text-button" onClick={()=>{setKeys(keys.filter(k=>k!==id));set({...input,work:input.work.filter((_,j)=>i!==j)})}}>删除这项</button>}</>:<>
 <div className={css.grid}><Num label={"每次做几"+w.unit} min={1} max={1000} value={w.batch} set={batch=>patch({batch})}/><Num label="每次约几分钟" min={1} max={180} value={w.minutes} set={minutes=>patch({minutes})}/></div>
 <div className={css.schedule} role="group" aria-label="我想哪几天做">
  <button type="button" aria-pressed={mode==="auto"} onClick={()=>apply()}>自动安排</button>
  <button type="button" aria-pressed={mode==="daily"} onClick={()=>apply({mode:"daily",start:rule?.start,end:rule?.end})}>每天做</button>
  <button type="button" aria-pressed={mode==="weekdays"} onClick={()=>apply({mode:"weekdays",start:rule?.start,end:rule?.end})}>周一至周五</button>
 </div>
 {rule&&<div className={css.period}>
  <label>从哪天开始<input type="date" min={low} max={high} value={rule.start||low} onChange={e=>apply({...rule,start:e.target.value})}/></label>
  <label>最晚到哪天<input type="date" min={low} max={high} value={rule.end||high} onChange={e=>apply({...rule,end:e.target.value})}/></label>
 </div>}
 {range?.error?<><small role="alert">{range.error}</small>
 {range.dates.length>0&&range.suggested>w.batch&&<Button click={()=>patch({batch:range.suggested})}>改为每次 {range.suggested} {w.unit}</Button>}</>:<>
 {count>0&&<small>{w.count} {w.unit}，共 {count} 次{planned.length?" · "+md(planned[0])+" 开始，"+md(planned[planned.length-1])+" 做完":""}
 {mode==="manual"?"。已指定 "+chosen.length+" 次"+(chosen.length<count?"，其余自动安排。":"。"):mode==="auto"?"。按空闲时间均匀安排。":"。跳过休息和返校日。"}</small>}</>}
 <details className={css.manual}><summary>自己选日期{mode==="manual"?" · 已选 "+chosen.length+" 天":""}</summary>
  <Dates days={chosen} set={days=>apply(undefined,days)} low={low} high={high} label="指定学习日"/>
  <small>可以只选几天，其余自动安排。点「自动安排」清空指定日期。</small>
 </details>
 </>}
 </WorkFold>
 })}
 {school?<><Button click={()=>{setKeys([...keys,nextKey.current++]);set({...input,work:[...input.work,emptyWork()]})}}>＋ 添加一项学校作业</Button>
 <Button main disabled={!parsed.success||!!files.length} click={()=>save("schoolList",{draft})}>保存清单，安排学校作业</Button></>:<>
 <Dates days={draft.off} set={off=>set({...input,off})} low={low} high={c.end} label="我想休息的日子"/>
 {error&&<small role="alert">{error}</small>}
 <Button main disabled={!!error||!!files.length} click={()=>save("planSave",{draft})}>看我的每日安排</Button></>}
 </>}
 {review&&<>
 <div className={css.sage}><h3>{s.proposed?"待确认的计划":"我的每日安排"}</h3>
 <strong>{dates.length} 个学习日 · {tasks.length} 项作业</strong>
 <small>休息日 {draft.off.map(md).join("、")||"按家庭日历"}。{c.kind}作业和提升任务都完成才有日奖。<DailyRules c={c}/>每站提前至少一天另 +{c.early}。</small>
 {c.deadlines.map((d,i)=>{const count=tasks.filter(t=>t.stage===i).length;return count?<div key={i} className={css.row}><span>第 {i+1} 站 · {md(d)} 前 · {count} 项</span><Points n={c.prizes[i]}/></div>:null})}</div>
 {draft.work.map((w,i)=><small key={i}>{workHeading(w)} · 共 {w.count} {w.unit}，每次 {w.batch} {w.unit}</small>)}
 {error&&!s.proposed&&<small role="alert">{error}</small>}
 {warnings.map((x,i)=><small key={i}>{x}</small>)}
 <details open><summary>逐日核对</summary>{dates.map(date=><div className={css.entry} key={date}><strong>{md(date)} · {tasks.filter(t=>t.date===date).reduce((a,t)=>a+t.minutes,0)} 分钟</strong>{tasks.filter(t=>t.date===date).map(t=><p key={t.id}>{t.title}</p>)}</div>)}</details>
 {trial&&<small>{s.proposed?"现在由你扮演家长。点「家长确认计划」后就可以交作业。":"核对后点「交给家长确认」，在本页就能完成确认。"}</small>}
 {s.proposed?<div className={css.wrap}>{parent?<><Button click={()=>save("return")}>返回修改</Button><Button main click={()=>save("approve")}>家长确认计划</Button></>:<small>已提交，等待家长确认后开始。</small>}</div>:<div className={css.wrap}><Button click={()=>changeStep("student")}>调整计划</Button><Button main disabled={!!error} click={()=>save("draft",{draft})}>交给家长确认</Button></div>}
 </>}
 </div>
}

function Task({t,s,v,parent,save,trial}:{t:PlanTask}&Block){
 const [open,show]=useState(false),[images,set]=useState<File[]>([]),[target,date]=useState(""),[help,note]=useState("");
 const working=seasonActive(s.calendar,v.today);
 const [grade,allow]=useState(true),[grading,notice]=useState("");
 async function sendPaper(files:File[],day:string){
  try{
   await uploadHomework(day,"homework",files,notice,undefined,"curricular");
   notice("照片已交给课业，稍后查看批改。");
   window.dispatchEvent(new Event("xiaobu:homework-updated"));
  }catch{notice("计划已保存，逐题批改未提交。可在课业里补交照片。")}
 }
 async function submit(){
  if(!await save("submit",{task:t.id,files:images}))return;
  if(trial)set([]);
  else if(grade)await sendPaper(images,v.today);
 }
 return <div className={css.entry}>
 <div className={css.row}><div><strong>{t.title}</strong><small>{md(t.date)} · {t.oral?"打卡":"书面"} · 约 {t.minutes} 分钟</small></div>
 {t.done?<span className={css.ok}><CheckCircle2 size={15}/>已完成</span>:<Button main={working&&!t.pending} click={()=>show(!open)}>{open?"收起":t.pending?"待家长核对":!working?"查看安排":t.date>v.today?"提前做":t.oral?"去打卡":"交作业"}</Button>}</div>
 {t.rewardDate&&<small>原定 {md(t.rewardDate)}，按原计划日计算日奖。</small>}{t.help&&<p>{t.help}</p>}{t.note&&t.note!==t.help&&<small>{t.note}</small>}
 <Gallery photos={t.photos}/>{grading&&<small role="status">{grading}</small>}
 {open&&!t.done&&<div className={css.stack}>
 {t.pending?parent?<><input value={help} maxLength={160} placeholder="给孩子的提示（选填）" onChange={e=>note(e.target.value)}/><div className={css.wrap}><Button click={()=>save("redo",{task:t.id,text:help})}>请补充</Button><Button main click={()=>save("accept",{task:t.id})}>已核对，确认完成</Button></div></>:<small>已提交，等待家长确认，不用重复上传。</small>:<>
 {working&&<>
 {!t.oral&&<><Pick files={images} set={set}/><small>一次最多 3 张，拍全对应页。完成看是否写完。</small>{trial?<small>仅本页预览，提交后可模拟家长核对。</small>:<label className={css.tick}><input type="checkbox" checked={grade} onChange={e=>allow(e.target.checked)}/>同时交给课业逐题批改</label>}</>}
 <div className={css.wrap}>
 {t.oral?<Button main click={()=>save("submit",{task:t.id})}>我完成了</Button>:<Button main disabled={!images.length||images.length>3} click={submit}>提交 {images.length} 张照片</Button>}
 {parent&&!t.oral&&<Button click={()=>{if(confirm("已核对这项作业，确认完成？"))void save("submit",{task:t.id})}}>家长确认完成</Button>}
 </div>
 <details><summary>遇到不会的题，需要帮助</summary><input placeholder="哪一道题？" value={help} maxLength={160} onChange={e=>note(e.target.value)}/><Button disabled={!help.trim()||images.length>3} click={()=>save("submit",{task:t.id,help:true,files:images,text:help})}>请家长看一下</Button></details></>}
 <details><summary>换一天</summary><DateField label="新的学习日" value={target} set={date}/>
 {target&&<small>移过去后共 {s.tasks.filter(x=>x.date===target&&x.id!==t.id).reduce((a,x)=>a+x.minutes,t.minutes)} 分钟。原阶段截止日 {md(s.calendar.deadlines[t.stage])} 保持不变。</small>}
 <Button disabled={!target} click={()=>save("move",{task:t.id,date:target})}>确定调整</Button></details></>}
 </div>}</div>
}
function DailyRules({c}:{c:Calendar}){
 const r=dailyRates(c);
 return <>提前至少一天 +{r.dailyEarly}，按时 +{r.daily}，晚一天 +{r.dailyLate}，晚两天及以上 +{r.dailyLater}。</>;
}
function DayReward({day,s,v,trial,save}:Block&{day:string}){
 const result=seasonDayResult(s,day,v.today),cards=seasonCards(s,v.today);
 const paid=v.dailyDate===day?v.daily:0,used=s.repairs?.[day];
 const delta=repairDifference(s,day,v.today,paid);
 const missing=!result.hasPlan||!result.hasExtra;
 const c=s.frozen??s.calendar;
 return <section>
  <div className={css.row}><h3>{md(day)} 作业日奖</h3>
   {paid>0?<span className={css.ok}>{trial?"模拟获得":"已到账"} <Points n={paid}/></span>:missing?<small>暂无日奖</small>:<span>{result.complete?(result.points?"待到账":"晚交"):"现在交齐"} <Points n={result.points}/></span>}
  </div>
  {s.tasks.some(t=>planDay(t)===day&&t.date!==day)&&<small>日奖按原计划日计算，含已换到其他日期的作业。</small>}
  {used?<small>已用补作业卡，补发 {used} 个小脚步，按时日奖已结清。</small>:result.complete?<small>{md(result.actual)} 交齐 · {dayRateLabels[result.tier]}</small>:missing?<small>{c.kind}作业和提升任务当天都要有安排，全部完成才有日奖。</small>:null}
  {!!delta&&<Button main click={()=>{if(confirm(`用 1 张补作业卡，补发 ${md(day)} 的 ${delta} 个小脚步？使用后还剩 ${cards.available-1} 张。`))void save("repair",{date:day})}}>用补作业卡 · 补 {delta} 个小脚步</Button>}
  <details><summary>日奖规则{v.today>=c.start&&v.today<=c.end?" · 补作业卡剩 "+cards.available+" 张":""}</summary>
   <small>以两类任务全部完成的日期为准，按计划日分别结算。<DailyRules c={c}/>本假期赠 {cards.total} 张补作业卡，限 {md(c.start)} 至 {md(c.end)} 使用。补齐后每张补一天，只补按时日奖的差额，不改变阶段奖。</small>
  </details>
 </section>;
}
function PersonalPlans({s,v,save,day,hideLearning,selectDay,trial,parent}:Block&{day:string;hideLearning:boolean;selectDay?:(day:string)=>void}){
 const [adding,show]=useState<"study"|"event"|"trip">(),[title,setTitle]=useState("");
 const [editing,edit]=useState<string>();
 const [mode,choose]=useState<"once"|"daily"|"weekdays">("once");
 const [start,begin]=useState(""),[end,finish]=useState(""),[notice,report]=useState("");
 const all=s.personal??[],rows=all.filter(item=>item.dates.includes(day)),c=s.calendar;
 const trips=s.trips??[],events=s.events??[],todayEvents=events.filter(item=>item.date===day);
 const ended=v.today>=c.back;
 const archived=savedTripsForDay(s,day);
 if(ended&&!all.length&&!trips.length&&!events.length&&!archived.length&&!notice)return null;
 async function saveTravel(action:string,data:Record<string,unknown>){
  report("");
  const ok=await save(action,data);
  const change=data.travel as {type:string;keepJournal?:boolean};
  if(ok){
   const notices:Record<string,string>={
    remove:change.keepJournal?"行程已删除，日志和照片已保留。请在原行程日期查看手记。":"行程已删除。",
    restore:"行程已恢复。",discardJournal:"已删除整份旅行手记。",erase:"已删除这条日志。"
   };
   report(notices[change.type]??"旅行计划已更新。");
  }
  return ok;
 }
 const add=(type:"study"|"event"|"trip",id?:string)=>{
  begin(day<v.today?v.today:day);finish(c.end);choose("once");setTitle("");report("");edit(id);show(type);
 };
 async function submit(){
  const personal=adding==="event"?{type:"event",title,date:start}:{type:"add",title,start,end:mode==="once"?start:end,mode};
  if(await save("personal",{personal})){report(adding==="event"?md(start)+" 的单次安排已保存。":"假期提升计划已保存。");show(undefined)}
 }
 const actions=[["study","提升计划"],["event","单次安排"],["trip","旅行计划"]] as const;
 const compact=hideLearning&&!adding&&!events.length&&!notice&&!archived.length&&trips.length>0;
 return <section className={css.lilac+(compact?" "+css.tripPlans:"")} style={{cursor:"auto"}} aria-label="我的假期计划">
  <div className={css.planHeader}>
   <h3><PenLine size={18}/> 我的假期计划</h3>
   {!ended&&!adding&&<button type="button" className={"button compact primary "+css.planAction} onClick={()=>add(hideLearning?"event":"study")}>{compact?<><Plus size={16}/>添加计划</>:<>添加计划 <ChevronRight size={16}/></>}</button>}
  </div>
  {notice&&<small role="status">{notice}</small>}
  {adding?<>
   {!editing&&<div className={css.schedule+" "+css.planTypes} role="group" aria-label="计划类型">
    {actions.map(([key,label])=><button type="button" key={key} aria-pressed={adding===key} onClick={()=>{if(adding!==key)add(key)}}>{label}</button>)}
   </div>}
   {adding==="trip"?<TripEditor s={s} edit={{type:"plan",trip:trips.find(t=>t.id===editing)}} close={()=>show(undefined)} save={saveTravel}/>:<div className={css.stack}>
    <label>{adding==="event"?"安排名称":"计划名称"}<input maxLength={100} value={title} placeholder={adding==="event"?"例如：参观博物馆":"例如：预习下册数学"} onChange={e=>setTitle(e.target.value)}/></label>
    {adding==="study"&&<div className={css.schedule} role="group" aria-label="假期提升计划频率">
     {(["once","daily","weekdays"] as const).map((key,i)=><button type="button" aria-pressed={mode===key} key={key} onClick={()=>choose(key)}>{["只做一天","每天","周一至周五"][i]}</button>)}
    </div>}
    <div className={mode==="once"?css.stack:css.period}>
     <DateField label={mode==="once"?"计划日期":"开始日期"} value={start} set={begin}/>
     {mode!=="once"&&<DateField label="结束日期" value={end} set={finish}/>}
    </div>
    <small>{adding==="event"?"当天在手账提醒，可以勾选完成，不计入学习进度和日奖。":"假期提升计划和当天的"+c.kind+"作业一起算日奖。跳过休息日和返校日。"}</small>
    <div className={css.wrap}><Button main disabled={!title.trim()||!start||mode!=="once"&&!end} click={submit}>保存计划</Button><Button click={()=>show(undefined)}>取消</Button></div>
   </div>}
  </>:<>
   {!hideLearning&&!rows.length&&!todayEvents.length&&!notice&&<p>{all.length||events.length||trips.length?md(day)+" 没有提升任务或单次安排。":"安排假期提升计划、单次活动或旅行。"}</p>}
   {!hideLearning&&!!rows.length&&<><h4>假期提升计划</h4>
    {rows.map(item=><label className={css.tick} key={item.id}>
     <input type="checkbox" checked={item.done.includes(day)} disabled={ended||!seasonActive(c,v.today)}
      onChange={e=>void save("personal",{personal:{type:"check",id:item.id,date:day,done:e.target.checked}})}/>
     {item.title} · {item.done.length}/{item.dates.length} 天
    </label>)}</>}
   {!!todayEvents.length&&<><h4>单次安排</h4>
    {todayEvents.map(item=><label className={css.tick} key={item.id}>
     <input type="checkbox" checked={item.done} disabled={ended||day>v.today}
      onChange={e=>void save("personal",{personal:{type:"eventCheck",id:item.id,done:e.target.checked}})}/>
     {item.title}
    </label>)}</>}
   {!hideLearning&&!!all.length&&<details><summary>全部假期提升计划 · {all.length} 项</summary>
    {all.map(item=><div className={css.row} key={item.id}><div><b>{item.title}</b>
     <small>{md(item.dates[0])}{item.dates.length>1?" – "+md(item.dates.at(-1)!):""} · 完成 {item.done.length}/{item.dates.length} 天</small></div>
     {!ended&&<button className="text-button" onClick={()=>{if(confirm("删除「"+item.title+"」和它的全部勾选记录？"))void save("personal",{personal:{type:"remove",id:item.id}})}}>删除</button>}
    </div>)}
   </details>}
   {!!events.length&&<details><summary>全部单次安排 · {events.length} 项</summary>
    {events.map(e=><div className={css.row} key={e.id}><div><b>{e.title}</b><small>{md(e.date)} · {e.done?"已完成":e.date<v.today?"已过期":"仅提醒"}</small></div>
     {selectDay&&day!==e.date&&<button className="text-button" onClick={()=>selectDay(e.date)}>看当天</button>}
     {!ended&&<button className="text-button" onClick={()=>{if(confirm("删除「"+e.title+"」这条提醒？"))void save("personal",{personal:{type:"eventRemove",id:e.id}})}}>删除</button>}
    </div>)}
   </details>}
   {!!trips.length&&<details><summary>旅行计划 · {trips.length} 次</summary>
    {trips.map(t=><div className={css.row} key={t.id}><div><b>{t.title}</b><small>{md(t.start)}{t.start!==t.end&&" – "+md(t.end)} · 已记 {Object.keys(t.entries).length} 天</small></div>
     <div className={css.tripActions}>
      {selectDay&&(day<t.start||day>t.end)&&<button className="text-button" onClick={()=>selectDay(t.start)}>查看行程</button>}
      {!ended&&<button className="text-button" onClick={()=>add("trip",t.id)}>修改行程</button>}
      <DeleteTrip trip={t} remove={travel=>void saveTravel("travel",{travel})}/>
     </div>
    </div>)}
   </details>}
   <SavedTrips trips={archived} day={day} today={v.today} trial={trial} parent={parent} save={saveTravel}/>
  </>}
 </section>;
}
export function Holiday({day,example,selectDay,...block}:Block&{day:string;selectDay?:(day:string)=>void;example?:()=>void}){
 const {s,v,save}=block,c=s.calendar;
 const [idea,setIdea]=useState("");
 const special=c.breaks.find(x=>x.date===day);
 const trip=s.trips?.find(t=>t.start<=day&&day<=t.end);
 const [visibleDay,reveal]=useState("");
 const hideLearning=!!trip&&visibleDay!==trip.id+day;
 const mode=s.off.includes(day)?"休息":seasonMode(c,day);
 const list=s.tasks.filter(t=>t.date===day),left=s.tasks.filter(t=>!t.done),i=currentStage(s);
 const stage=i===undefined?null:stageInfo(s,i),week=seasonWeekly(s,day);
 const pending=left.filter(t=>t.date!==day&&(t.pending||t.date<day));
 const today=day===v.today,ended=v.today>=c.back;
 // Keep the editor mounted on return so that local input, the current step and photos survive.
 const [editor,edit]=useState<"open"|"away">();
 const [changed,markChanged]=useState(false);
 const canEdit=!ended||!!s.proposed;
 const planning=canEdit&&(editor==="open"||!editor&&!!(s.draft||s.proposed));
 const backButton=useRef<HTMLButtonElement>(null),entry=useRef<HTMLButtonElement>(null);
 function showPlanner(open:boolean){
  edit(open?"open":"away");
  requestAnimationFrame(()=>{(open?backButton:entry).current?.focus()});
 }
 // Only school saves should reset the editor, even when revisiting the same step.
 const [schoolSave,resetSchoolEditor]=useState(0);
 return <div className={css.stack}>
 {trip&&<>
  <div className={css.tripHeading}>
   <h3><MapPinned size={19}/> 假期旅行手记</h3>
   <label className={css.tick+" "+css.tripToggle}><input type="checkbox" checked={hideLearning} onChange={e=>reveal(e.target.checked?"":trip.id+day)}/>隐藏学习任务</label>
  </div>
  <HolidayTrips trial={block.trial} selectDay={selectDay} key={"trips-"+day} s={s} day={day} today={v.today} save={save}/>
 </>}
 <div hidden={hideLearning}><div className={css.stack}>
 {special?.note&&<strong>{md(day)} · {special.note}</strong>}
 {!planning&&(s.approved||!!s.personal?.length)&&<HolidayGoals key={"goals-"+day} s={s} day={day} v={v} selectDay={selectDay}>
 {(s.tasks.some(t=>planDay(t)===day)||s.personal?.some(item=>item.dates.includes(day))||v.dailyDate===day&&v.daily>0)&&<DayReward {...block} day={day}/>}
 </HolidayGoals>}
 {stage&&i!==undefined&&<section className={css.sage}>
 <div className={css.row}><b><Flag size={16}/> 第 {i+1} 站 · {md(stage.deadline)} 截止</b><small>{stage.count} / {stage.total} 项</small></div>
 <h3>{!left.length?c.kind+"作业全部完成啦！":stage.ready?stage.early?"提前完成这一站！":"这一站完成啦！":mode==="休息"?"今天，安心休息吧":mode==="返校"?"今天返校，记得带好东西":list.length&&!list.some(t=>!t.done)?"今天的"+c.kind+"作业完成啦！":"这一站还剩 "+(stage.total-stage.count)+" 项"}</h3>
 <progress value={stage.count} max={stage.total}/>
 {stage.ready?<Button main click={()=>save("stage",{index:i})}><Gift size={16}/>领取 {stage.points} 个小脚步{stage.early?"（含提前奖）":""}</Button>:<div className={css.row}><span>阶段完成 <Points n={c.prizes[i]}/></span>{v.today<stage.deadline&&<span>提前一天 <Points n={c.early}/></span>}</div>}</section>}
 {!stage&&s.approved&&<h3 className={css.sage}>{c.kind}作业全部完成啦！</h3>}
 {ended&&<section className={css.sage}><h3><CalendarDays size={18}/> {c.start.slice(0,4)} 年{c.kind}计划</h3>
  <small>{md(c.start)} – {md(c.end)} · 已结束</small>
  {block.parent&&c.kind==="暑假"&&c.start==="2026-07-01"?<>
   <a className="button primary" href={"/admin/?summerTrial=1&from="+day}><PenLine size={16}/>从 7 月 1 日开始测试</a>
   <small>自己排计划、交作业、领奖励。测试记录和小脚步只留在测试页。</small>
  </>:!s.tasks.length&&!s.draft&&!s.proposed&&<p>这次{c.kind}没有已保存的计划。</p>}</section>}
 {canEdit&&!planning&&(!s.approved||s.draft||s.proposed||changed)&&<section className={css.sage}>
  <div className={css.planHeader}>
   <h3><NotebookPen size={19}/> {c.kind}作业计划</h3>
   <button ref={entry} type="button" className={"button compact primary "+css.planAction} onClick={()=>showPlanner(true)}>
    {s.proposed?"查看计划":s.draft||changed?"继续计划":"制定计划"} <ChevronRight size={16}/>
   </button>
  </div>
  <p>{s.proposed?"计划已提交，等待家长确认。":changed?"本页保留了未保存的内容，刷新或切换日期后会丢失。":s.draft?"已保存的计划可以接着编辑。":block.trial?"想走一遍完整流程，可以勾选「手动添加」，填 1 页书面作业，安排在 7 月 1 日，再给同一天加一项提升任务，两类都做完就能测试日奖。":"先录入学校布置的作业。每天做多少、哪天休息，由你安排。"}</p>
  {example&&!s.draft&&!s.proposed&&!changed&&<Button click={example}>载入示例，跳过制定计划</Button>}
 </section>}
 {!!list.length&&<section><div className={css.row}><h3>{today?"今天":md(day)}的{c.kind}作业</h3></div>
 {list.map(t=><Task key={t.id} t={t} {...block}/>)}</section>}
 {!!pending.length&&<details><summary>其他日期还有 {pending.length} 项待处理</summary>{pending.some(t=>!t.pending&&planDay(t)<v.today)&&<small>逾期补做仍计入阶段进度。补齐后可到原计划日使用补作业卡。</small>}{pending.map(t=><Task key={t.id} t={t} {...block}/>)}</details>}
 {canEdit&&(editor||s.draft||s.proposed)&&<div hidden={!planning}>
  <div className={css.stack}>
   <div className={css.row}>
    <h3>{s.proposed?"待确认的":""}{c.kind}作业计划</h3>
    <button ref={backButton} className="text-button" type="button" onClick={()=>showPlanner(false)}><ArrowLeft size={16}/>返回手账</button>
   </div>
   <div onChangeCapture={()=>markChanged(true)}>
    <Planner key={[s.id,schoolSave,s.planning,s.scans.length,!!s.proposed].join("-")} {...block} save={async(a,data)=>{
     const ok=await save(a,data);
     if(ok){edit(undefined);markChanged(false);resetSchoolEditor(n=>n+1)}
     return ok;
    }}/>
   </div>
  </div>
 </div>}
 {s.approved&&<details><summary>完整计划 · {s.tasks.length-left.length} / {s.tasks.length} 项</summary><PlanPhotos s={s}/>
 {c.deadlines.map((deadline,n)=><section className={css.entry} key={n}><div className={css.row}><b>第 {n+1} 站 · {md(deadline)} 截止</b><span>{s.claims[n]!==undefined?"已领取 +"+s.claims[n]:"完成 +"+c.prizes[n]}</span></div>
 {s.tasks.filter(t=>t.stage===n).sort((a,b)=>a.date.localeCompare(b.date)).map(t=><Task key={t.id} t={t} {...block}/>)}</section>)}
 {!ended&&!s.draft&&!planning&&!changed&&<button ref={entry} type="button" className="button compact secondary" onClick={()=>showPlanner(true)}>追加学校作业</button>}</details>}
 </div></div>
 <PersonalPlans {...block} key={"personal-"+day} day={day} hideLearning={hideLearning} selectDay={selectDay}/>
 {!hideLearning&&(today||Object.keys(s.previews).length>0)&&<details>
  <summary><BookOpen size={16}/> {today&&!s.previews[day]?"记录预习（选做）":"查看预习记录"}</summary>
  <div className={css.stack}>
   {Object.entries(s.previews).map(([d,t])=><p key={d}>{md(d)} · {t}</p>)}
   {today&&!s.previews[day]&&(week<2&&Object.keys(s.previews).length<8?<><textarea aria-label="预习内容" placeholder="看了哪一课？写一句发现或没弄懂的问题。" value={idea} onChange={e=>setIdea(e.target.value)} maxLength={600}/><Button main disabled={idea.trim().length<2} click={async()=>{if(await save("preview",{text:idea}))setIdea("")}}>记下预习 <Points n={c.preview}/></Button></>:<small>本周或假期的预习奖励已达上限。</small>)}
   <small>预习奖励每天最多 1 次，每周最多 2 次，整个假期最多 8 次。不影响作业日奖和阶段奖。</small>
  </div>
 </details>}
 </div>
}
function SprintGoals({s,v,save,study}:Block&{study?:(activity:SprintActivity)=>void}){
 const [editing,edit]=useState(false);
 const [review,setReview]=useState(""),[practice,setPractice]=useState("");
 const {start,plannedEnd,tentative,closed}=sprintWindow(s.calendar,v.today);
 const goal=s.sprint,progress=v.progress?.[s.id];
 const parsed=SprintSchema.safeParse({review:Number(review),practice:Number(practice)});
 function begin(){
  setReview(String(goal?.review||""));setPractice(String(goal?.practice||""));edit(true);
 }
 const rows=[
  {key:"review",label:"专项复习本",unit:"题",action:"去复习",icon:BookOpen},
  {key:"practice",label:"错题小练习",unit:"次",action:"去练习",icon:PenLine}
 ] as const;
 return <section className={css.stack} aria-label="我的冲刺目标">
  <small>{md(start)} 起 · {closed?"已结束":tentative&&v.today>plannedEnd?"等待确认考期":(tentative?"预计 ":"")+md(plannedEnd)+" 考完"}</small>
  {editing&&!closed?<div className={css.stack}>
   <label>专项复习本 · 复习几道错题？
    <input type="number" inputMode="numeric" min="0" max="9999" step="1" placeholder="例如 10 题" value={review} onChange={e=>setReview(e.target.value)}/>
   </label>
   <label>错题小练习 · 完成几次？
    <input type="number" inputMode="numeric" min="0" max="999" step="1" placeholder="例如 3 次" value={practice} onChange={e=>setPractice(e.target.value)}/>
   </label>
   <small>选一项或两项，留空或填 0 就不设这项。修改目标会保留已完成的进度。</small>
   {!parsed.success&&!!(review||practice)&&<small role="alert">请至少设一个正整数目标，最多 9999 题、999 次。</small>}
   <div className={css.row}><Button click={()=>edit(false)}>取消</Button>
    <Button main disabled={!parsed.success} click={async()=>{if(parsed.success&&await save("sprint",{sprint:parsed.data}))edit(false)}}>保存目标</Button>
   </div>
  </div>:<>
   {!goal&&!closed&&<strong>这次期末，我想完成多少？</strong>}
   {rows.map(({key,label,unit,action,icon:Icon})=>{
    const target=goal?.[key],done=progress?.[key];
    if(goal&&!target)return null;
    const met=!!target&&done!==undefined&&done>=target;
    return <div className={css.sprintRow} key={key}>
     <div className={css.row}><strong><Icon size={16}/> {label}</strong>
      {done!==undefined&&<span>{target?done+" / "+target:"已完成 "+done} {unit}</span>}</div>
     {target&&done!==undefined?<progress aria-label={label+"进度"} value={Math.min(done,target)} max={target}/>:null}
     {!!target&&<div className={css.row}>
      {met?<span className={css.ok}><CheckCircle2 size={16}/>达成目标</span>:<small>{closed?"本次已结束":done!==undefined?"还差 "+(target-done)+" "+unit:"正在更新…"}</small>}
      {study&&!closed&&<button type="button" className="text-button" onClick={()=>study(key)}>{action} <ChevronRight size={15}/></button>}
     </div>}
    </div>
   })}
   <small>同一道错题只算一次，撤销或需重看时不计入。小练习每完成一份算一次。</small>
   {!closed&&<Button main={!goal} click={begin}>{goal?"调整目标":"设定我的目标"}</Button>}
  </>}
 </section>
}

export function SeasonJournal({study,day=shanghaiDay(),parent,area="home",selectDay,homeworkReward}:{homeworkReward?:import("@/domain/homework-reward").HomeworkRewardStatus;study?:(activity:SprintActivity)=>void;day?:string;parent:boolean;area?:"home"|"settings"|"exams";selectDay?:(day:string)=>void}){
 const [view,update]=useState<SeasonView>(),[error,fail]=useState(""),[busy,lock]=useState(false),[earned,celebrate]=useState(0);
 const [newCal,create]=useState<Calendar>();
 const [refresh,reload]=useState(0),[saved,report]=useState("");
 const status=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const ctrl=new AbortController(),again=()=>reload(x=>x+1);
  homeworkRequest<SeasonView>(endpoint+"?day="+day+"&area="+area,{signal:ctrl.signal}).then(x=>{if(!ctrl.signal.aborted&&Array.isArray(x?.list))update(x)}).catch(e=>{if(!ctrl.signal.aborted)fail(e.message)});
  window.addEventListener("xiaobu:season-changed",again);
  return ()=>{ctrl.abort();window.removeEventListener("xiaobu:season-changed",again)};
 },[day,refresh,area]);
 function action(s?:Season):Save{return async (action,data={})=>{
  if(busy)return false;
  lock(true);fail("");report("");
  try{
   const {files,...body}=data,photos=[];
   for(const f of (files as File[]||[])){const img=await prepareChatPhoto(f);photos.push({name:f.name.slice(0,140),image:img.base64})}
   const result=await homeworkPost<SeasonView>(endpoint,{action,rev:s?.rev??0,id:s?.id,...body,photos});
   update(result);if(action==="calendar"){create(undefined);report("学习日历已保存。");status.current?.scrollIntoView({block:"center"})}
   if(result.earned&&["stage","stamp","repair"].includes(action))celebrate(result.earned);
   window.dispatchEvent(new Event("xiaobu:season-changed"));
   if(action==="travel")return true;
   window.dispatchEvent(new Event("xiaobu:requests-changed"));
   window.dispatchEvent(new Event("xiaobu:homework-updated"));
   window.dispatchEvent(new Event("xiaobu:reward-settings-updated"));
   return true;
  }catch(e){fail(e instanceof Error?e.message:"未保存，请重试。");status.current?.scrollIntoView({block:"center"});return false}
  finally{lock(false)}
 }}
 const v=view;
 const settings=area==="settings";
 const current=v?.list.find(s=>seasonActive(s.calendar,day));
 const list=area==="home"?(current?[current]:[]):v?.list;
 const controls=<div ref={status}>{saved&&<small role="status">{saved}</small>}{error&&<div role="alert">{error} <button className="text-button" onClick={()=>{fail("");reload(n=>n+1)}}>刷新</button></div>}{busy&&<p role="status">正在保存和核对，请稍候…</p>}</div>;
 if(!v)return settings||error?controls:null;
 if(!settings&&!list?.length&&!error&&!(area==="home"&&v.list.some(x=>day>=x.calendar.back&&day<=addDays(x.calendar.back,21))))return null;
 const content=<div className={css.journal}>
 {controls}
 <fieldset disabled={busy}>
 {settings&&<small>每年 7 月 1 日至 8 月 30 日自动进入暑假。寒假由家长设置并保存后生效。</small>}
 {list?.map(s=>{
  const c=s.calendar,block={s,parent,save:action(s),v};
  const count=Object.values(s.stamps).filter(x=>parent?!x.approved&&!x.returned:x.approved&&!x.claimed).length;
  const pending=Number(!!s.proposed)+s.tasks.filter(t=>t.pending).length;
  const name=c.start.slice(0,4)+" 年"+c.kind;
  if(area==="home")return <Holiday selectDay={selectDay} key={s.id} {...block} v={{...v,dailyDate:day,daily:Math.max(v.dayAwards?.[day]??0,v.dailyDate===day?v.daily:0,homeworkReward?.earned?homeworkReward.points:0)}} day={day}/>;
  return <div className={css.stack} key={s.id}>
   {settings&&<details><summary>{name} · {md(c.start)}–{md(c.end)}　修改安排</summary>
    <CalendarEditor key={s.rev} existing={s} initial={c} save={block.save}/></details>}
   {settings&&s.proposed&&<details open><summary>待确认 · 孩子的假期计划</summary><Planner {...block}/></details>}
   {settings&&s.tasks.filter(t=>t.pending).map(t=><Task key={t.id} t={t} {...block}/>)}
   {area==="exams"&&<details className={css.sage} open={!sprintWindow(c,v.today).closed&&(v.today>=examStart(c)||list.length===1)}>
    <summary><Flag size={18}/> 期末冲刺{list.length>1?" · "+name+"前":""}</summary>
    <SprintGoals {...block} study={study}/>
   </details>}
   <details className={css.sand} open={count>0}>
    <summary><Award size={18}/> 努力章与回顾{settings?" · "+name+"前":""}{count?" · "+(parent?"待确认 ":"待领取 ")+count:""}</summary>
    <Stamps {...block}/>
   </details>
   {settings&&<small>{s.approved?"已确认 "+s.tasks.length+" 项作业":s.draft?"计划草稿已保存":"还未确认计划"}{pending?" · "+pending+" 项待核对":""}　<a href={"/?studyDate="+c.start}>查看假期手账</a></small>}
  </div>
 })}
 {settings&&(newCal?<><CalendarEditor initial={newCal} save={action()}/><button className="text-button" onClick={()=>create(undefined)}>取消新增</button></>:<div className={css.wrap}><Button click={()=>{
  let year=Number(day.slice(0,4))+(day.slice(5)>"02-28"?1:0);
  while(v.list.some(s=>s.calendar.kind==="寒假"&&s.calendar.start.startsWith(String(year))))year++;
  const start=year+"-01-01";
  create(newCalendar("寒假",start,addDays(start,29)))
 }}>＋ 新增寒假</Button></div>)}
 {area==="home"&&selectDay&&v.list.filter(x=>day>=x.calendar.back&&day<=addDays(x.calendar.back,21)).map(x=><button key={x.id} className="text-button" onClick={()=>selectDay(x.calendar.end)}>回看{x.calendar.kind}计划</button>)}
 </fieldset>
 {earned>0&&<RewardCelebration points={earned} close={()=>celebrate(0)}/>}
 </div>;
 return settings?<section className="card"><details data-parent-request="season" tabIndex={-1}><summary><CalendarDays size={18}/> 学习日历 · 期末与寒暑假</summary>{content}</details></section>:content;
}
