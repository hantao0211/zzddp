"use client";
import { NumberInput } from "./number-input";
import { ChevronRight, Workflow } from "lucide-react";
import { useEffect, useState } from "react";
import { accountRequest } from "./account-login";
import { reviewModels, retryModelFor, type ModelOverview, type ReviewedQuestion } from "../domain/model-policy";

import { ReadingCheckinDialog } from "./reading-checkin-dialog";
import { QuestionCard } from "./grading-panel";

function ReviewQuestionDialog({reviewKey,close}:{reviewKey:string;close:()=>void}) {
  const [detail,setDetail]=useState<ReviewedQuestion | null>(null);
  const [error,setError]=useState("");
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    setError("");
    accountRequest("admin/model-reviews/"+encodeURIComponent(reviewKey)+"/question",undefined,"GET",controller.signal)
      .then(value=>{if(!controller.signal.aborted)setDetail(value);})
      .catch(e=>{if(!controller.signal.aborted)setError(e.message);});
    return ()=>controller.abort();
  },[reviewKey,attempt]);
  return <ReadingCheckinDialog title="复核题目" backText="返回明细" onBack={close}>
    {detail ? <>
      <p className="grade-detail-source">{detail.date} · {detail.subject} · {detail.title}{detail.archived && " · 历史批次"}</p>
      {detail.unfinished && <p>这次批改未完成，以下保留当时的识读和复核记录。</p>}
      <QuestionCard detailMode showChat={false} {...detail} />
    </> : error ? <p role="alert">{error} <button className="text-button" onClick={()=>retry(attempt+1)}>重试</button></p>
      : <p role="status">正在读取题目…</p>}
  </ReadingCheckinDialog>;
}

