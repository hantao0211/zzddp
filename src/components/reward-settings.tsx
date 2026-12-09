"use client";
import {useEffect,useState} from "react";
import {BookOpen,NotebookPen,Save} from "lucide-react";
import type {ReadingAchievementRules} from "@/domain/reading-achievements";
import type {PracticeRewardRules} from "@/domain/reward-settings";
import {accountRequest} from "./account-login";
import {RewardCelebration} from "./reading-achievements";
import {NumberInput} from "./number-input";
import styles from "./reward-settings.module.css";
type Settings={revision:string;reading:ReadingAchievementRules;practice:PracticeRewardRules};
function Field({label,value,change,min=0,max=1000}:{label:string;value:number;change:(n:number)=>void;min?:number;max?:number}){return <label>{label}<NumberInput value={value} min={min} max={max} required onValueChange={change}/></label>;}
export function AchievementRuleSettings({refresh}:{refresh:()=>Promise<void>}){
 const [preview,setPreview]=useState(false);
 const [data,setData]=useState<Settings|null>(null),[saved,setSaved]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 async function load(){setBusy(true);setError("");try{const result=await accountRequest("reading/reward-settings",undefined,"GET") as Settings;setData(result);setSaved(JSON.stringify(result));}catch(e){setError(e instanceof Error?e.message:"设置读取失败，请重试。");}finally{setBusy(false);}}
 useEffect(()=>{void load();},[]);
 function reading(patch:Partial<ReadingAchievementRules>){setNotice("");setData(s=>s?{...s,reading:{...s.reading,...patch}}:s);}
 function practice(patch:Partial<PracticeRewardRules>){setNotice("");setData(s=>s?{...s,practice:{...s.practice,...patch}}:s);}
 async function save(e:React.FormEvent){e.preventDefault();if(!data||busy)return;setBusy(true);setError("");setNotice("");try{const result=await accountRequest("reading/reward-settings",data,"PATCH") as Settings;setData(result);setSaved(JSON.stringify(result));await refresh();window.dispatchEvent(new Event("xiaobu:reward-settings-updated"));setNotice("奖励设置已保存。已领取奖励和已有卡片保持不变。");}catch(e){setError(e instanceof Error?e.message:"未保存，请检查设置后重试。");}finally{setBusy(false);}}
 const r=data?.reading,p=data?.practice;
 return <section className={`card ${styles.settings}`} aria-label="成就与小练习奖励设置"><h2><BookOpen aria-hidden="true"/>成就与小练习奖励</h2>
 <button type="button" className="text-button" disabled={preview} onClick={()=>setPreview(true)}>预览领奖效果</button>
 <small className="reading-muted">仅播放动画，不增加小脚步、不消耗待领奖励。</small>
 {preview&&<RewardCelebration points={2} preview close={()=>setPreview(false)}/>}
 <p className="reading-muted">周／月／学期阅读奖励在成长小结领取。保存后按新规则计算未领取奖励，已领取金额保留、同一档不重复领取。已有卡片按获赠时长使用。</p>
 {error&&<p role="alert" className="form-error">{error} <button className="text-button" type="button" disabled={busy} onClick={()=>void load()}>重新读取</button></p>}
 {!r||!p?<p role="status">{busy?"正在读取设置…":"设置暂不可用。"}</p>:<form onSubmit={save}><fieldset disabled={busy} className={styles.fields}>
 <h3>阅读分钟成就</h3><label className="reading-checkbox"><input type="checkbox" checked={r.enabled} onChange={e=>reading({enabled:e.target.checked})}/>启用阅读成就及读完奖励</label>
 {(["weekly","monthly"] as const).map((key,i)=><div className={styles.group} key={key}><h4>{i?"每月阅读":"每周阅读"}</h4><div className={styles.pair}><Field label="累计有效阅读（分钟）" value={r[key].minutes??r[key].days*r.minutesPerDay} min={1} max={i?44640:10080} change={minutes=>reading({[key]:{...r[key],minutes}})}/><Field label="奖励（个小脚步）" value={r[key].points} change={points=>reading({[key]:{...r[key],points}})}/></div></div>)}
 <h4>学期阅读里程碑</h4><p className="reading-muted">按分钟逐档达标，领取前一档后显示下一档；修改目标不会重置已领取状态。</p>
 {r.term.map((t,i)=><div className={styles.group} key={t.claimTarget??t.days}><strong>第{i+1}档</strong><div className={styles.pair}><Field label="累计有效阅读（分钟）" value={t.minutes??t.days*r.minutesPerDay} min={1} max={300000} change={minutes=>reading({term:r.term.map((v,j)=>i===j?{...v,minutes}:v)})}/><Field label="奖励（个小脚步）" value={t.points} min={1} change={points=>reading({term:r.term.map((v,j)=>i===j?{...v,points}:v)})}/></div></div>)}
 <h3>读完一本书</h3><Field label="每多少页奖励1个小脚步" value={r.pagesPerPoint} min={1} max={10000} change={pagesPerPoint=>reading({pagesPerPoint})}/><p className="reading-muted">按总页数四舍五入；须有有效打卡、读到末页、星级和读后感。历史无打卡书不发奖，星级高低不影响奖励。</p>
 <details><summary>阅读用时核对</summary><p className="reading-muted">按每页平均用时核对，小于等于下限、大于等于上限标记待纠正；不扣除已发小脚步。</p><div className={styles.pair}>{([['baselineSeconds','基准（秒／页）'],['minSeconds','下限（秒／页）'],['maxSeconds','上限（秒／页）']] as const).map(([key,label])=><Field key={key} label={label} value={r.pace[key]} min={key==='minSeconds'?0:1} max={3600} change={value=>reading({pace:{...r.pace,[key]:value}})}/>)}</div></details>
 <h3><NotebookPen size={18} aria-hidden="true"/>小练习奖励</h3><Field label="三科合计每日基础奖励上限（个小脚步）" value={p.dailyPoints} max={100} change={dailyPoints=>practice({dailyPoints})}/><p className="reading-muted">0表示停发基础小脚步，仍记录完成；修改当天上限不补发已经完成的练习。</p>
 <label className="reading-checkbox"><input type="checkbox" checked={p.achievementsEnabled} onChange={e=>practice({achievementsEnabled:e.target.checked})}/>启用每周小练习成就</label>
 {(['first','second'] as const).map((key,i)=><div className={styles.group} key={key}><h4>第{i+1}档小练习成就</h4><div className={styles.pair}><Field label="每周完成小练习（份）" value={p.weeklyTasks[key].goal} min={1} max={10000} change={goal=>practice({weeklyTasks:{...p.weeklyTasks,[key]:{...p.weeklyTasks[key],goal}}})}/><Field label="奖励（个小脚步）" value={p.weeklyTasks[key].points} change={points=>practice({weeklyTasks:{...p.weeklyTasks,[key]:{...p.weeklyTasks[key],points}}})}/></div></div>)}
 <p className="reading-muted">按整份完成计数，不要求全对。同一份重传、重批不重复计数；第二档份数须高于第一档，两档依次领取。已有领取记录保留，不重复发奖。</p>
 <h3>小练习连续赠卡</h3><label className="reading-checkbox"><input type="checkbox" checked={p.boost.enabled} onChange={e=>practice({boost:{...p.boost,enabled:e.target.checked}})}/>启用连续完成小练习赠卡</label><div className={styles.pair}><Field label="每连续几天赠1张" value={p.boost.days} min={2} max={365} change={days=>practice({boost:{...p.boost,days}})}/><Field label="每张生效小时数" value={p.boost.hours} min={1} max={24} change={hours=>practice({boost:{...p.boost,hours}})}/></div><p className="reading-muted">同一天三科合并计1天。修改赠卡规则后，从之后实际完成的练习重新累计；不补发旧卡、不改变已有卡。与阅读赠卡独立。</p>
 <label className="reading-checkbox"><input type="checkbox" checked={p.repairEnabled} onChange={e=>practice({repairEnabled:e.target.checked})}/>每月免费赠1张小练习补卡</label><p className="reading-muted">当月使用、月底作废。暂停后不再发新卡，已发卡仍可使用；只有消耗卡片才补上连续天数，不补发小脚步或答题数。</p>
 </fieldset><button className="button primary" disabled={busy||JSON.stringify(data)===saved}><Save size={17}/>{busy?"正在保存…":"保存成就与小练习设置"}</button>{notice&&<p role="status">{notice}</p>}</form>}
 </section>;
}
