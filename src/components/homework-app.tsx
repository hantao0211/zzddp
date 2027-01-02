"use client";
import { SubjectBadge, SubjectBadges } from "@/components/subject-badge";
import {DailyJournal} from "./daily-journal";
import {SeasonJournal} from "./season-journal";
import {HomeworkDeadlineStatus} from "./homework-deadline-status";
import { HomeworkUploadList } from "./homework-upload-list";
import { BackLabel } from "./back-label";
import { PracticeCenter } from "./practice-center";
import { HomeworkScopeForm, HomeworkScopeSelect } from "./homework-scope-field";
import { scopeLabels } from "@/domain/practice";
import type { HomeworkScope, HomeworkScopeSource } from "@/domain/homework-scope";
import { CurriculumLibrary } from "./curriculum-library";
import { HomeworkDaySettings } from "./homework-day-settings";
import { resolveHomeworkDayPlan } from "@/domain/homework-calendar";
import { taskSubmission } from "@/domain/task-submission";
import { PhotoInput, PhotoActions, homeworkFormats } from "./photo-input";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { HomeworkNavigation, type HomeworkTab } from "./homework-navigation";
import { BookOpen, ChevronRight, Camera, ClipboardList, Download, FolderOpen, Heart, ImagePlus, LoaderCircle, LogOut, ShieldCheck, Sparkles, Sprout, Upload, X, MessageCircle, Pencil, CalendarDays, Sun, Snowflake, Flower2, Leaf } from "lucide-react";
import type { DailyReport, HomeworkSnapshot, UploadView, UploadTarget } from "@/domain/homework";
import { DaySchema, shanghaiDay } from "@/domain/homework";
import { reviewActivityLabel, needsReviewTraceUpdate } from "@/domain/review-policy";
import { taskGradingStatus } from "@/domain/grading";
import { GradingPanel, MistakeBook } from "./grading-panel";
import { useStudyNavigation } from "./study-navigation";
import { useStudyRefresh } from "./app-interactions";
import { StudyShell } from "./study-shell";
import { StudyHeadingDate, StudyPageHeading } from "./study-page-heading";
import { ExamShelf, type ExamReturn } from "./exam-shelf";
import { HomeStudyTools } from "./study-companion";
import { gardenSeason, gardenNotes } from "@/domain/garden-season";
import { JournalGarden, useJournalDecoration } from "./journal-garden";
import { FamilyNotes } from "./family-notes";
import { StatusIndicator, type StatusKind } from "./status-indicator";
import { AccountLogin, useViewer, sessionChanged } from "./account-login";
import { isParent, ROLE_LABELS } from "@/domain/accounts";
import { writtenCompletionLabel } from "@/domain/written-completion";
import { HomeworkPageRemove } from "./homework-page-remove";
import { HomeworkPhoto } from "./homework-photo";
import { PhotoPreviewButton } from "./photo-preview";
import { pagePhotoUrl } from "@/services/homework-photo";
import { TaskCompleteButton } from "./task-complete-button";
import { HomeworkTaskStatus } from "./homework-task-status";
import { MemoEditor } from "./memo-editor";
import type { HomeworkSummaryRow } from "@/domain/homework-summary";
import { homeworkActivityKind, homeworkProgress, homeworkSummary } from "@/domain/homework-summary";
import { gardenReminderTiming, homeworkHomeStatus, needsHomeworkUpload } from "@/domain/homework-home";
import type { Material } from "@/domain/contracts";
import { BrowserDemoGateway } from "@/services/browser-gateway";
import { getHomework, getRecentHomeworkDay, homeworkPost, homeworkRequest, HomeworkRequestError, uploadHomework } from "@/services/homework-gateway";

const labels: Record<string, string> = { uploading: "上传未完成", queued: "排队中", converting: "准备页面中", recognizing: "AI识别中", retrying: "等待重试", processed: "已整理", needs_rescan: "需要补拍或调整", failed: "整理未完成", empty: "还没有资料", waiting_memo: "等待备忘录" };
const uploadStatusKinds: Record<UploadView["status"], StatusKind> = {
  uploading: "partial", queued: "pending", converting: "in-progress", recognizing: "in-progress",
  retrying: "pending", processed: "done", needs_rescan: "missing", failed: "wrong",
};

function UploadStatusLabel({ status }: { status: UploadView["status"] }) {
  return <StatusIndicator kind={uploadStatusKinds[status]} className="hw-upload-status">{labels[status]}</StatusIndicator>;
}

function taskListStatus(task: DailyReport["tasks"][number], snapshot: HomeworkSnapshot | null): { kind: StatusKind; label: string } {
  if(task.schoolCompletion)return {kind:"done",label:"校内已完成 · 已上交"};
  if(taskSubmission(task)==="receipt"){const row=homeworkSummary(snapshot)?.rows.find(r=>r.id===task.id);return {kind:row?.activity.tone==="good"?"done":"uncertain",label:row?.activity.text||"通知回执待完成"};}
  const gradeCounts = snapshot?.grading?.tasks[task.id];
  if (gradeCounts && (gradeCounts.pending || gradeCounts.uncertain)) return taskGradingStatus(gradeCounts)!;
  if (snapshot?.completionFeedback?.[task.id]?.latest?.status === "confirmed") return { kind: "done", label: "已做完（家长确认）" };
  if (taskSubmission(task) === "self") {
    if (task.selfCompletion) return { kind: "done", label: "已完成（手动）" };
    if (task.reviewActivity?.status === "marked") return { kind: "done", label: "已做（有痕迹）" };
    return { kind: "neutral", label: "非书面 · 可直接完成" };
  }
  if (needsReviewTraceUpdate(task, snapshot?.reviewPolicy)) return { kind: "uncertain", label: "AI尚未按新规则判断" };
  const grading = taskGradingStatus(snapshot?.grading?.tasks[task.id]);
  if (grading) return grading;
  if (task.writtenCompletion) {
    const kind = { done: "done", incomplete: "blank", missing: "missing", unclear: "uncertain" } as const;
    return { kind: kind[task.writtenCompletion.status], label: writtenCompletionLabel(task.writtenCompletion)! };
  }
  if (task.reviewActivity) {
    const kind = { marked: "done", blank: "blank", missing: "missing", unclear: "uncertain" } as const;
    return { kind: kind[task.reviewActivity.status], label: reviewActivityLabel(task)! };
  }
  return ({
    none: { kind: "missing", label: "还没找到对应照片" }, partial: { kind: "partial", label: "对应待确认" },
    complete: { kind: "received", label: "已找到对应照片" }, uncertain: { kind: "uncertain", label: "AI未能判断" },
  } as const)[task.coverage];
}

function Dialog({ title, close, children, listDetail = false, backLabel = "返回列表" }: { backLabel?: string; listDetail?: boolean; title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; d?.showModal(); return () => d?.close(); }, []);
  return <dialog className={`dialog hw-dialog${listDetail ? " hw-list-detail" : ""}`} ref={ref} onCancel={(e) => { e.preventDefault(); close(); }} aria-label={title}><div className="dialog-header">{listDetail && <button className="text-button hw-back" onClick={close}><BackLabel>{backLabel}</BackLabel></button>}<h2>{title}</h2><button className="icon-button" onClick={close} aria-label="关闭"><X size={22} /></button></div><div className="dialog-body">{children}</div></dialog>;
}
function errorText(error: unknown) { return error instanceof Error ? error.message : "操作暂未完成，请稍后重试。"; }

