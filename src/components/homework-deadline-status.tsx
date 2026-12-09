import type { HomeworkDeadlineStatus as Status } from "@/domain/homework-deadlines";
import {RewardAmount} from "./reward-amount";
import { StepAmount } from "./growth-tokens";
import styles from "./homework-deadlines.module.css";
const when=(value:string)=>new Date(value).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false});
export function HomeworkDeadlineStatus({value}:{value:Status}){
  return <div className={styles.status} role="status"><strong>{value.name}</strong>
    {value.state==="earned"?<p>限时完成加奖已到账 <StepAmount value={value.points} signed/></p>:value.state==="waiting"?<p>已按时提交，完成情况确认后额外攒 <StepAmount value={value.points} signed/>。</p>:value.state==="unknown"?<p>还缺可核对的完成上传时间，暂未发放限时加奖。</p>:value.state==="expired"?<p>限时加奖已结束，正常作业完成奖励仍保留。</p>:<p>{when(value.deadline!)} 前完成并上传，额外攒 <StepAmount value={value.points} signed/>。</p>}
    <details><summary>查看时间与奖励</summary><ul>{value.tiers.map(t=><li key={t.deadline}>{when(t.deadline)} 前：额外 <RewardAmount value={t.points} signed={false}/></li>)}</ul><p>北京时间；同一批作业只领一档。按有效提交时间判断，AI 批改或家长确认晚些完成不影响资格。</p></details>
  </div>;
}