const pageSize = 5;
const usd = (value:number) => "$" + value.toLocaleString("en-US",{maximumFractionDigits:4});
export function ModelRoutingSettings({data,refresh}:{data:ModelOverview;refresh:()=>Promise<void>}) {
  const [draft,setDraft]=useState(data.policy);
  const dailyProvider=draft.dailyProvider ?? "deepseek";
  const reviewProvider=draft.reviewProvider ?? "openai";
  const [reviewChoices,setReviewChoices]=useState({deepseek:data.policy.reviewProvider==="deepseek" ? data.policy.reviewModel : "deepseek-flash",openai:data.policy.reviewProvider!=="deepseek" ? data.policy.reviewModel : data.policy.retryModel ?? reviewModels[0]});
  const [dailyModels,setDailyModels]=useState({deepseek:data.policy.dailyProvider!=="openai" ? data.policy.dailyModel : "deepseek-flash",openai:data.policy.dailyProvider==="openai" ? data.policy.dailyModel : data.policy.reviewProvider!=="deepseek" ? data.policy.reviewModel : reviewModels[0]});
  const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const [questionKey,setQuestionKey]=useState<string | null>(null);
  const [page,setPage]=useState(0);
  const pages=Math.ceil(data.recent.length/pageSize);
  const current=Math.min(page,Math.max(0,pages-1));
  const visible=data.recent.slice(current*pageSize,(current+1)*pageSize);
  return <section className="card"><h2><Workflow size={22} aria-hidden="true" />模型与费用</h2>
    <p>日常任务可选择 DeepSeek 或 OpenAI，包括作业、试卷、阅读、练习和对话。</p>
    <form onSubmit={async e=>{
      e.preventDefault(); if(busy)return; setBusy(true);setMessage("");
      try{
        const saved=await accountRequest("admin/model-policy",draft,"PATCH") as ModelOverview;
        setDraft(saved.policy); await refresh(); setMessage("模型设置已保存");
      }catch(error){setMessage((error as Error).message)}finally{setBusy(false)}
    }}>
      <label>日常服务商<select value={dailyProvider} onChange={e=>{
        const provider=e.target.value as "deepseek" | "openai";
        setDailyModels({...dailyModels,[dailyProvider]:draft.dailyModel});
        setDraft({...draft,dailyProvider:provider,dailyModel:dailyModels[provider]});
      }}><option value="deepseek">DeepSeek</option><option value="openai">OpenAI</option></select></label>
      {dailyProvider === "openai"
        ? <label>日常模型 · OpenAI<select value={draft.dailyModel} onChange={e=>setDraft({...draft,dailyModel:e.target.value})}>{reviewModels.map(m=><option key={m}>{m}</option>)}</select></label>
        : <label>日常模型 · DeepSeek<input required pattern="[A-Za-z0-9][A-Za-z0-9._:\-]{0,99}" value={draft.dailyModel} onChange={e=>setDraft({...draft,dailyModel:e.target.value})}/></label>}
      {dailyProvider === "openai" && <p role="note">OpenAI 负责日常任务，费用计入下方月预算；原有两轮核对保留，疑题可按下方所选模型再独立复核。语音识别和朗读服务不随此设置切换。</p>}
      <label>复核服务商<select value={reviewProvider} onChange={e=>{
        const provider=e.target.value as "deepseek"|"openai";
        setReviewChoices({...reviewChoices,[reviewProvider]:draft.reviewModel});
        setDraft({...draft,reviewProvider:provider,reviewModel:reviewChoices[provider],retryModel:reviewProvider==="openai" ? draft.reviewModel as typeof reviewModels[number] : draft.retryModel});
      }}><option value="deepseek">DeepSeek</option><option value="openai">OpenAI</option></select></label>
      {reviewProvider==="openai"
        ? <label>复核模型 · OpenAI<select value={draft.reviewModel} onChange={e=>setDraft({...draft,reviewModel:e.target.value})}>{reviewModels.map(m=><option key={m}>{m}</option>)}</select></label>
        : <label>复核模型 · DeepSeek<input required pattern="[A-Za-z0-9][A-Za-z0-9._:\-]{0,99}" value={draft.reviewModel} onChange={e=>setDraft({...draft,reviewModel:e.target.value})}/></label>}
      <small>{dailyProvider===reviewProvider && draft.dailyModel===draft.reviewModel ? "与日常使用同一模型时，会另起一次独立复核；这不属于跨模型验证。" : "日常与复核分别调用各自选定的模型。"}</small>
      <div className="admin-pair"><label>OpenAI 月预算（美元）<NumberInput aria-label="每月 OpenAI 预算（美元）" min="0" max="1000" step="0.01" required value={draft.monthlyUsd} onValueChange={value=>setDraft({...draft,monthlyUsd:value})}/></label>
      <label>每日自动复核上限（次）<NumberInput aria-label="每日自动复核上限（次）" min="0" max="100" required value={draft.dailyQuestions} onValueChange={value=>setDraft({...draft,dailyQuestions:value})}/></label></div>
      <label className="reading-checkbox"><input type="checkbox" checked={!!draft.retryFailedTasks} onChange={e=>setDraft({...draft,retryFailedTasks:e.target.checked})}/> 日常模型调用中断时，允许将本步骤的文字和图片交给另一家服务复测一次（{dailyProvider==="openai"?"OpenAI → DeepSeek":"DeepSeek → OpenAI"}）</label>
      {dailyProvider==="deepseek" && reviewProvider==="deepseek" && draft.retryFailedTasks && <label>中断复测模型 · OpenAI<select value={retryModelFor(draft)} onChange={e=>setDraft({...draft,retryModel:e.target.value as typeof reviewModels[number]})}>{reviewModels.map(m=><option key={m}>{m}</option>)}</select></label>}
      <small>每个失败步骤最多接替一次；接替失败就停止，不会切回原服务。所有 OpenAI 调用共用月预算；预算不足（含设为 0）时，日常任务和复核自动使用 DeepSeek 继续处理；若这一步已经接替过，则停止并保留中断状态。DeepSeek 按其服务计费，不计入 OpenAI 预算。两家服务的额外复核与中断复测共用每日上限，日常调用不占此上限。更换启用的模型先用模拟图验证，通过后才保存；验证预算不足时保留原设置，不用其他模型冒充验证。</small>
      <button className="button primary" disabled={busy}>{busy?"正在保存…":"保存模型设置"}</button>
      {message && <p role="status">{message}</p>}
    </form>
    <p role="note">预算不足时自动接替：DeepSeek{data.budgetFallbackModel && ` · ${data.budgetFallbackModel}`}。预算恢复后，新任务按原模型设置处理，已完成结果保留。</p>
    <p>本月预算占用 {usd(data.usedUsd)} / {usd(data.policy.monthlyUsd)} · 今日额外复核 {data.today} 次</p>
    <details onToggle={event=>{if(!event.currentTarget.open)setPage(0);}}>
      <summary>模型调用明细{data.recent.length>0 && ` · 最近 ${data.recent.length} 条`}</summary>
      <small>按北京时间统计。OpenAI 预算包含用量预估与预留；DeepSeek 记录包含额外复核和预算不足时的接替调用，不计入 OpenAI 预算。</small>
      {pages>1 && <div className="review-usage-pages" role="group" aria-label="调用用量分页">
        <button type="button" className="text-button" disabled={current===0} onClick={()=>setPage(current-1)}>上一页</button>
        <span aria-live="polite">第 {current+1} / {pages} 页</span>
        <button type="button" className="text-button" disabled={current+1>=pages} onClick={()=>setPage(current+1)}>下一页</button>
      </div>}
      {visible.length===0?<p>还没有调用记录。</p>:visible.map((r,i)=><article key={current*pageSize+i} className="review-usage-row">
        {r.questionKey ? <button type="button" className="review-question-link" aria-label={`查看题目：${r.title}`} onClick={()=>setQuestionKey(r.questionKey!)}>
          <strong>{r.title}</strong><ChevronRight size={18} aria-hidden="true" />
        </button> : <strong>{r.title}</strong>}
        {r.unavailableReason && <small>{r.unavailableReason}</small>}
        <small>{r.day} · {r.reason} · {r.provider==="deepseek"?"DeepSeek":"OpenAI"} · {r.model}</small>
        <small>{r.outcome || ({failed:"调用失败",interrupted:"调用中断",running:"调用中"}[r.status] ?? "已完成")} · {r.provider==="deepseek"?"DeepSeek 计费，不计入 OpenAI 预算":`${r.estimate===null?"预留":"预估"} ${usd(r.estimate ?? r.amount)}`}</small>
      </article>)}
    </details>
    {questionKey && <ReviewQuestionDialog key={questionKey} reviewKey={questionKey} close={()=>setQuestionKey(null)} />}
  </section>;
}