function useGardenReminderWindow(date: string, active: boolean) {
  const [openDate, setOpenDate] = useState<string | null>(null);
  useEffect(() => {
    if (!active) {
      setOpenDate(null);
      return;
    }
    let timer: number | undefined;
    function sync() {
      window.clearTimeout(timer);
      const now = Date.now();
      const { open, nextChange } = gardenReminderTiming(date, now);
      setOpenDate(open && !document.hidden ? date : null);
      if (!document.hidden && nextChange !== null) {
        timer = window.setTimeout(sync, Math.min(nextChange - now, 2147483647));
      }
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, [date, active]);
  return active && openDate === date;
}

export function HomeworkApp({ onDemo, onDateChange, active=true }: { onDemo: () => void; onDateChange?: (date: string) => void; active?:boolean }) {
  const workspace=useStudyNavigation();
  const activeRef=useRef(active);activeRef.current=active;
  const [dateReady,setDateReady]=useState(false);
  const [date, setDate] = useState(shanghaiDay);
  const reminderWindow = useGardenReminderWindow(date, active);
  const { viewer, accounts, authenticated } = useViewer();
  const recentKey = `xiaobu-recent-homework-day:${viewer?.id || "legacy"}`;
  const [recentOwner, setRecentOwner] = useState("");
  const recent = recentOwner === recentKey;
  const updateRecent = useCallback((enabled: boolean) => {
    setRecentOwner(enabled ? recentKey : "");
    try {
      if (enabled) localStorage.setItem(recentKey, "1");
      else localStorage.removeItem(recentKey);
    } catch { /* Keep the selection in memory when browser storage is unavailable. */ }
  }, [recentKey]);
  useEffect(() => {
    if (new URLSearchParams(location.search).has("studyDate")) return;
    try { setRecentOwner(localStorage.getItem(recentKey) === "1" ? recentKey : ""); } catch {}
  }, [recentKey]);
  const dayPlanContext = useRef(""); dayPlanContext.current = `${viewer?.id || "legacy"}:${date}`;
  const journal = useJournalDecoration(viewer?.id || "legacy");
  const [allTasksVisible, setAllTasksVisible] = useState(false);
  useEffect(() => { setAllTasksVisible(false); }, [date, viewer?.id]);
  const canManage = !accounts || isParent(viewer);
  useEffect(() => { const update=()=>{const value = new URLSearchParams(location.search).get("studyDate"); if (value && DaySchema.safeParse(value).success) { setRecentOwner(""); setDate(value); }setDateReady(true);};update();window.addEventListener("popstate",update);return()=>window.removeEventListener("popstate",update); }, []);
  useEffect(() => { if(!dateReady)return;onDateChange?.(date);workspace?.setDate(date); }, [date, dateReady, onDateChange, workspace?.setDate]);
  const [savedSnapshot, setSnapshot] = useState<HomeworkSnapshot | null>(null);
  const [auth, setAuth] = useState<"loading" | "locked" | "ready" | "insecure">("loading");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const examReturn=useRef<(ExamReturn & {viewerId:string})|undefined>(undefined);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [tab, setTab] = useState<HomeworkTab>("today");
  useEffect(()=>{
    if(new URLSearchParams(location.search).has("gradingRun")) { setTab("grading");setDetailsOpen(true); }
  },[]);
  const [focusGradingFailures, setFocusGradingFailures] = useState(false);
  const [subject, setSubject] = useState("全部");
  const [upload, setUpload] = useState<{ kind: "memo" | "homework"; files: File[]; target?: UploadTarget } | null>(null);
  const pickedTarget = useRef<UploadTarget | undefined>(undefined);
  const picker = useRef<HTMLInputElement>(null), pickedKind = useRef<"memo" | "homework">("homework");
  const [scopeEditing, setScopeEditing] = useState<HomeworkScopeSource | null>(null);
  const [memoEdit, setMemoEdit] = useState<{ title?: string; subject?: string } | null>(null);
  const [notesOpen,setNotesOpen]=useState(false);
  const [rowStatusId, setRowStatusId] = useState<string | null>(null);
  const [daySettingsOpen, setDaySettingsOpen] = useState(false);
  const [dayPlanBusy, setDayPlanBusy] = useState(false);
  const [confirmingDate,setConfirmingDate]=useState(false);
  const [dayPlanError, setDayPlanError] = useState("");
  const [dayPlanChoice, setDayPlanChoice] = useState<{ context: string; noHomework: boolean } | null>(null);
  const [undoEdit, setUndoEdit] = useState<string | null>(null);
  useEffect(() => { setMemoEdit(null); setRowStatusId(null); setNotesOpen(false); setUndoEdit(null); setDaySettingsOpen(false); setDayPlanError(""); setDayPlanChoice(null); }, [date, viewer?.id]);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [legacy, setLegacy] = useState(false);
  useEffect(() => {
    if (!recent || !active || dayPlanBusy || auth !== "ready") return;
    const controller = new AbortController();
    let pending = false;
    let emptyNotified = false;
    async function syncRecentDate() {
      if (pending || document.hidden || document.querySelector("dialog[open]")) return;
      pending = true;
      try {
        const today = shanghaiDay();
        const latest = await getRecentHomeworkDay(today, controller.signal);
        if (controller.signal.aborted || document.querySelector("dialog[open]")) return;
        setDate(latest || today);
        if (!latest && !emptyNotified) setNotice("当前安排中没有可选的作业日，先显示今天。");
        emptyNotified = !latest;
      } catch (e) {
        if (!controller.signal.aborted) { updateRecent(false); setNotice(errorText(e)); }
      } finally { pending = false; }
    }
    void syncRecentDate();
    const timer = window.setInterval(syncRecentDate, 60000);
    window.addEventListener("focus", syncRecentDate);
    window.addEventListener("xiaobu:homework-updated", syncRecentDate);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", syncRecentDate);
      window.removeEventListener("xiaobu:homework-updated", syncRecentDate);
    };
  }, [recent, active, auth, dayPlanBusy, updateRecent]);
  const requestId = useRef(0), pendingReads=useRef(0), previousActive=useRef(active);
  const refresh = useCallback(async (background=false, signal?: AbortSignal) => {
    if(background&&pendingReads.current)return;
    const id = ++requestId.current;
    if (location.protocol !== "https:") { setAuth("insecure"); return; }
    pendingReads.current++;
    try {
      const result = await getHomework(date, signal);
      signal?.throwIfAborted();
      if (id !== requestId.current) return;
      setSnapshot(result); setAuth("ready"); setError("");
    } catch (e) {
      if (id !== requestId.current) return;
      if (e instanceof HomeworkRequestError && e.status === 401) { setAuth("locked"); setSnapshot(null); }
      else setError(signal?.aborted ? "刷新未完成，请稍后重试。" : errorText(e));
      if (signal) throw e;
    } finally {pendingReads.current--;}
  }, [date]);
  useStudyRefresh(signal => refresh(false, signal), active);
  useEffect(() => { setSnapshot(null); void refresh(); const timer = setInterval(() => { if (activeRef.current && !document.hidden) void refresh(true); }, 4000); const focus = () => { if(activeRef.current)void refresh(true); }; window.addEventListener("focus", focus); window.addEventListener("xiaobu:homework-updated", focus); window.addEventListener("xiaobu:session-changed", focus); return () => { clearInterval(timer); window.removeEventListener("focus", focus); window.removeEventListener("xiaobu:homework-updated", focus); window.removeEventListener("xiaobu:session-changed", focus); requestId.current++; }; }, [refresh]);
  useEffect(()=>{if(active&&!previousActive.current)void refresh(true);previousActive.current=active;},[active,refresh]);
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(""), 8000); return () => clearTimeout(timer); }, [notice]);
  async function login(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try { await homeworkPost("/assistant-api/session", { code }); setCode(""); await refresh(); }
    catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  const snapshot = savedSnapshot?.date === date ? savedSnapshot : null;
  const homeStatus = homeworkHomeStatus(snapshot);
  const summary = homeworkSummary(snapshot);
  const failedPhotos = snapshot?.uploads.filter(u=>u.kind==="homework" && u.status==="failed" &&
    u.date===date && u.files.some(f=>f.stored)) ?? [];
  const [resumingPhotos,setResumingPhotos]=useState(false);
  async function resumePhotos(){
    if(resumingPhotos || !canManage)return;
    setResumingPhotos(true);
    try {
      for(const upload of failedPhotos)await homeworkPost("/uploads/"+encodeURIComponent(upload.id)+"/retry",{});
    } catch(error){setNotice(errorText(error));}
    finally {setResumingPhotos(false);await refresh();}
  }
  const memoCheck=snapshot?.memoCheck;
  async function confirmMemoDate(){
    if(!memoCheck?.conflict||confirmingDate||!canManage)return;
    setConfirmingDate(true);
    try{
      await homeworkPost("/memo/confirm-date",{date,uploadId:memoCheck.uploadId,revision:memoCheck.revision,detected:memoCheck.conflict});
      await refresh();
    }catch(e){await refresh();setError(errorText(e))}
    finally{setConfirmingDate(false)}
  }
  const savedDayPlan = snapshot?.dayPlan || resolveHomeworkDayPlan(date, [1], null, !!snapshot?.uploads.length);
  const dayPlan = dayPlanChoice?.context === dayPlanContext.current ? { ...savedDayPlan, noHomework: dayPlanChoice.noHomework } : savedDayPlan;
  const progress = homeworkProgress(snapshot, summary, dayPlan.noHomework);
  const progressTitle = <div className="hw-progress-title"><h2>作业进展</h2><span role="status">{progress && <StatusIndicator kind={progress.kind} className="hw-progress-badge">{progress.text}</StatusIndicator>}</span></div>;
  async function saveDayPlan(value: { date: string; noHomework?: boolean | null; weekdays?: number[] }) {
    if (dayPlanBusy) return;
    const context = dayPlanContext.current;
    setDayPlanBusy(true); setDayPlanError("");
    if (value.weekdays === undefined && typeof value.noHomework === "boolean") setDayPlanChoice({ context, noHomework: value.noHomework });
    try {
      const updated = await homeworkPost<typeof savedDayPlan>("/day-plan", value);
      if (context !== dayPlanContext.current) return;
      setSnapshot(current => current?.date === value.date ? { ...current, dayPlan: updated } : current);
      await refresh(); setDaySettingsOpen(false);
    }
    catch (e) { if (context === dayPlanContext.current) setDayPlanError(errorText(e)); }
    finally { setDayPlanChoice(null); setDayPlanBusy(false); }
  }
  const rowStatus = summary?.rows.find(row => row.id === rowStatusId) || null;
  useEffect(() => { if (snapshot?.homeworkReward?.earned) window.dispatchEvent(new Event("xiaobu:growth-updated")); }, [date, snapshot?.homeworkReward?.earned]);
  const alreadyCovered = !!summary?.rows.length && summary.rows.every(row=>row.photo.tone==="good"&&row.activity.tone==="good");
  useEffect(()=>{const showHome=()=>{examReturn.current=undefined;setDetailsOpen(false);window.scrollTo({top:0,behavior:"instant"});};window.addEventListener("xiaobu:home-home",showHome);return()=>window.removeEventListener("xiaobu:home-home",showHome);},[]);
  useEffect(()=>{if(!detailsOpen)examReturn.current=undefined;},[detailsOpen]);
  function showDetails(value: boolean) { if(value)examReturn.current=undefined;setDetailsOpen(value); window.scrollTo({ top: 0, behavior: "instant" }); }
  function showGrading(view: "grading" | "mistakes" | "practice" | "materials", focusFailures = false) { setFocusGradingFailures(focusFailures); setTab(view); showDetails(true); }
  function uploadTarget(row: Pick<HomeworkSummaryRow,"id">): UploadTarget | undefined {
    const task = snapshot?.report?.tasks.find(task => task.id === row.id);
    if (task) return { taskId: task.id, subject: task.subject, title: task.title, requirement: task.requirement, format: task.format, scopeSource: snapshot?.taskScopeSources?.[task.id] };
  }
  function changeStudyDate(value: string) {
    updateRecent(false);
    setDate(value);
    setDetailId(null);
    setMemoEdit(null);
    setRowStatusId(null);
  }
  function chooseUpload(kind: "memo" | "homework", row?: Pick<HomeworkSummaryRow,"id">) {
    pickedKind.current = kind;
    pickedTarget.current = row ? uploadTarget(row) : undefined;
    if (row && !pickedTarget.current) return;
    picker.current?.click();
  }
  function taskUploadButton(row?: HomeworkSummaryRow) {
    if (!row?.uploadLabel) return null;
    return <button type="button" className="study-task-upload" onClick={() => chooseUpload("homework", row)} aria-label={`为${row.title}${row.uploadLabel}`}>
      <span>{row.uploadLabel}</span><ImagePlus size={16} aria-hidden="true" />
    </button>;
  }
  function openSourceAssignment(source: HomeworkScopeSource) {
    changeStudyDate(source.date);
    setTab(source.kind === "upload" ? "archive" : "today");
    showDetails(true);
    setScopeEditing(source);
  }
  function askAboutDay() { window.dispatchEvent(new CustomEvent("xiaobu:ask-homework", { detail: { date } })); }
  const vacation=!!snapshot?.vacation;
  const season=gardenSeason(date);
  const DayIcon={spring:Flower2,summer:Sun,autumn:Leaf,winter:Snowflake}[season];
  const dateControl = <StudyHeadingDate value={date} onChange={changeStudyDate} recent={recent} onRecentChange={enabled => {
    updateRecent(enabled);
    if (!enabled) setDate(shanghaiDay());
  }} />;
  const tasks = snapshot?.report?.tasks || [];
  const report = snapshot?.report;
  const noteCount = (report?.familyNotes?.length || 0) + (report?.uncertainties.length || 0) + (report?.unassigned.length || 0) + (report?.unclassified?.length || 0);
  const notesTitle = report?.uncertainties.length || report?.unassigned.length || report?.unclassified?.length ? "说明与待确认事项" : "家庭补充说明";
  const oldReviewTasks = tasks.filter((task) => needsReviewTraceUpdate(task, snapshot?.reviewPolicy));
  const filtered = snapshot?.uploads.filter((u) => subject === "全部" || u.subjects.includes(subject as "数学" | "英语" | "语文")) || [];
  const selectedTask = tasks.find(task => task.id === rowStatusId);
  const linkedUploads = selectedTask ? snapshot?.uploads.filter(upload => (upload.id === report?.memoId && selectedTask.memoEvidence.length > 0) ||
    upload.files.some(file => file.pages.some(page => selectedTask.evidence.some(item => item.fileId === page.id)))) : [];
  const detail = snapshot?.uploads.find((u) => u.id === detailId);
  async function retryDay() { try { await homeworkPost("/retry-day", { date }); await refresh(); } catch (e) { setNotice(errorText(e)); } }
  return <StudyShell viewer={viewer} page="home" className="hw-app" date={date} name={viewer?.name} roleLabel={viewer?ROLE_LABELS[viewer.role]:undefined} parent={isParent(viewer)} onLogout={auth==="ready"?async()=>{try{await homeworkRequest("/assistant-api/session",{method:"DELETE"});sessionChanged();await refresh();}catch(e){setNotice(errorText(e));}}:undefined}>
    {daySettingsOpen && <Dialog title="无作业日安排" close={() => { if (!dayPlanBusy) setDaySettingsOpen(false); }}><HomeworkDaySettings key={date} date={date} plan={dayPlan} busy={dayPlanBusy} save={value => void saveDayPlan(value)} />{dayPlanError && <p className="error-text" role="alert">{dayPlanError}</p>}</Dialog>}
    <main className="hw-main">
      {auth === "insecure" ? <section className="card hw-login"><ShieldCheck size={35} /><h1>安全打开学习空间</h1><p>真实作业上传和AI整理需要使用安全地址。</p><a className="button primary" href={location.href.replace(/^http:/u, "https:")}>打开安全地址</a><p>以前在此浏览器保存的文件仍然保留。可在下方示例空间查看、下载，再到安全地址上传。</p><button className="text-button" onClick={onDemo}>查看此浏览器的旧记录</button></section> : auth === "locked" ? <section className="card hw-login"><span className="hw-login-icon"><Heart size={32} /></span><div className="eyebrow">欢迎回到小步学习</div><h1>今天，也向前一小步</h1><p>{accounts ? "使用家长或孩子的独立账号登录，与小助手共用登录状态。" : "输入家庭访问码，查看作业和学习资料。与小助手使用同一个访问码。"}</p>{accounts ? <AccountLogin legacy onSignedIn={() => void refresh()} /> : <form onSubmit={login}><label htmlFor="family-code">8位家庭访问码</label><input id="family-code" name="code" type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]{8}" maxLength={8} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} required /><button className="button primary" disabled={busy}>{busy ? <LoaderCircle className="spin" size={18} /> : <ShieldCheck size={18} />}进入学习空间</button></form>}<p className="hw-secondary">这台设备会记住登录状态。公共设备使用后请退出。</p><a className="hw-account-entry" href="/admin/">家长登录与管理</a></section> : auth === "loading" ? <section className="card hw-login"><LoaderCircle className="spin" /><p>正在打开家庭学习空间…</p><button className="button primary compact" onClick={() => void refresh()}>重新连接</button></section> : <>
        {!detailsOpen ? <section className={`hw-simple-home ${summary ? "hw-home-with-summary" : ""}`} aria-label="交作业首页">
          <StudyPageHeading className="hw-heading hw-simple-heading" accessory={viewer&&<DailyJournal key={"daily-"+viewer.id} day={date} selectDay={changeStudyDate}/>} title={snapshot?.vacationName||"我的课业手账"} subtitle={<><DayIcon size={16} aria-hidden="true"/><span>{snapshot?.vacationMode||"新的一页，开始啦"}</span></>} aside={dateControl} />
          <JournalGarden season={season} viewerKey={viewer?.id ?? (authenticated ? "legacy" : null)}
            progress={active && !error && snapshot?.date === shanghaiDay() ? snapshot.gardenProgress : undefined}
            allowReadingReminder={reminderWindow}
            remindUpload={!vacation && reminderWindow && !upload && !busy && !error && needsHomeworkUpload(snapshot, dayPlan.noHomework)}
            plant={journal.plant} choosePlant={journal.choosePlant} sticker={journal.sticker} onChoose={journal.choose}
            hint={snapshot && !vacation && dayPlan.noHomework ? "今天没有作业，留点时间给喜欢的事。" : gardenNotes[season]} />
          <div className="study-home-grid"><div className="study-home-main">
          {viewer&&<SeasonJournal homeworkReward={snapshot?.date===date?snapshot.homeworkReward:undefined} key={viewer.id+date} day={date} parent={canManage} selectDay={changeStudyDate}/>}
          {vacation&&!!snapshot?.uploads.length&&<button className="text-button" onClick={()=>{setTab("archive");showDetails(true)}}><FolderOpen size={16}/>查看以往上传记录</button>}
          {!vacation&&<>{(!snapshot||!dayPlan.noHomework) && <div className="hw-upload-actions hw-primary-actions">
            <button onClick={() => chooseUpload("memo")}><span><ClipboardList size={25} aria-hidden="true"/></span><div><strong>拍备忘录</strong><small>记下今天要做什么</small></div></button>
            <button onClick={() => chooseUpload("homework")} className="study-primary-upload"><span><Camera size={25} aria-hidden="true"/></span><div><strong>交作业</strong><small>照片、扫描件都可以</small></div></button>
          </div>}
          {!dayPlan.noHomework&&snapshot?.homeworkReward?.timed&&<HomeworkDeadlineStatus value={snapshot.homeworkReward.timed}/>}
          {summary && <section className="hw-home-summary" aria-label="作业概况">
            <div className="hw-summary-heading">{progressTitle}<div><button className="text-button study-edit-list" onClick={() => setMemoEdit({})}><Pencil size={15} aria-hidden="true" />修改清单</button></div></div>
            {snapshot?.pending&&snapshot.report&&<p className="hw-summary-processing" role="status"><LoaderCircle size={15} className="spin" aria-hidden="true"/><span>{snapshot.memoEdits?.length ? "清单已更新，小步正在按新要求重新检查。" : `${snapshot.processing?.memo ? "新备忘录" : "新照片"}在后台整理，下面保留上次结果，可继续交作业。`}</span></p>}
            {!snapshot?.pending && failedPhotos.length>0 && <div className="hw-summary-processing" role="status">
              <span>{failedPhotos.length===1 ? failedPhotos[0].note || "照片识别中断，原件已保存。" :
                failedPhotos.length+" 组照片识别中断，原件已保存，不用重传。"}</span>
              {canManage&&<button type="button" disabled={resumingPhotos} className="button primary compact"
                onClick={()=>void resumePhotos()}>{resumingPhotos?"正在提交":"继续识别"}</button>}
            </div>}
            {snapshot?.status === "failed" && !snapshot.pending && !snapshot.uploads.some(u=>u.status==="failed") && <div className="hw-summary-processing" role="status"><span>{snapshot.memoEdits?.length ? "清单已更新，AI重新检查未完成。原照片可用于重试。" : "照片已保存，整理中断。可继续检查，不用重传。"}</span>{canManage && <button className="button primary compact" onClick={retryDay}>重新检查</button>}</div>}
            <div className="hw-summary-receipts"><span>备忘录：{summary.memo}</span><span>作业：{summary.homework}</span></div>
            {summary.rows.length ? <><table><colgroup><col className="journal-col-task"/><col className="journal-col-photo"/><col className="journal-col-completion"/></colgroup><thead><tr><th scope="col">作业</th><th scope="col">照片</th><th scope="col">完成情况</th></tr></thead><tbody>{(allTasksVisible ? summary.rows : summary.rows.slice(0, 3)).map(row => {
              return <tr key={row.id}><th scope="row"><span className="study-task-title"><span title={`${row.subject} · ${row.displayTitle||row.title}`}>{row.receiptTask?"通知回执 · ":<SubjectBadge subject={row.subject} />} {row.displayTitle||row.title}</span><button className="study-edit-task" aria-label={`修改${row.title}`} title="修改这项作业" onClick={() => setMemoEdit({ title: row.title, subject: row.subject })}><Pencil size={14} aria-hidden="true" /></button></span></th><td className={`hw-summary-${row.photo.tone}`} aria-label={row.photo.text}>
              {!(row.selfTask && !row.photoCount) && (<button className="study-status-detail" aria-haspopup="dialog" aria-label={`查看${row.title}的照片情况`} onClick={() => setRowStatusId(row.id)}><StatusIndicator kind={row.photo.text === "整理中" ? "pending" : row.photo.tone === "good" || row.photo.text === "已关联" ? "received" : row.photo.text === "对应待确认" ? "partial" : row.photo.text === "待匹配" ? "uncertain" : "missing"}>{row.photo.text}</StatusIndicator></button>)}
              {taskUploadButton(row)}</td><td className={`hw-summary-${row.activity.tone}`} aria-label={row.activity.text}><button className="study-status-detail" aria-haspopup="dialog" aria-label={`查看${row.title}的完成情况`} onClick={() => setRowStatusId(row.id)}><StatusIndicator kind={homeworkActivityKind(row.activity)}>{row.selfConfirmed ? <span className="task-manual-label">已完成（手动）</span> : row.activity.text}</StatusIndicator></button>{(row.recognition==="failed" || row.recognition==="organization_failed" || (!row.recognition && !row.selfTask && !row.receiptTask && !row.awaitingPhoto && row.activity.tone!=="good")) && !row.updating && <button type="button" className="text-button task-completion-resolve" aria-label={`处理${row.title}的完成状态`} onClick={()=>setRowStatusId(row.id)}>去处理 →</button>}{(row.selfTask || (row.receiptTask && isParent(viewer))) && !row.selfConfirmed && row.completionToken && <TaskCompleteButton row={row} date={date} disabled={row.receiptTask&&snapshot?.pending} saved={() => refresh()} /> }{snapshot?.completionFeedback?.[row.id]?.latest?.status === "pending" && <small className="hw-row-updating">正在复查反馈</small>}{row.updating&&!row.activity.busy&&<small className="hw-row-updating"><LoaderCircle size={13} className="spin" aria-hidden="true"/>新照片整理中</small>}</td></tr>;
            })}</tbody></table><div className="journal-list-footer">{summary.rows.length > 3 && <button className="text-button journal-expand-tasks" aria-expanded={allTasksVisible} onClick={() => setAllTasksVisible(value => !value)}>{allTasksVisible ? "收起作业" : `展开其余${summary.rows.length - 3}项作业`}</button>}<button className="hw-details-link" onClick={() => showDetails(true)}><FolderOpen size={16} aria-hidden="true" />查看详情</button></div></> : <>
              <p className="hw-summary-empty">{summary.empty}</p>
              {memoCheck?.conflict&&<>
                {!!memoCheck.total&&<p className="hw-summary-empty">已识别 {memoCheck.total} 项{memoCheck.removed?`，其中 ${memoCheck.removed} 项已移除，确认日期不会恢复这些作业。`:"，无需重新上传。"}</p>}
                <div className="journal-list-footer">
                  {canManage?<button className="button primary compact" type="button" disabled={confirmingDate} onClick={confirmMemoDate}>{confirmingDate?"正在确认…":date===shanghaiDay()?"按今天的日期使用":`按 ${date} 使用`}</button>:<span>请家长确认使用哪一天的备忘录。</span>}
                  <button className="hw-details-link" onClick={()=>showDetails(true)}>查看详情</button>
                </div>
              </>}
            </>}
          </section>}
          {!summary && <section className="hw-home-summary hw-empty-progress" aria-label="作业概况">
            <div className="hw-summary-heading">{progressTitle}<label className="hw-day-toggle"><input type="checkbox" aria-label="无作业日" checked={dayPlan.noHomework} disabled={!snapshot || dayPlanBusy} onChange={event => void saveDayPlan({ date, noHomework: event.target.checked })} /><span>无作业日</span>{dayPlanBusy && <LoaderCircle size={14} className="spin" aria-label="保存中" />}</label></div>
            <div className={`hw-empty-progress-body ${snapshot && dayPlan.noHomework ? "is-day-off" : ""}`} role="status">
              {!snapshot ? <LoaderCircle size={25} className="spin" aria-hidden="true" /> : dayPlan.noHomework ? <Sprout size={28} aria-hidden="true" /> : <Upload size={26} aria-hidden="true" />}
              <div><h3>{!snapshot ? "正在读取这一天的记录…" : dayPlan.noHomework ? "今天是无作业日" : "作业待上传"}</h3><p>{!snapshot ? "稍等一下，马上就好。" : dayPlan.noHomework ? "好好休息，也可以读一段喜欢的故事。" : "还没有收到这一天的资料，可以先拍备忘录，或直接交作业。"}</p>
              </div>
            </div>
          </section>}
          </>}
          {active && viewer && <ExamShelf key={viewer.id} resume={examReturn.current?.viewerId===viewer.id?examReturn.current:undefined} openStudy={place=>{showGrading(place.sprint==="practice"?"practice":"mistakes");examReturn.current={...place,viewerId:viewer.id};}} canManage={canManage}/>}
          <HomeStudyTools date={date} grading={snapshot?.grading} homeworkReward={vacation||dayPlan.noHomework ? undefined : snapshot?.homeworkReward} onNavigate={showGrading} />
          {!vacation&&<div className="hw-day-plan-line"><span>{snapshot && dayPlan.noHomework ? dayPlan.source === "date" ? "这一天设为无作业日" : "按每周安排休息" : ""}</span><button className="text-button" disabled={!snapshot || dayPlanBusy} onClick={() => { setDayPlanError(""); setDaySettingsOpen(true); }}><CalendarDays size={16} aria-hidden="true" />无作业日设置</button></div>}
          {dayPlanError && !daySettingsOpen && <p className="error-text" role="alert">{dayPlanError}</p>}
          {!!snapshot?.uploads.length && !(alreadyCovered&&snapshot?.grading?.enabled&&snapshot.grading.finished&&!snapshot.grading.pending&&!snapshot.grading.failed&&!homeStatus.help) && <div className={`hw-home-status ${homeStatus.help ? "hw-home-question" : ""}`} role="status">{homeStatus.help ? <button className="hw-status-question" aria-label="和小步说说" onClick={askAboutDay}><MessageCircle size={23} /><span>{homeStatus.text}<small>点这里，和小步说说</small></span></button> : <>{homeStatus.busy ? <LoaderCircle size={23} className="spin" /> : <Sparkles size={23} />}<p>{homeStatus.text}</p></>}</div>}
          {!vacation&&(!summary || !summary.rows.length) && <button className="hw-details-link" onClick={() => showDetails(true)}><FolderOpen size={18} />查看详情</button>}
          </div></div>
        </section> : <section className="hw-details-page" aria-label="作业详情">
          <div className="hw-details-heading"><button className="text-button hw-back" onClick={() => showDetails(false)}><BackLabel>{examReturn.current?.viewerId===viewer?.id&&examReturn.current?(examReturn.current.sprint?"返回期末冲刺":"返回试卷"):"返回首页"}</BackLabel></button>{dateControl}</div>
        <HomeworkNavigation tab={tab} grading={!!snapshot?.grading?.enabled} change={setTab} refresh={()=>void refresh()} />
        {(tab === "today" || tab === "archive") && snapshot && <div className={`hw-status ${snapshot.status === "failed" ? "hw-status-error" : ""}`} role="status">{snapshot.pending ? <LoaderCircle size={20} className="spin" /> : <Sparkles size={20} />}<div><strong>{labels[snapshot.status] || "正在整理"}</strong><p>{snapshot.note}</p>{snapshot.pending && snapshot.report && <p>下方暂时展示上一次结果，新资料整理完成后会自动更新。</p>}</div>{snapshot.status === "failed" && canManage && <button className="button primary compact" onClick={retryDay}>重新查缺</button>}</div>}
        {(tab === "today" || tab === "archive") && snapshot?.reviewPolicy && <section className="hw-review-policy"><details><summary>预习复习按学习痕迹检查</summary><p>{snapshot.reviewPolicy.description}</p></details>{canManage && <button className="button primary compact" onClick={retryDay}>重新整理</button>}{oldReviewTasks.length > 0 && !snapshot.pending && <p>部分预习、复习还是旧版结果，尚未按新规则判断。重新整理会由AI检查已上传照片，无需重新上传。</p>}</section>}
        {tab === "today" && <div className="hw-checklist-section"><section className="card hw-task-card"><div className="section-heading"><h2><ClipboardList size={21} /> 作业清单</h2>{tasks.length > 0 && <small className="hw-task-count">共 {tasks.length} 项作业</small>}<button className="text-button study-edit-list" onClick={() => setMemoEdit({})}><Pencil size={15} />修改清单</button></div>{!tasks.length ? <div className="hw-empty"><BookOpen size={38} /><h3>{report?.familyNotes.some(n=>n.removed&&n.current!==false)?"当天没有家庭作业":snapshot?.uploads.some((u) => u.kind === "memo") ? "正在等待清晰的作业清单" : "从一张备忘录开始"}</h3><p>{report?.familyNotes.some(n=>n.removed&&n.current!==false)?"可在修改清单中恢复已移除的条目，原始备忘录和照片保留。":<>不用手动填写科目或任务。<br />已经上传的作业会保留，备忘录识别后自动关联。</>}</p></div> : <div className="hw-tasks">{tasks.map((task) => {
          const status = taskListStatus(task, snapshot);
          return <button type="button" key={task.id} className="hw-task hw-record-row" aria-haspopup="dialog" onClick={()=>setRowStatusId(task.id)}>
            <span className="hw-record-main"><strong><SubjectBadge subject={task.subject} /> {task.inferredMeaning?.displayTitle || task.title}</strong></span>
            <StatusIndicator kind={status.kind} className="hw-task-status">{status.label}</StatusIndicator>
            <ChevronRight className="hw-record-arrow" size={15} aria-hidden="true"/>
          </button>;
        })}</div>}<button className="text-button hw-list-ask" onClick={() => window.dispatchEvent(new CustomEvent("xiaobu:ask-homework", { detail: { date } }))}>和小助手说说这些疑问</button></section></div>}
        {tab === "grading" && <GradingPanel date={date} canManage={canManage} focusFailures={focusGradingFailures} />}{tab === "mistakes" && <MistakeBook canManage={canManage} initialReview={examReturn.current?.viewerId===viewer?.id&&examReturn.current?.sprint==="review"} />}
        {tab === "practice" && <PracticeCenter active={active} openSource={canManage ? openSourceAssignment : undefined} />}{tab === "materials" && <CurriculumLibrary active={active} canManage={canManage} />}
        {(tab === "today" || tab === "archive") && <>
          <HomeworkUploadList key={JSON.stringify([tab,date,tab==="archive"?subject:""])} title={tab==="today" ? "已收到的资料" : "历史资料"}
            uploads={tab==="today" ? snapshot?.uploads || [] : filtered} filtered={tab==="archive" && subject!=="全部"}
            open={setDetailId} status={upload=><UploadStatusLabel status={upload.status}/>}>
            {tab==="archive" && <div className="hw-archive-filters"><label>日期<select aria-label="有记录的日期" value={date} onChange={event=>changeStudyDate(event.target.value)}>
              {Array.from(new Set([date,...(snapshot?.dates||[])])).map(day=><option key={day}>{day}</option>)}</select></label>
              <label>科目<select aria-label="资料科目" value={subject} onChange={event=>setSubject(event.target.value)}>{["全部","数学","英语","语文"].map(value=><option key={value}>{value}</option>)}</select></label>
            </div>}
          </HomeworkUploadList>
          {noteCount > 0 && <section className="card hw-family-notes">
            <button type="button" className="hw-record-row" aria-haspopup="dialog" onClick={()=>setNotesOpen(true)}><strong>{notesTitle} · {noteCount} 条</strong><ChevronRight size={15}/></button>
          </section>}
        </>}
        <div className="hw-storage"><ShieldCheck size={18} /><span>原件和整理结果保存在家庭服务器，通过家庭访问码保护。家长和孩子使用独立账号权限，旧家庭访问码只进入孩子学习空间。</span></div>
        </section>}
      </>}
      {error && <p className="form-error hw-error" role="alert">{error}</p>}
      {notice && <div className="hw-notice" role="status"><span>{notice}</span>{undoEdit && <button className="text-button" onClick={async () => { try { await homeworkPost(`/assistant-api/clarifications/${undoEdit}/undo`); setUndoEdit(null); setNotice("已撤销这次修改，小步会重新整理。"); window.dispatchEvent(new Event("xiaobu:homework-updated")); } catch (e) { setNotice(errorText(e)); } }}>撤销修改</button>}<button className="icon-button" onClick={() => setNotice("")} aria-label="关闭提示"><X size={17} /></button></div>}
      {(auth !== "ready" || detailsOpen) && <footer className="hw-footer"><span><Sprout size={17} /> 小步学习 · 陪伴每一次慢慢长大</span><div>{auth === "ready" && <button onClick={() => setLegacy(true)}>迁移本浏览器旧资料</button>}<button onClick={onDemo}>示例体验与旧记录</button></div></footer>}
    </main>
    {auth === "ready" && <PhotoInput picker={picker} accept={homeworkFormats} label="选择备忘录或作业照片"
      add={files=>setUpload({kind:pickedKind.current,files,target:pickedTarget.current})}/>}
    {upload && <HomeworkUpload target={upload.target} kind={upload.kind} initialFiles={upload.files} date={date} close={() => setUpload(null)} onSaved={async (u) => { setUpload(null); setDate(u.date); setNotice(""); await refresh(); }} />}
    {notesOpen && snapshot?.report && <Dialog title={notesTitle} listDetail close={()=>setNotesOpen(false)}>{!!snapshot?.report?.unclassified?.length && <section className="hw-unclassified"><h3>备忘录中尚未确定科目的条目</h3>{snapshot.report.unclassified.map((a, i) => <div key={i}><strong>{a.title}</strong><p>{a.requirement}</p></div>)}<p className="hw-secondary">原文已保留，下面这些作业的科目还没确定。可以直接告诉小助手这条是什么意思，或补拍更清晰的备忘录。</p></section>}{!!snapshot?.report?.uncertainties.length && <section className="hw-uncertainties"><h2>识别说明</h2><p>AI无法确定的地方会保留说明。</p><details><summary>查看 {snapshot.report.uncertainties.length} 条说明</summary><ul>{snapshot.report.uncertainties.map((u, i) => <li key={i}>{u}</li>)}</ul></details></section>}{!!snapshot?.report?.unassigned.length && <section className="hw-uncertainties"><h2>暂未对应到清单</h2><ul>{snapshot.report.unassigned.map((u, i) => <li key={i}>{u.reason}</li>)}</ul><p>这些原件仍在学习档案中。</p></section>}<FamilyNotes notes={snapshot.report.familyNotes || []}/></Dialog>}
    {detail && <UploadDetail backLabel={rowStatus ? "返回作业" : "返回列表"} canManage={canManage} upload={detail} close={() => setDetailId(null)} refresh={refresh} onDate={changeStudyDate} />}
    {memoEdit && auth === "ready" && <MemoEditor date={date} rows={summary?.rows} completed={refresh} canManage={canManage} scopeSaved={() => void refresh()} {...memoEdit} close={() => setMemoEdit(null)} saved={receipt => { setMemoEdit(null); setUndoEdit(receipt.id); setNotice(receipt.removed?"已从家庭作业移除，原始备忘录和照片保留。":"修改已保存，小步正在按新清单重新整理。"); void refresh(); }} />}
    {scopeEditing && canManage && <Dialog title="原作业归属" close={() => setScopeEditing(null)}>
      <p>{scopeEditing.date} · {scopeEditing.title}</p>
      <HomeworkScopeForm key={scopeEditing.id} source={scopeEditing} saved={() => { setScopeEditing(current => current?.id === scopeEditing.id ? null : current); void refresh(); }} />
    </Dialog>}
    {rowStatus && snapshot && auth === "ready" && <Dialog title="这项作业的情况" listDetail={detailsOpen} close={() => setRowStatusId(null)}><HomeworkTaskStatus openFailedPages={() => { setRowStatusId(null); showGrading("grading", true); }} key={rowStatus.id} canManage={isParent(viewer)} snapshot={snapshot} row={rowStatus} onRecheck={async()=>{if(rowStatus.receiptTask||rowStatus.correctionOnly&&rowStatus.completionOutdated){const token=snapshot.completionFeedback?.[rowStatus.id]?.token;if(!token)throw new Error("作业已更新，请重新打开后核对。");await homeworkPost("/completion-recheck",{date:snapshot.date,taskId:rowStatus.id,token});await refresh();return;}await retryDay();}} onEdit={()=>{setRowStatusId(null);setMemoEdit({title:rowStatus.title,subject:rowStatus.subject});}} onUpload={uploadTarget(rowStatus) && !rowStatus.memoEdited ? () => {
      const target = uploadTarget(rowStatus);
      if (!target) return;
      setRowStatusId(null);
      setUpload({ kind: "homework", files: [], target });
    } : undefined} saved={() => refresh()} allUploads={() => { setRowStatusId(null); setSubject("全部"); setTab("archive"); showDetails(true); }} />
      {!!linkedUploads?.length && <details className="hw-date-edit"><summary>查看关联原件 · {linkedUploads.length} 份</summary>
        {linkedUploads.map(upload=><button className="text-button" key={upload.id} onClick={()=>setDetailId(upload.id)}>{upload.kind==="memo" ? "备忘录依据" : upload.files.map(file=>file.name).join("、") || "作业原件"}</button>)}
      </details>}
      {snapshot.taskScopeSources?.[rowStatus.id] && <details className="hw-date-edit"><summary>作业归属 · {scopeLabels[snapshot.taskScopeSources[rowStatus.id].scope]}</summary>
        {canManage ? <HomeworkScopeForm source={snapshot.taskScopeSources[rowStatus.id]} saved={()=>void refresh()}/> : <p>{rowStatus.title}</p>}
      </details>}
      <div className="study-status-actions">
      <button className="button secondary" onClick={() => { setMemoEdit({ title: rowStatus.title, subject: rowStatus.subject }); setRowStatusId(null); }}><Pencil size={17} />识别有误，修改这项</button><button className="text-button" onClick={() => { const task = snapshot.report?.tasks.find(t => t.id === rowStatus.id); const question = rowStatus.selfTask ? `关于“${rowStatus.title}”：这项通常非书面，当前${rowStatus.activity.text}。请结合已有要求解释怎么做，不要让我上传照片来证明完成。${rowStatus.activity.tone==="good"?"已计入进度，不用再次确认。":"做好后可在清单点“我完成了”。"}` : `关于“${rowStatus.title}”：照片显示${rowStatus.photo.text}，完成情况显示${rowStatus.activity.text}。${task?.missing.length ? `系统记录的疑点：${task.missing.join("；")}。` : ""}请结合这项已上传照片和已有记录，解释具体原因；不要笼统让我补齐，也不要增加原作业没有的要求。`; setRowStatusId(null); window.dispatchEvent(new CustomEvent("xiaobu:ask-homework", { detail: { date, question } })); }}>问问小步</button></div></Dialog>}
    {legacy && <LegacyMigration close={() => setLegacy(false)} refresh={refresh} />}
  </StudyShell>;
}

