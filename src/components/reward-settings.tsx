"use client";
import {useEffect,useState} from "react";
import {BookCheck,Gift,NotebookPen,Save} from "lucide-react";
import type {ReadingAchievementRules} from "@/domain/reading-achievements";
import type {PracticeRewardRules} from "@/domain/reward-settings";
import {accountRequest} from "./account-login";
import {RewardCelebration} from "./reading-achievements";
import {NumberInput} from "./number-input";
import styles from "./reward-settings.module.css";
type Settings={revision:string;reading:ReadingAchievementRules;practice:PracticeRewardRules};
type AmountField={label:string;value:number;change:(n:number)=>void;min?:number;max?:number};
function Amount({label,value,change,min=0,max=1000}:AmountField){
 return <NumberInput aria-label={label} value={value} min={min} max={max} required onValueChange={change}/>;
}
function Field({caption,...props}:AmountField & {caption?:string}){
 return <label className={caption?undefined:"admin-amount"}>{caption??props.label}<Amount {...props}/></label>;
}

function GoalRow({name,goal,points,min=0,onPoints,context=""}:{
 name:string;context?:string;goal:AmountField;points:number;min?:number;onPoints:(n:number)=>void;
}){
 return <div className={styles.goal}>
   <span>{name}</span>
   <Amount {...goal}/>
   <Amount label={context+name+"奖励（个小脚步）"} value={points} min={min} change={onPoints}/>
 </div>;
}

