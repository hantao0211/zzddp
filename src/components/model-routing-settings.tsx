"use client";
import { NumberInput } from "./number-input";
import { ChevronRight, Workflow } from "lucide-react";
import { useEffect, useState } from "react";
import { accountRequest } from "./account-login";
import { reviewModels, type ModelOverview, type ReviewedQuestion } from "../domain/model-policy";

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
  const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const [questionKey,setQuestionKey]=useState<string | null>(null);
  const [page,setPage]=useState(0);
  const pages=Math.ceil(data.recent.length/pageSize);
  const current=Math.min(page,Math.max(0,pages-1));
  const visible=data.recent.slice(current*pageSize,(current+1)*pageSize);
  return <section className="card"><h2><Workflow size={22} aria-hidden="true" />双模型与费用</h2>
    <p>DeepSeek 负责日常任务。识读或正误出现冲突时，可让 OpenAI 独立核对原图。</p>
    <form onSubmit={async e=>{
      e.preventDefault(); if(busy)return; setBusy(true);setMessage("");
      try{
        const saved=await accountRequest("admin/model-policy",draft,"PATCH") as ModelOverview;
        setDraft(saved.policy); await refresh(); setMessage("模型设置已保存");
      }catch(error){setMessage((error as Error).message)}finally{setBusy(false)}
    }}>
      <label>日常模型 · DeepSeek<input required pattern="[A-Za-z0-9][A-Za-z0-9._:\-]{0,99}" value={draft.dailyModel} onChange={e=>setDraft({...draft,dailyModel:e.target.value})}/></label>
      <label>疑题复核 · OpenAI<select value={draft.reviewModel} onChange={e=>setDraft({...draft,reviewModel:e.target.value as typeof draft.reviewModel})}>{reviewModels.map(m=><option key={m}>{m}</option>)}</select></label>
      <label>每月 OpenAI 预算（美元）<NumberInput min="0" max="1000" step="0.01" required value={draft.monthlyUsd} onValueChange={value=>setDraft({...draft,monthlyUsd:value})}/></label>
      <label>每日自动复核上限（题）<NumberInput min="0" max="100" required value={draft.dailyQuestions} onValueChange={value=>setDraft({...draft,dailyQuestions:value})}/></label>
      <small>任一上限设为 0 即关闭自动复核。首次启用或更换启用的模型时，用一张模拟图验证。OpenAI 验证计入本月预算。</small>
      <button className="button primary" disabled={busy}>{busy?"正在保存…":"保存模型设置"}</button>
      {message && <p role="status">{message}</p>}
    </form>
    <p>本月预算占用 {usd(data.usedUsd)} / {usd(data.policy.monthlyUsd)} · 今日已申请 {data.today} 题</p>
    <details onToggle={event=>{if(!event.currentTarget.open)setPage(0);}}>
      <summary>复核用量明细{data.recent.length>0 && ` · 最近 ${data.recent.length} 条`}</summary>
      <small>按北京时间统计。预估按返回的 token 计算，预算占用还包括缓存写入余量；用量未返回时保留本次预留。</small>
      {pages>1 && <div className="review-usage-pages" role="group" aria-label="复核用量分页">
        <button type="button" className="text-button" disabled={current===0} onClick={()=>setPage(current-1)}>上一页</button>
        <span aria-live="polite">第 {current+1} / {pages} 页</span>
        <button type="button" className="text-button" disabled={current+1>=pages} onClick={()=>setPage(current+1)}>下一页</button>
      </div>}
      {visible.length===0?<p>还没有 OpenAI 复核记录。</p>:visible.map((r,i)=><article key={current*pageSize+i} className="review-usage-row">
        {r.questionKey ? <button type="button" className="review-question-link" aria-label={`查看题目：${r.title}`} onClick={()=>setQuestionKey(r.questionKey!)}>
          <strong>{r.title}</strong><ChevronRight size={18} aria-hidden="true" />
        </button> : <strong>{r.title}</strong>}
        {r.unavailableReason && <small>{r.unavailableReason}</small>}
        <small>{r.day} · {r.reason} · {r.model}</small>
        <small>{r.outcome || ({failed:"调用失败",interrupted:"调用中断",running:"复核中"}[r.status] ?? "已完成")} · {r.estimate===null?"预留":"预估"} {usd(r.estimate ?? r.amount)}</small>
      </article>)}
    </details>
    {questionKey && <ReviewQuestionDialog key={questionKey} reviewKey={questionKey} close={()=>setQuestionKey(null)} />}
  </section>;
}