function validateFiles(files: File[]) {
  if (files.length > 20 || files.some((f) => !f.size || f.size > 20 * 1024 * 1024) || files.reduce((size, f) => size + f.size, 0) > 50 * 1024 * 1024) return "每批最多20个文件，单个20MB，合计50MB。";
  if (files.some((f) => !/\.(jpe?g|png|webp|heic|heif|pdf)$/i.test(f.name) && !/^image\/(jpeg|png|webp|heic|heif)$|^application\/pdf$/.test(f.type))) return "请选择照片或PDF扫描件。";
  return "";
}
function HomeworkUpload({ kind, date, initialFiles, close, onSaved, target }: { target?: UploadTarget; kind: "memo" | "homework"; date: string; initialFiles: File[]; close: () => void; onSaved: (u: UploadView) => Promise<void> }) {
  const [files, setFiles] = useState<File[]>(() => validateFiles(initialFiles) ? [] : initialFiles);
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState(""), [error, setError] = useState(() => validateFiles(initialFiles));
  const [scope, setScope] = useState<HomeworkScope | "">(target?.scopeSource?.scope === "extracurricular" ? "extracurricular" : "curricular");
  const inherited = target?.scopeSource?.confirmed ? target.scopeSource.scope : null;
  const add = (incoming: File[]) => { const next = [...files, ...incoming], problem = validateFiles(next); if (problem) { setError(problem); return; } setFiles(next); setError(""); };
  return <Dialog title={kind === "memo" ? "上传备忘录" : "交作业"} close={() => { if (!busy) close(); }}><form className="hw-upload-form hw-simple-upload" onSubmit={async (e) => { e.preventDefault(); if (!files.length) { setError("先选择照片或扫描件。"); return; } setBusy(true); setError(""); try { const result = await uploadHomework(date, kind, files, setProgress, target?.taskId, kind === "homework" && !inherited ? scope || undefined : undefined); await onSaved(result); } catch (e) { setError(errorText(e)); } finally { setBusy(false); } }}>
    <p className="hw-upload-summary">{date.replaceAll("-", "/")} · {kind === "memo" ? "备忘录" : "作业"} · 已选 {files.length} 份</p>
    {target && <p className="hw-upload-target"><ClipboardList size={18} aria-hidden="true" /><span>交到：<SubjectBadge subject={target.subject} /> {target.title}</span></p>}
    {target && <p className="hw-secondary">{taskSubmission(target) === "receipt" ? "拍摄已签字的通知回执即可，也可由家长手动完成。" : taskSubmission(target) === "self" ? "照片可选，做完后也可以直接确认完成。" : "漏拍时只需补上缺的页，小步会和这项作业已有的照片一起检查。"}</p>}
    {kind === "homework" ? inherited ? <p className="hw-secondary">作业归属 · {scopeLabels[inherited]}</p> :
      <><HomeworkScopeSelect value={scope} change={setScope} disabled={busy} />
      {!target && <p className="hw-secondary">同一批请选择相同归属。课内和课外可以分两次交。</p>}</>
      : <p className="hw-secondary">备忘录按每项作业记录归属，普通作业默认课内。</p>}
    <div className="hw-chosen-files">{files.map((f, i) => <div key={i}><span>{f.name}<small>{(f.size / 1024 / 1024).toFixed(1)} MB</small></span><button type="button" className="icon-button" aria-label={`移除${f.name}`} disabled={busy} onClick={() => setFiles(files.filter((_, n) => n !== i))}><X size={18} /></button></div>)}</div>
    <PhotoActions homework count={files.length} disabled={busy} add={add}/>
    {error && <p className="form-error" role="alert">{error}</p>}{busy && <p className="assistant-progress" role="status"><LoaderCircle className="spin" size={18} />{progress}</p>}
    <div className="dialog-footer"><button type="button" className="button secondary" disabled={busy} onClick={close}>取消</button><button className="button primary" disabled={busy || !files.length || kind === "homework" && !scope}>{busy ? <LoaderCircle size={18} className="spin" /> : <Upload size={18} />}{busy ? "正在上传…" : "确认上传"}</button></div>
    <details className="hw-upload-help"><summary>上传说明</summary><p>{target ? "这批照片会用于所选作业，小步会检查内容，传错时会提示。" : "各科作业可以一起传，小步会自动分科整理。"}支持照片、HEIC和PDF，每批最多20份、合计50MB，单份20MB；PDF每份最多20页，一批最多40页。</p>{kind === "memo" && <p>备忘录请拍完整。补传新备忘录会更新当天清单，旧原件仍保留。</p>}<p>原件保存在家庭服务器。AI整理时会将页面发送给已配置的模型服务，后台会继续处理。</p></details>
  </form></Dialog>;
}

