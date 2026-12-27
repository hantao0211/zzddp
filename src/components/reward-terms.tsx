import type {ReactNode} from "react";
import type {Reward} from "@/domain/reading";
import {money,type RewardContract} from "@/domain/growth-economy";

type Terms = Reward | RewardContract;

export function offerDate(day:string|null){
  return day ? day.split("-").map(Number).join("/") : "长期有效";
}

const applicationClock=new Intl.DateTimeFormat("zh-CN",{
  timeZone:"Asia/Shanghai",year:"numeric",month:"numeric",day:"numeric",
  hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23",
});

export function redemptionTime(createdAt:string){
  // A date-only record has no known time of day.
  if(/^\d{4}-\d{2}-\d{2}$/.test(createdAt))return offerDate(createdAt);
  const timestamp=Date.parse(createdAt);
  return Number.isFinite(timestamp)?applicationClock.format(timestamp):"时间未记录";
}

export function rewardFrequency(r:Terms){
  return [
    r.monthLimit && `每月限${r.monthLimit}次`,
    r.monthlyFreeCount>0 && `含赠送${r.monthlyFreeCount}次`,
    r.yearLimit && `每年限${r.yearLimit}次`,
  ].filter(Boolean).join(" · ") || "不限次数";
}

export function TermRow({label,children}:{label:string;children:ReactNode}){
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}

export function RewardTerms({reward:r,history=false}:{reward:Terms;history?:boolean}){
  const usage="usage" in r ? r.usage : undefined;
  const used=usage && [
    r.monthLimit && `本月已用 ${usage.monthCount ?? 0} 次`,
    r.yearLimit && `今年已用 ${usage.yearCount ?? 0} 次`,
  ].filter(Boolean).join(" · ");
  return <>
    <dl className="reward-facts">
      {!!r.durationMinutes&&<TermRow label="每次使用时长">{r.durationMinutes} 分钟<small>家长批准后，点开始使用才计时；可暂停和继续，关闭页面不会暂停。开始后本次兑换不再取消返还，暂停保留剩余时间。</small></TermRow>}
      <TermRow label="兑换频率">{rewardFrequency(r)}{used&&<small>{used}</small>}</TermRow>
      {r.monthlyFreeCount>0&&<TermRow label="每月赠送">每月 {r.monthlyFreeCount} 次免费，月底未兑换不累计。{"monthlyFreeRemaining" in r&&<small>本月还可免费 {r.monthlyFreeRemaining??0} 次{r.monthlyFreeUntil?`，名额有效至 ${offerDate(r.monthlyFreeUntil)}`:""}；之后每次 {r.cost} 个小脚步。</small>}</TermRow>}
      {history&&r.startsOn&&<TermRow label="开始申请">{offerDate(r.startsOn)}</TermRow>}
      <TermRow label="申请截止">{offerDate(r.expiresOn)}</TermRow>
      {!!r.version && !("legacy" in r && r.legacy) && <TermRow label="使用期限">家长同意后 {r.useDays} 天内使用</TermRow>}
      {!!r.valueCents&&<TermRow label="单次上限">{money(r.valueCents)} 元</TermRow>}
      {r.tiers&&history&&<TermRow label="分档计价">每 {money(r.tiers.widthCents)} 元一档，依次为 {r.tiers.steps.join("、")} 个小脚步。每月累计按比例向上取整。</TermRow>}
      {r.kind==="shopping"&&r.monthlyBudgetCents!=null&&<TermRow label="每月额度">{money(r.monthlyBudgetCents)} 元</TermRow>}
      {!!r.version&&!history&&<TermRow label="当前约定">第{r.version}版</TermRow>}
    </dl>
    {r.description&&<p className="reward-description-full">{r.description}</p>}
    {r.changeReason&&<p className="reading-parent-note"><strong>家长更正</strong>　{r.changeReason}</p>}
  </>;
}