export function AchievementRuleSettings({scope,refresh}:{scope:"growth"|"book";refresh:()=>Promise<void>}){
 const [preview,setPreview]=useState(false);
 const [data,setData]=useState<Settings|null>(null),[saved,setSaved]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 async function load(){setBusy(true);setError("");try{const result=await accountRequest("reading/reward-settings",undefined,"GET") as Settings;setData(result);setSaved(JSON.stringify(result));}catch(e){setError(e instanceof Error?e.message:"设置读取失败，请重试。");}finally{setBusy(false);}}
 useEffect(()=>{void load();},[]);
 function reading(patch:Partial<ReadingAchievementRules>){setNotice("");setData(s=>s?{...s,reading:{...s.reading,...patch}}:s);}
 function practice(patch:Partial<PracticeRewardRules>){setNotice("");setData(s=>s?{...s,practice:{...s.practice,...patch}}:s);}
 async function save(e:React.FormEvent){e.preventDefault();if(!data||busy)return;setBusy(true);setError("");setNotice("");try{const result=await accountRequest("reading/reward-settings",data,"PATCH") as Settings;setData(result);setSaved(JSON.stringify(result));await refresh();window.dispatchEvent(new Event("xiaobu:reward-settings-updated"));setNotice("奖励设置已保存。已领取奖励和已有卡片保持不变。");}catch(e){setError(e instanceof Error?e.message:"未保存，请检查设置后重试。");}finally{setBusy(false);}}
 const r=data?.reading,p=data?.practice;
 const bookOnly=scope==="book";
 const title=bookOnly?"读完一本书":"成就与小练习奖励";
 const Icon=bookOnly?BookCheck:Gift;
 return <section className={`card ${styles.settings}`} aria-label={title+"设置"}>
 <h2><Icon aria-hidden="true"/>{title}</h2>
 {!bookOnly&&<>
 <div className={styles.preview}>
   <button type="button" className="text-button" disabled={preview} onClick={()=>setPreview(true)}>预览领奖效果</button>
   <small className="reading-muted">仅预览，不发奖、不消耗奖励。</small>
 </div>
 {preview&&<RewardCelebration points={2} preview close={()=>setPreview(false)}/>}
 </>}
 {error&&<p role="alert" className="form-error">{error} <button className="text-button" type="button" disabled={busy} onClick={()=>void load()}>重新读取</button></p>}
 {!r||!p?<p role="status">{busy?"正在读取设置…":"设置暂不可用。"}</p>:<form onSubmit={save}><fieldset disabled={busy} className={styles.fields}>
 {bookOnly?<>
 <p className="reading-muted">读完奖励已{r.enabled?"开启":"关闭"}，与阅读成就共用「奖励规则」中的开关。</p>
 <Field label="每多少页奖励1个小脚步" value={r.pagesPerPoint} min={1} max={10000} change={pagesPerPoint=>reading({pagesPerPoint})}/><p className="reading-muted">按总页数四舍五入；须有有效打卡、读到末页、星级和读后感。历史无打卡书不发奖，星级高低不影响奖励。</p>
 <details><summary>阅读用时核对</summary>
   <p className="reading-muted">每页用时不高于下限或不低于上限时标记待纠正，已发小脚步保留。</p>
   <div className={styles.triple}>
    {([['minSeconds','下限'],['baselineSeconds','基准'],['maxSeconds','上限']] as const).map(([key,label])=>
     <Field key={key} label={label+"（秒／页）"} caption={label+"秒/页"} value={r.pace[key]} min={key==='minSeconds'?0:1} max={3600} change={value=>reading({pace:{...r.pace,[key]:value}})}/>)}
   </div>
 </details>
 </>:<>
 <h3>成长小结 · 阅读分钟成就</h3><label className="reading-checkbox"><input type="checkbox" checked={r.enabled} onChange={e=>reading({enabled:e.target.checked})}/>启用阅读成就及读完奖励</label>
 <div className={styles.goals} role="group" aria-label="阅读目标与奖励">
   <div className={styles.goal} aria-hidden="true"><span>周期</span><span>有效分钟</span><span>小脚步</span></div>
   {(["weekly","monthly"] as const).map((key,i)=>{
     const name=i?"每月":"每周",target=r[key];
     return <GoalRow key={key} name={name} points={target.points}
       goal={{label:name+"累计有效阅读（分钟）",value:target.minutes??target.days*r.minutesPerDay,min:1,max:i?44640:10080,change:minutes=>reading({[key]:{...target,minutes}})}}
       onPoints={points=>reading({[key]:{...target,points}})}/>;
   })}
   {r.term.length>0&&<h4>学期阅读里程碑</h4>}
   {r.term.map((t,i)=>{
     const name="第"+(i+1)+"档";
     return <GoalRow context="学期" key={t.claimTarget??t.days} name={name} points={t.points} min={1}
       goal={{label:"学期"+name+"累计有效阅读（分钟）",value:t.minutes??t.days*r.minutesPerDay,min:1,max:300000,change:minutes=>reading({term:r.term.map((v,j)=>i===j?{...v,minutes}:v)})}}
       onPoints={points=>reading({term:r.term.map((v,j)=>i===j?{...v,points}:v)})}/>;
   })}
 </div>
 <p className="reading-muted">在成长小结领取。学期奖励逐档解锁，调整后只重算未领取的奖励。</p>
 <h3><NotebookPen size={18} aria-hidden="true"/>小练习奖励</h3>
 <h4>每日基础奖励（个小脚步）</h4>
 <div className={styles.triple}>
  <Field caption="首份" label="每天首份（个小脚步）" value={p.firstPoints} max={100} change={firstPoints=>practice({firstPoints})}/>
  <Field caption="后续每份" label="后续每份（个小脚步）" value={p.laterPoints} max={100} change={laterPoints=>practice({laterPoints})}/>
  <Field caption="每日上限" label="三科合计每日基础奖励上限（个小脚步）" value={p.dailyPoints} max={100} change={dailyPoints=>practice({dailyPoints})}/>
 </div>
 <p className="reading-muted">课业与托班三科按交卷日共享上限，每份只奖一次。额度不足时只发剩余部分，上限设为 0 可停发。加速和每周成就另算，已结算的不重算。</p>
 <label className="reading-checkbox"><input type="checkbox" checked={p.achievementsEnabled} onChange={e=>practice({achievementsEnabled:e.target.checked})}/>启用每周小练习成就</label>
 <div className={styles.goals} role="group" aria-label="每周小练习目标与奖励">
   <div className={styles.goal} aria-hidden="true"><span>档位</span><span>完成份数</span><span>小脚步</span></div>
   {(['first','second'] as const).map((key,i)=>{
     const name="第"+(i+1)+"档",target=p.weeklyTasks[key];
     const update=(patch:Partial<typeof target>)=>practice({weeklyTasks:{...p.weeklyTasks,[key]:{...target,...patch}}});
     return <GoalRow context="每周小练习" key={key} name={name} points={target.points}
       goal={{label:name+"每周完成小练习（份）",value:target.goal,min:1,max:10000,change:goal=>update({goal})}}
       onPoints={points=>update({points})}/>;
   })}
 </div>
 <p className="reading-muted">完成整份就计数，不要求全对，重传或重批只算一次。第二档份数须高于第一档，依次领取，不重复发奖。</p>
 <h3>小练习连续赠卡</h3><label className="reading-checkbox"><input type="checkbox" checked={p.boost.enabled} onChange={e=>practice({boost:{...p.boost,enabled:e.target.checked}})}/>启用连续完成小练习赠卡</label><div className={styles.pair}><Field caption="连续天数" label="每连续几天赠1张" value={p.boost.days} min={2} max={365} change={days=>practice({boost:{...p.boost,days}})}/><Field caption="每张时长（小时）" label="每张生效小时数" value={p.boost.hours} min={1} max={24} change={hours=>practice({boost:{...p.boost,hours}})}/></div><p className="reading-muted">同一天三科合并计1天。修改赠卡规则后，从之后实际完成的练习重新累计；不补发旧卡、不改变已有卡。与阅读赠卡独立。</p>
 <label className="reading-checkbox"><input type="checkbox" checked={p.repairEnabled} onChange={e=>practice({repairEnabled:e.target.checked})}/>每月免费赠1张小练习补卡</label><p className="reading-muted">当月使用、月底作废。暂停后不再发新卡，已发卡仍可使用；只有消耗卡片才补上连续天数，不补发小脚步或答题数。</p>
 </>}
 </fieldset><button className="button primary" disabled={busy||JSON.stringify(data)===saved}><Save size={17}/>{busy?"正在保存…":bookOnly?"保存读完与用时设置":"保存成就与小练习设置"}</button>{notice&&<p role="status">{notice}</p>}</form>}
 </section>;
}