function UploadDetail({ upload, close, refresh, onDate, canManage, backLabel }: { backLabel:string; canManage: boolean; upload: UploadView; close: () => void; refresh: () => Promise<void>; onDate: (d: string) => void }) {
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [date, setDate] = useState(upload.date);
  const act = async (path: string, value = {}) => { setBusy(true); setError(""); try { await homeworkPost(path, value); await refresh(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); } };
  return <Dialog listDetail backLabel={backLabel} title={upload.kind === "memo" ? "作业备忘录" : "作业照片／扫描件"} close={close}><div className="hw-detail-meta"><span>{upload.date}</span><UploadStatusLabel status={upload.status} /><span><SubjectBadges subjects={upload.subjects} /></span></div>{upload.target && <p className="hw-upload-target"><ClipboardList size={18} aria-hidden="true" /><span>上传到：<SubjectBadge subject={upload.target.subject} /> {upload.target.title}</span></p>}{upload.scopeSource && <details className="hw-date-edit">
      <summary>作业归属 · {scopeLabels[upload.scopeSource.scope]}</summary>
      {canManage && <HomeworkScopeForm key={upload.scopeSource.id} source={upload.scopeSource} saved={() => void refresh()} />}
    </details>}<p>{upload.note || "上传尚未完成，请重新选择同一批文件上传以继续。"}</p>{!!upload.issues?.filter((i) => !i.pageId).length && <details className="hw-page-issues"><summary>备忘录识别说明</summary><ul>{upload.issues.filter((i) => !i.pageId).map((i, n) => <li key={n}>{i.message}</li>)}</ul></details>}{upload.aiMs > 0 && <p className="hw-secondary">最近识别累计用时 {Math.max(1, Math.round(upload.aiMs / 1000))} 秒（不含排队和当天合并查缺）</p>}{upload.status === "failed" && <button className="button primary" disabled={busy} onClick={() => act(`/uploads/${upload.id}/retry`)}>重试这份资料</button>}{canManage && <details className="hw-date-edit"><summary>调整这份资料的作业日期</summary><p>整理结束后可以调整。清单和关联会重新计算，原件保留。</p><input type="date" aria-label="调整作业日期" value={date} onChange={(e) => setDate(e.target.value)} /><button className="button primary compact" disabled={busy || !date || date === upload.date} onClick={async () => { setBusy(true); try { await homeworkPost(`/uploads/${upload.id}/date`, { date }); onDate(date); } catch (e) { setError(errorText(e)); } finally { setBusy(false); } }}>保存日期</button></details>}{error && <p className="form-error" role="alert">{error}</p>}{upload.files.map((file) => <section className="hw-original" key={file.id}><div><strong>{file.name}</strong>{file.stored && !file.partial && <a className="text-button" href={`/assistant-api/learning/files/${file.id}`}><Download size={16} /> 下载原件</a>}</div>{file.pages.map((p) => <figure key={p.id}><PhotoPreviewButton className="photo-preview-thumbnail" src={pagePhotoUrl(p.id, "full")} label={`查看第${p.number}页高清图片`} alt={`${file.name} 第${p.number}页`}><HomeworkPhoto pageId={p.id} alt={`${file.name} 第${p.number}页`} /></PhotoPreviewButton><figcaption>原件第 {p.number} 页<a className="text-button" href={pagePhotoUrl(p.id,"screen",true)}><Download size={15} aria-hidden="true" />下载图片</a>{upload.kind === "homework" && <HomeworkPageRemove pageId={p.id} date={upload.date} label={`${file.name}第${p.number}页`} saved={refresh}/>}</figcaption>{!!upload.issues?.some((i) => i.pageId === p.id) && <details className="hw-page-issues"><summary>这一页的识别说明</summary><ul>{upload.issues.filter((i) => i.pageId === p.id).map((i, n) => <li key={n}>{i.message}</li>)}</ul></details>}</figure>)}{!file.pages.length && <p className="hw-secondary">{file.stored ? "原件已保存，预览将在页面转换完成后显示。" : "这个文件尚未上传成功。"}</p>}</section>)}</Dialog>;
}

