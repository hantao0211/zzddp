"use client";
import { useEffect, useState } from "react";
import { Clock, Plus, Save, Trash2 } from "lucide-react";
import { accountRequest } from "./account-login";
import { NumberInput } from "./number-input";
import { deadlineDay, HomeworkDeadlineSettingsSchema, type DeadlineSettingsView, type HomeworkDeadlineRule } from "@/domain/homework-deadlines";
import styles from "./homework-deadlines.module.css";
const days=["周日","周一","周二","周三","周四","周五","周六"];
export function HomeworkDeadlineSettings(){
  const [saved,setSaved]=useState<DeadlineSettingsView|null>(null),[rules,setRules]=useState<HomeworkDeadlineRule[]>([]);
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  async function load(){setBusy(true);setError("");try{const value=await accountRequest("reading/homework-deadlines",undefined,"GET") as DeadlineSettingsView;setSaved(value);setRules(value.rules);}catch(e){setError(e instanceof Error?e.message:"读取失败，请重试。");}finally{setBusy(false);}}
  useEffect(()=>{void load();},[]);
  const update=(id:string,patch:Partial<HomeworkDeadlineRule>)=>{setNotice("");setRules(rows=>rows.map(r=>r.id===id?{...r,...patch}:r));};
  const changed=saved&&JSON.stringify(saved.rules)!==JSON.stringify(rules);
  async function save(event:React.FormEvent){event.preventDefault();if(!saved||busy)return;
    const result=HomeworkDeadlineSettingsSchema.safeParse({revision:saved.revision,rules});
    if(!result.success){setError(result.error.issues[0]?.message??"请检查规则填写。");return;}
    setBusy(true);setError("");try{const value=await accountRequest("reading/homework-deadlines",result.data,"PATCH") as DeadlineSettingsView;setSaved(value);setRules(value.rules);setNotice(`已保存，从 ${value.effectiveOn} 的作业开始生效。`);}catch(e){setError(e instanceof Error?e.message:"没有保存，请重试。");}finally{setBusy(false);}
  }
  return <section className={`card ${styles.settings}`}><h2><Clock aria-hidden="true"/>限时完成加奖</h2>
    <p className="reading-muted">在截止前做完同一批作业并上传，额外攒小脚步。每批只领一档，基础奖励照常发放。</p>
    <p className="reading-muted">所有时间均为北京时间。保存、暂停或删除从次日的作业开始生效；当天和以前的作业沿用原约定。</p>
    {error&&<p role="alert" className="form-error">{error} <button type="button" className="text-button" disabled={busy} onClick={()=>void load()}>重新读取设置</button></p>}
    {notice&&<p role="status">{notice}</p>}
    {!saved?<p>{busy?"正在读取…":"暂时无法读取设置。"}</p>:<form onSubmit={save}>
      {!!saved.effectiveOn&&<p className="reading-muted">最近保存的安排：从 {saved.effectiveOn} 的作业起使用。</p>}
      {!rules.length&&<p>暂未设置限时加奖。</p>}
      {rules.map((r,i)=><fieldset key={r.id} disabled={busy} className={styles.rule}>
        <legend>规则 {i+1}</legend>
        <label>规则名称<input maxLength={60} value={r.name} required onChange={e=>update(r.id,{name:e.target.value})}/></label>
        <label className="reading-checkbox"><input type="checkbox" checked={r.enabled} onChange={e=>update(r.id,{enabled:e.target.checked})}/>启用此规则</label>
        <label>适用作业<select value={r.kind} onChange={e=>update(r.id,{kind:e.target.value as HomeworkDeadlineRule["kind"],endsOn:e.target.value==="dates"?(r.endsOn??r.startsOn):r.endsOn})}><option value="weekly">每周重复</option><option value="dates">指定日期／假期</option></select></label>
        {r.kind==="weekly"&&<label>每周哪天布置的作业<select value={r.weekday} onChange={e=>update(r.id,{weekday:Number(e.target.value)})}>{days.map((d,n)=><option value={n} key={d}>{d}</option>)}</select></label>}
        <div className={styles.pair}><label>{r.kind==="dates"?"作业开始日期":"规则开始日期"}<input type="date" value={r.startsOn} required onChange={e=>update(r.id,{startsOn:e.target.value})}/></label>
        <label>{r.kind==="dates"?"作业结束日期":"规则结束日期（可选）"}<input type="date" value={r.endsOn??""} required={r.kind==="dates"} min={r.startsOn} onChange={e=>update(r.id,{endsOn:e.target.value||null})}/></label></div>
        {r.kind==="dates"&&<p className="reading-muted">一整份假期作业只填它所属的那一天；按天布置时可选日期范围，每天分别结算。指定日期规则优先于每周规则，不叠加。</p>}
        {r.tiers.map((t,n)=><div className={styles.tier} key={n}>
          <div className={styles.tierHead}><strong>第 {n+1} 档</strong>
            <button type="button" className="text-button" disabled={r.tiers.length===1} onClick={()=>update(r.id,{tiers:r.tiers.filter((_,j)=>j!==n)})}>移除此档</button>
          </div>
          <div className={styles.tierFields}>
            <label>第几天<NumberInput aria-label="作业日后第几天" value={t.dayOffset} min={0} max={60} required onValueChange={v=>update(r.id,{tiers:r.tiers.map((x,j)=>j===n?{...x,dayOffset:v}:x)})}/></label>
            <label>几点之前<input type="time" value={t.time} required onChange={e=>update(r.id,{tiers:r.tiers.map((x,j)=>j===n?{...x,time:e.target.value}:x)})}/></label>
            <label>小脚步<NumberInput aria-label="额外小脚步" value={t.points} min={1} max={100} required onValueChange={v=>update(r.id,{tiers:r.tiers.map((x,j)=>j===n?{...x,points:v}:x)})}/></label>
          </div>
        </div>)}
        <p className="reading-muted">0 表示作业当天，1 表示次日。按截止时间先后排列，越早完成奖励越多。</p>
        <div className={styles.actions}><button type="button" className="button secondary" disabled={r.tiers.length>=5} onClick={()=>update(r.id,{tiers:[...r.tiers,{dayOffset:r.tiers.at(-1)!.dayOffset+1,time:r.tiers.at(-1)!.time,points:r.tiers.at(-1)!.points}]})}><Plus size={16}/>增加一档</button>
        <button type="button" className="text-button" onClick={()=>setRules(rows=>rows.filter(x=>x.id!==r.id))}><Trash2 size={16}/>移除此规则</button></div>
      </fieldset>)}
      <div className={styles.actions}><button type="button" className="button secondary" disabled={busy||rules.length>=20} onClick={()=>setRules(rows=>[...rows,{id:crypto.randomUUID(),name:"",enabled:true,kind:"weekly",weekday:5,startsOn:deadlineDay(saved.today,1),endsOn:null,tiers:[{dayOffset:0,time:"22:00",points:1}]}])}><Plus size={16}/>新增限时规则</button>
      <button className="button primary" disabled={busy||!changed}><Save size={16}/>{busy?"正在保存…":"保存限时加奖"}</button></div>
      <p className="reading-muted">以必要照片上传完成、非书面作业记录完成的时间为准。AI 或家长晚确认不影响按时资格，重复上传不重复发奖。符合加速卡规则时，小脚步可翻倍。</p>
    </form>}
  </section>;
}
