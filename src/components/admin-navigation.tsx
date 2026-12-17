"use client";
import { useEffect, useState, useMemo } from "react";
import { OverflowChoices } from "./overflow-choices";
import {RequestLinks,requestedCategory,requestTab,revealRequest} from "./parent-requests";
import type {ParentRequests} from "@/domain/parent-requests";
import { ArrowLeftRight, RefreshCw, type LucideIcon } from "lucide-react";

const sectionTones:Record<string,string>={
  records:"status-done", memories:"status-in-progress", accounts:"status-wrong",
  settings:"status-uncertain", room:"status-feedback", password:"status-missing",
  rules:"status-done", reading:"status-pending", activities:"status-in-progress", profile:"status-wrong",
  wishes:"status-uncertain", shop:"status-feedback"
};

export type AdminSection = { id: string; label: string; icon: LucideIcon };

export function useAdminSection(viewerId: string | undefined, mode: string, sections: AdminSection[]) {
  const [selection, setSelection] = useState({ key: "", id: "" });
  const key = viewerId ? `xiaobu:admin-section:${viewerId}:${mode}` : "";
  useEffect(() => {
    if (!key) return;
    const request=requestedCategory(mode==="rewards");
    if(request){
      setSelection({key,id:requestTab(request)});
      const frame=requestAnimationFrame(()=>window.history.replaceState(window.history.state,"",location.pathname+location.search));
      const stop=revealRequest(request);
      return ()=>{cancelAnimationFrame(frame);stop?.();};
    }
    try { setSelection({ key, id: (mode==="settings" && new URLSearchParams(location.search).get("memory") ? "memories" : sessionStorage.getItem(key)) || "" }); } catch { /* Session storage is optional. */ }
  }, [key,mode]);
  const current = sections.find(item => selection.key === key && item.id === selection.id)?.id || sections[0].id;
  return [current, (id: string) => {
    setSelection({ key, id });
    try { if (key) sessionStorage.setItem(key, id); } catch { /* Keep the selection in memory. */ }
  }] as const;
}

export function AdminIdentity({name, role, logout, home = "/"}: {name?: string; role?: string; logout: () => Promise<void>; home?: string}) {
  return <header>
    <div className="admin-identity"><a href={home} className="admin-brand">小步学习</a>{role && <small>{name} · {role}</small>}</div>
    <div className="admin-session"><a href={home} aria-label="打开学习空间">学习空间</a>{role && <button onClick={() => void logout()} aria-label="退出账号">退出</button>}</div>
  </header>;
}

export function AdminNavigation({rewards = false, counts, sections, current, select, busy, refresh}: {
  rewards?: boolean; counts:ParentRequests; sections: AdminSection[]; current: string; select: (id: string) => void; busy: boolean; refresh: () => void;
}) {
  const order = useMemo(()=>sections.map(section=>section.id),[sections]);
  const section = (id:string)=>sections.find(item=>item.id===id)!;
  const title = rewards ? "阅读与奖励" : "家长管理";
  const destination = rewards ? "家长设置" : "阅读与奖励";
  return <>
    <div className="admin-heading"><h1>{title}</h1><div className="admin-heading-actions">
      <a className="button primary plum-action admin-mode-switch" href={rewards ? "/admin/" : "/reading/?view=manage"} aria-label={`切换至${destination}`}>
        <ArrowLeftRight aria-hidden="true"/>
        <span className="admin-switch-label"><span>切换至</span><strong>{destination}</strong></span>
      </a>
    </div></div>
    <RequestLinks counts={counts} rewards={rewards} select={select}/>
    <nav className="homework-navigation admin-sections" aria-label={title + "导航"}>
      <OverflowChoices order={order} value={current} onChange={select}
        name={title+"栏目"} moreName={"更多"+title+"栏目"}
        tone={id=>sectionTones[id]} label={id=>section(id).label}
        contents={id=>{
          const {icon:Icon,label}=section(id);
          return <span className="grade-filter-pill"><Icon size={15} aria-hidden="true"/>{label}</span>;
        }}/>
      <button type="button" className="homework-nav-refresh" disabled={busy}
        aria-label={"刷新"+title} title="刷新" onClick={refresh}><RefreshCw size={17} aria-hidden="true"/></button>
    </nav>
  </>;
}