function LegacyMigration({ close, refresh }: { close: () => void; refresh: () => Promise<void> }) {
  const [materials, setMaterials] = useState<Material[]>([]), [error, setError] = useState(""), [progress, setProgress] = useState(""), [busy, setBusy] = useState(false), [done, setDone] = useState<string[]>([]);
  useEffect(() => { new BrowserDemoGateway().load().then((s) => setMaterials(s.materials.filter((m) => !m.sample))).catch((e) => setError(errorText(e))); }, []);
  return <Dialog title="迁移本浏览器的旧资料" close={() => { if (!busy) close(); }}><p>旧文件仍然保留在此浏览器。选择一份上传至服务器后，才会进行真实AI整理；不会删除本地原件。</p><p className="hw-secondary">这里只能读取同一浏览器、同一访问地址下的旧记录。HTTP地址保存的文件，请先从原地址下载，再到HTTPS地址上传。</p>{!materials.length && <p>此地址的浏览器里没有找到待迁移的原件。</p>}{materials.map((m) => <div className="hw-migration-row" key={m.id}><span>{m.name}<small>{m.filenames.length} 个文件 · {m.date}</small></span><button className="button primary compact" disabled={busy || done.includes(m.id)} onClick={async () => { setBusy(true); setError(""); try { const gateway = new BrowserDemoGateway(); const files = []; for (let i = 0; i < m.fileIds.length; i++) { const blob = await gateway.readFile(m.fileIds[i]); if (!blob) throw new Error("部分旧文件已无法读取，本地记录已保留。"); files.push(new File([blob], m.filenames[i], { type: blob.type })); } await uploadHomework(m.date, m.kind === "备忘录" ? "memo" : "homework", files, setProgress); setDone((d) => [...d, m.id]); setProgress("已保存到服务器，等待AI整理。"); await refresh(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); } }}>{done.includes(m.id) ? "已迁移" : "上传到服务器"}</button></div>)}{progress && <p role="status">{progress}</p>}{error && <p className="form-error" role="alert">{error}</p>}</Dialog>;
}
