"use client";
import {SummerTrial} from "./summer-trial";
import {SeasonJournal} from "./season-journal";
import {useParentRequests} from "./parent-requests";
import {RoomAdminPanel} from "./room-admin";
import {Printer} from "lucide-react";
import settingsStyles from "./settings-layout.module.css";
import { NumberInput } from "./number-input";
import { ModelRoutingSettings } from "./model-routing-settings";
import type { ModelOverview } from "../domain/model-policy";
import { BackLabel } from "./back-label";
import { useEffect, useState } from "react";
import { AccountLogin, accountRequest, sessionChanged } from "./account-login";
import { ROLE_LABELS, type Role, type Viewer } from "@/domain/accounts";
import { CalendarDays, Brain, Users, Settings, KeyRound, ArrowRight, Gauge, Bot, Server } from "lucide-react";
import { AdminIdentity, AdminNavigation, useAdminSection } from "./admin-navigation";
import { FailedPage } from "./task-grading-review";
import type { GradingBatchView } from "@/domain/grading";
import { homeworkRequest } from "@/services/homework-gateway";
import { KnowledgePanel } from "./knowledge-panel";
import { HomeworkUsageDetails } from "./homework-usage";
import type { HomeworkUsage } from "@/domain/homework-usage";
import type { HomeworkQuota } from "@/domain/homework-quota";
import type { KnowledgeCatalog, LearnedMemory } from "@/domain/memory";
type Member = Viewer & { active: boolean };
type Overview = { modelRouting?: ModelOverview; homeworkUsage?: HomeworkUsage | null; homeworkQuota?: HomeworkQuota | null; viewer: Viewer; days: { date: string; status: string; note: string; tasks: number; originals: number; uploads: number; grading: { passedWithNote?: number; correct: number; wrong: number; blank: number; uncertain: number; pending: number; failed: number } }[]; memories: LearnedMemory[]; knowledge?: KnowledgeCatalog; legacyAccess: boolean; limits: { chat: number; asr: number; tts: number }; usage: { chat: number; asr: number; tts: number }; day: string; service: { provider: string; model: string } | null; features: { autoGrading: boolean; writtenCompletion: boolean } };
const settingsSections = [
  { id: "records", label: "学习记录", icon: CalendarDays }, { id: "memories", label: "知识记忆", icon: Brain },
  { id: "accounts", label: "家庭账号", icon: Users }, { id: "settings", label: "家庭设置", icon: Settings },
  { id: "room", label: "托班小练习", icon: Printer },
  { id: "password", label: "修改密码", icon: KeyRound },
];
const label: Record<string, string> = { processed: "已整理", queued: "整理中", failed: "整理失败", waiting_memo: "等待备忘录", needs_rescan: "部分内容需补拍" };
function DayGradingFailures({ day }: { day: Overview["days"][number] }) {
  const [pages, setPages] = useState<GradingBatchView[] | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setPages(null);
    homeworkRequest<{ batches: GradingBatchView[] }>(`/grading?date=${day.date}`, { signal: controller.signal })
      .then(({ batches }) => {
        if (!controller.signal.aborted) setPages(batches.filter(page => page.status === "failed"));
      })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [day, revision]);
  if (pages?.length === 0) return null;
  const count = pages?.length ?? day.grading.failed;
  const exhausted = pages?.filter(page => page.retryAllowed === false).length ?? 0;
  return <details>
    <summary>{count} 页批改中断{exhausted > 0 && (exhausted === count ? " · 均已达重试上限" : ` · ${exhausted} 页已达重试上限`)}</summary>
    {error ? <p role="alert">{error} <button className="text-button" onClick={() => setRevision(n => n + 1)}>重新读取详情</button></p>
      : pages === null ? <p role="status">正在读取批改详情…</p>
      : pages.map(page => <FailedPage key={page.id} date={day.date} batch={page}
          label={`${page.subject} · ${page.title}`} canManage={page.retryAllowed === true} />)}
  </details>;
}
function MemberEditor({ member, saved }: { member: Member; saved: () => Promise<void> }) {
  const [name, setName] = useState(member.name), [role, setRole] = useState<Role>(member.role), [active, setActive] = useState(member.active), [password, setPassword] = useState(""), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  return <form className="admin-member" aria-label={`编辑账号 ${member.username}`} onSubmit={async e => { e.preventDefault(); setBusy(true); setMessage(""); try { const result = await accountRequest(`admin/accounts/${member.id}`, { name, role, active, ...(password ? { password } : {}) }, "PATCH"); setPassword(""); setMessage("已保存"); if (result.signInAgain) { sessionChanged(); location.reload(); } else await saved(); } catch (e) { setMessage((e as Error).message); } finally { setBusy(false); } }}><h3>{member.username} · {ROLE_LABELS[member.role]}</h3><label>称呼<input value={name} onChange={e => setName(e.target.value)} maxLength={30} required /></label><label>权限<select aria-label="权限" value={role} onChange={e => setRole(e.target.value as Role)}>{Object.entries(ROLE_LABELS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label><label className="admin-check"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} />账号可用</label><label>重设密码（留空不改）<input type="password" autoComplete="new-password" minLength={8} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} /></label><small>停用或重设密码会退出该账号已登录的设备。</small><button className="button primary" disabled={busy}>保存账号</button>{message && <p role="status">{message}</p>}</form>;
}
function OwnPassword({ changed }: { changed: () => Promise<void> }) {
  const [currentPassword, setCurrentPassword] = useState(""), [password, setPassword] = useState(""), [confirmation, setConfirmation] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  return <section className="card admin-auth"><h2>修改我的密码</h2><p>修改后，此账号在所有设备上都会退出，请用新密码重新登录。</p><form onSubmit={async e => { e.preventDefault(); setError(""); if (password !== confirmation) { setError("两次新密码不一致，请检查。"); return; } setBusy(true); try { await accountRequest("admin/password", { currentPassword, password }, "PATCH"); setCurrentPassword(""); setPassword(""); setConfirmation(""); await changed(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } }}><label>当前密码<input type="password" autoComplete="current-password" minLength={8} maxLength={128} value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} required /></label><label>新密码<input type="password" autoComplete="new-password" minLength={8} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} required /></label><label>再次输入新密码<input type="password" autoComplete="new-password" minLength={8} maxLength={128} value={confirmation} onChange={e => setConfirmation(e.target.value)} required /></label><button className="button primary" disabled={busy}>{busy ? "正在修改…" : "保存新密码"}</button>{error && <p role="alert" className="form-error">{error}</p>}</form></section>;
}
export function ParentAdmin() {
  const [status, setStatus] = useState<"loading" | "setup" | "login" | "child" | "ready" | "error">("loading"), [overview, setOverview] = useState<Overview | null>(null), [members, setMembers] = useState<Member[]>([]), [message, setMessage] = useState(""), [busy, setBusy] = useState(false);
  const {counts,reload}=useParentRequests(status==="ready"?overview?.viewer.id:undefined);
  const sections=settingsSections.filter(item=>item.id!=="accounts"||overview?.viewer.role==="admin");
  const [tab, setTab] = useAdminSection(overview?.viewer.id, "settings", sections);
  const [setupCode, setSetupCode] = useState(""), [username, setUsername] = useState(""), [name, setName] = useState(""), [password, setPassword] = useState(""), [role, setRole] = useState<Role>("child"), [limits, setLimits] = useState({ chat: 100, asr: 30, tts: 40 });
  const [homeworkLimit, setHomeworkLimit] = useState("100");
  async function refresh() { const data = await accountRequest("admin/overview", undefined, "GET") as Overview; setOverview(data); setLimits(data.limits); setHomeworkLimit(String(data.homeworkQuota?.limit ?? 100)); if (data.viewer.role === "admin") { const result = await accountRequest("admin/accounts", undefined, "GET"); setMembers(result.items); } }
  async function load() { setMessage(""); try { const s = await accountRequest("status", undefined, "GET"); if (s.setupRequired) setStatus("setup"); else if (!s.authenticated) setStatus("login"); else if (s.viewer?.role !== "admin" && s.viewer?.role !== "parent") setStatus("child"); else { await refresh(); setStatus("ready"); } } catch (e) { setMessage((e as Error).message); setStatus("error"); } }
  useEffect(() => { void load(); }, []);
  async function action(work: () => Promise<void>, success = "已保存") { setBusy(true); setMessage(""); try { await work(); setMessage(success); } catch (e) { setMessage((e as Error).message); } finally { setBusy(false); } }
  useEffect(() => {
    if (status !== "ready" || tab !== "records") return;
    const updated = () => { void refresh().catch(e => setMessage(e.message)); };
    window.addEventListener("xiaobu:homework-updated", updated);
    return () => window.removeEventListener("xiaobu:homework-updated", updated);
  }, [status, tab]);
  async function logout() { await accountRequest("session", undefined, "DELETE"); sessionChanged(); setOverview(null); await load(); }
  if (status==="ready" && overview && new URLSearchParams(window.location.search).get("summerTrial")==="1") return <div className="admin-app"><main><SummerTrial key={overview.viewer.id}/></main></div>;
  return <div className={`admin-app ${settingsStyles.layout}`}><AdminIdentity name={overview?.viewer.name} role={overview ? ROLE_LABELS[overview.viewer.role] : undefined} logout={logout}/><main>
    {status === "loading" ? <p role="status">正在验证家长身份…</p> : status === "setup" ? <section className="card admin-auth"><h1>开通家长管理</h1><p>首次开通需要服务器上的一次性开通码。请由家长在小步服务器终端执行：</p><pre>sudo cat /var/lib/xiaobu-assistant/parent-setup-code</pre><p>此码只用于建立第一个管理员，开通后失效。旧家庭访问码不能开通管理员。</p><form onSubmit={e => { e.preventDefault(); void action(async () => { await accountRequest("parent-setup", { setupCode, username, name, password }); setSetupCode(""); setPassword(""); setUsername(""); setName(""); sessionChanged(); await load(); }); }}><label>一次性开通码<input type="password" autoComplete="off" value={setupCode} onChange={e => setSetupCode(e.target.value)} required /></label><label>家长登录名<input autoComplete="username" placeholder="例如 parent" pattern="[A-Za-z0-9_.-]{2,32}" value={username} onChange={e => setUsername(e.target.value)} required /></label><label>称呼<input value={name} onChange={e => setName(e.target.value)} maxLength={30} required /></label><label>设置密码（至少8位）<input type="password" autoComplete="new-password" minLength={8} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} required /></label><button className="button primary" disabled={busy}>建立家长管理员账号</button></form></section> : status === "login" ? <section className="card admin-auth"><h1>家长登录</h1><p>使用家长或管理员的独立账号，孩子账号不能进入管理页。</p><AccountLogin onSignedIn={() => void load()} /></section> : status === "child" ? <section className="card admin-auth"><h1>这里需要家长账号</h1><p>当前是孩子学习身份。管理家庭账号、知识记忆和设置，需要家长登录。</p><button className="button primary" onClick={() => void logout()}>切换到家长账号</button><a href="/"><BackLabel>返回学习空间</BackLabel></a></section> : status === "error" ? <section className="card"><h1>暂时未能打开管理页</h1><button className="button primary compact" onClick={() => void load()}>重新连接</button></section> : overview && <>
      <AdminNavigation counts={counts} sections={sections} current={tab} select={id => { setTab(id); setMessage(""); }} busy={busy} refresh={() => {void reload();void action(refresh, "已刷新学习资料");}}/>
      {tab === "room" && <RoomAdminPanel key={overview.viewer.id} pending={counts.quota+"-"+counts.password}/>}
      {tab === "password" && <OwnPassword changed={async () => { sessionChanged(); setOverview(null); setTab("records"); await load(); setMessage("密码已修改，请重新登录。"); }} />}
      {tab === "records" && <section className="admin-records">
        <header><h2>学习记录</h2><small>最近 {overview.days.length} 个记录日</small></header>
        {overview.days.map(day => <article className="admin-day" key={day.date}>
          <div className="admin-day-heading">
            <h3><time dateTime={day.date}>{day.date}</time></h3><span>{label[day.status] || "处理中"}</span>
            <a className="button primary admin-open-day" href={`/?studyDate=${day.date}`} aria-label="查看当天作业">查看作业<ArrowRight aria-hidden="true" size={15}/></a>
          </div>
          <p className="admin-day-summary"><span>{day.originals} 份原件</span><span>{day.tasks} 项作业</span>
            {day.grading.wrong > 0 && <span>{day.grading.wrong} 道错题</span>}
            {day.grading.blank > 0 && <span>{day.grading.blank} 处漏答</span>}
            {!!day.grading.passedWithNote && <span>{day.grading.passedWithNote} 题通过但存疑</span>}
            {day.grading.uncertain > 0 && <span>{day.grading.uncertain} 题未确认</span>}
            {day.grading.pending > 0 && <span>{day.grading.pending} 页待批改</span>}
            {day.grading.correct > 0 && !(day.grading.wrong || day.grading.blank || day.grading.uncertain || day.grading.pending) && <span>{day.grading.correct} 题正确</span>}
          </p>
          {["failed", "needs_rescan"].includes(day.status) && day.note && <p>{day.note}</p>}
          {day.grading.failed > 0 && <DayGradingFailures day={day} />}
          {day.status === "failed" && <div className="admin-day-retries"><button className="button primary compact" disabled={busy} onClick={() => { if (confirm("重新整理会调用AI，原件和已有记录保留。确定重试吗？")) void action(async () => { await accountRequest("learning/retry-day", { date: day.date }); await refresh(); }); }}>重试整理</button></div>}
        </article>)}
        {!overview.days.length && <p>尚未上传学习资料。</p>}
      </section>}
      {tab === "memories" && <KnowledgePanel refresh={refresh} knowledge={overview.knowledge || { rules: overview.memories, corrections: [], history: [] }} busy={busy} revoke={id => { if (confirm("停用这条知识？新作业和新对话将停止使用它。")) void action(async () => { await accountRequest(`memories/${id}/revoke`, {}); await refresh(); }); }} />}
      {tab === "accounts" && overview.viewer.role === "admin" && <><section className="card"><h2>新增家庭账号</h2><p>管理员可管理账号和设置；家长可查看记录、处理异常及知识；孩子可上传、看反馈和使用小助手。</p><form className="admin-create" onSubmit={e => { e.preventDefault(); void action(async () => { await accountRequest("admin/accounts", { username, name, password, role }); setUsername(""); setName(""); setPassword(""); await refresh(); }); }}><label>登录名<input autoComplete="off" pattern="[A-Za-z0-9_.-]{2,32}" placeholder="例如 child" value={username} onChange={e => setUsername(e.target.value)} required /></label><label>称呼<input value={name} onChange={e => setName(e.target.value)} maxLength={30} required /></label><label>密码<input type="password" autoComplete="new-password" minLength={8} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} required /></label><label>角色<select aria-label="角色" value={role} onChange={e => setRole(e.target.value as Role)}>{Object.entries(ROLE_LABELS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label><button className="button primary" disabled={busy}>建立账号</button></form></section><section className="card"><h2>已有账号</h2><div className="admin-members">{members.map(member => <MemberEditor key={member.id} member={member} saved={refresh} />)}</div></section></>}
      {tab === "settings" && <div className="admin-settings">
        <SeasonJournal area="settings" parent/>
        <section className="card admin-homework-quota" aria-label="作业每日AI额度"><h2><Gauge size={22} aria-hidden="true" />作业每日AI额度</h2><p>识别、整理、完成检查和自动批改共用，按北京时间每天零点重新计数。</p>{overview.homeworkQuota ? <><p className="admin-quota-usage">今天已用 <strong>{overview.homeworkQuota.calls}</strong> / {overview.homeworkQuota.limit} 次</p><form onSubmit={e => { e.preventDefault(); void action(async () => { await accountRequest("admin/homework-quota", { dailyCalls: Number(homeworkLimit) }, "PATCH"); await refresh(); }); }}><label className="admin-amount">每日AI调用上限<input type="number" inputMode="numeric" min={1} max={5000} step={1} value={homeworkLimit} onChange={e => setHomeworkLimit(e.target.value)} required /></label><small>默认100次，可设1—5000次。保存后立即生效，不清空已用次数；额度充足时，等待额度的任务会自动继续。</small><button className="button primary" disabled={busy}>保存作业额度</button></form>{overview.homeworkUsage && <HomeworkUsageDetails usage={overview.homeworkUsage} />}</> : <p>暂未读取到作业额度，请刷新重试。</p>}</section>
        {overview.viewer.role === "admin" && <>{overview.modelRouting && <ModelRoutingSettings data={overview.modelRouting} refresh={refresh}/>}<section className="card"><h2><Bot size={22} aria-hidden="true" />小助手每日额度</h2><p>按北京时间每天统计，全家共用；调整额度不会清空当天已使用次数。</p><form onSubmit={e => { e.preventDefault(); void action(async () => { await accountRequest("admin/limits", limits, "PATCH"); await refresh(); }); }}><div className="admin-quota-fields">{([["chat", "问答"], ["asr", "语音输入"], ["tts", "回答朗读"]] as const).map(([kind, text]) => <label key={kind}>{text}<small>已用 {overview.usage[kind]} 次</small><NumberInput min={1} max={5000} value={limits[kind]} onValueChange={value=> setLimits({ ...limits, [kind]: value })} required /></label>)}</div><button className="button primary" disabled={busy}>保存每日额度</button></form></section><section className="card"><h2><KeyRound size={22} aria-hidden="true" />旧家庭访问码</h2><p>{overview.legacyAccess ? "仍可用于进入孩子学习空间，没有家长管理权限。建立孩子独立账号后可以关闭。" : "已关闭，请使用独立账号登录。"}</p><button className="button primary plum-action" disabled={busy} onClick={() => { if (confirm(overview.legacyAccess ? "关闭后使用旧访问码的设备会退出，请确认孩子已有独立账号。" : "确定重新开启旧访问码吗？")) void action(async () => { await accountRequest("admin/legacy-access", { enabled: !overview.legacyAccess }, "PATCH"); await refresh(); }); }}>{overview.legacyAccess ? "关闭旧访问码" : "开启旧访问码"}</button></section><section className="card"><h2><Server size={22} aria-hidden="true" />当前服务</h2><p>DeepSeek · 直连{overview.service?.provider === "deepseek" && <strong>（当前默认 · {overview.service.model}）</strong>}</p>
        <p>OpenAI · 本机代理{overview.service?.provider === "openai" && <strong>（当前默认 · {overview.service.model}）</strong>}</p>
        {process.env.NEXT_PUBLIC_OPENAI_NODE_NOTE && <small>上次核实的代理节点 · {process.env.NEXT_PUBLIC_OPENAI_NODE_NOTE}</small>}
        {!overview.service && <p>默认模型信息暂不可用</p>}<p>自动批改：{overview.features.autoGrading ? "已启用" : "未启用"}；作答完成检查：{overview.features.writtenCompletion ? "已启用" : "未启用"}</p><small>模型密钥只在服务器配置，不会显示在网页。</small></section></>}</div>}
    </>}{message && <p className="admin-message" role="status">{message}</p>}
  </main></div>;
}
