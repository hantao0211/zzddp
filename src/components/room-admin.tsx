"use client";
import { SubjectBadge, SubjectBadges } from "@/components/subject-badge";
import { useEffect, useRef, useState } from "react";
import { Copy, Eye, KeyRound, Plus, Printer, RefreshCw, Link2, Pencil, Ban, RotateCcw } from "lucide-react";
import type { RoomAdmin } from "@/domain/practice-room";
import { sheetCode } from "@/domain/practice-room";
import { accountRequest } from "./account-login";
import css from "./room.module.css";

type Grant=RoomAdmin["rooms"][number];
const endpoint="learning/room/manage";
const link=(r:Grant)=>location.origin+"/practice-room/#"+r.id+"."+r.invite;
async function copyQuickLink(room:Grant){
  const text=accountRequest("learning/room/quick-link",{id:room.id}).then(({proof})=>{
    if(typeof proof!=="string"||!/^[a-f0-9]{64}$/.test(proof))throw Error("未生成免输链接，请重试。");
    return link(room)+"."+proof;
  });
  // Safari requires clipboard.write to start during the click, before the HTTP response.
  try{
    if(typeof ClipboardItem!=="undefined"&&navigator.clipboard?.write){
      const blob=text.then(value=>new Blob([value],{type:"text/plain"}));
      void blob.catch(()=>{});
      await navigator.clipboard.write([new ClipboardItem({"text/plain":blob})]);
    }else await navigator.clipboard.writeText(await text);
    return "免输链接已复制，拿到链接即可进入。请只发给老师。";
  }catch{
    window.prompt("请手动复制免输链接，只发给老师",await text);
    return "拿到免输链接即可进入。请只发给老师。";
  }
}
function Fields({room,today}:{room?:Grant;today:string}){
  const end=new Date(Date.parse(today)+29*86400000).toISOString().slice(0,10);
  const used=room?room.total-room.available:0;
  return <>
    <div className={css.fields}>
      <label>授权名称<input name="name" defaultValue={room?.name} placeholder="例如 晚托班" required maxLength={40}/></label>
      <label>最大出题份数<input name="total" type="number" defaultValue={room?.total??10} min={room?used:1} max={Math.max(500,room?.total??0)} required/>
        {room&&<small>已出 {used-room.reserved} 份，出题中 {room.reserved} 份，至少设为 {used} 份。</small>}</label>
      <label>生效日期<input name="starts" type="date" defaultValue={room?.starts??today} required/></label>
      <label>截止日期（含当天）<input name="ends" type="date" min={today} defaultValue={room?.ends??end} required/></label>
      {!room&&<label>6 位数字密码（留空随机生成）<input name="password" type="password" autoComplete="new-password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6}/></label>}
    </div>
    <div className={css.actions}>{["语文","数学","英语"].map(s=><label key={s}><input type="checkbox" name="subjects" value={s} defaultChecked={!room||room.subjects.some(x=>x===s)}/>{s}</label>)}</div>
    <div className={css.actions}>
      <label><input type="checkbox" name="answers" defaultChecked={room?.answers??true}/>允许查看参考答案</label>
      <label><input type="checkbox" name="upload" defaultChecked={room?.upload??true}/>允许上传答卷和查看本托班提交的原卷批改</label>
    </div>
  </>;
}
type PasswordPanel={id:string;request?:string;password?:string};
function RoomPasswordDialog({room,panel,busy,error,close,reset}:{
  room:Grant;panel:PasswordPanel;busy:boolean;error:string;close:()=>void;reset:(password:string)=>void;
}){
  const ref=useRef<HTMLDialogElement>(null);
  const [copied,setCopied]=useState("");
  useEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  async function copy(value:string,label:string){
    try{await navigator.clipboard.writeText(value);setCopied(label+"已复制");}
    catch{window.prompt("请手动复制"+label,value);}
  }
  return <dialog ref={ref} className={css.passwordDialog} aria-labelledby="room-password-title"
    onCancel={e=>{e.preventDefault();if(!busy)close();}}>
    <h3 id="room-password-title">{room.name} · {panel.password?"托班密码":"重置托班密码"}</h3>
    {panel.password?<div className={css.passwordBody}>
      <strong className={css.pin}>{panel.password}</strong>
      <p>免输链接只发给老师，打开后无需输入密码。密码可随时在授权卡片上查看。</p>
      <div className={css.passwordActions}>
        <button className="button primary" onClick={()=>void copy(panel.password!,"密码")}><Copy size={16}/>复制密码</button>
        <button className="button secondary" onClick={()=>void copyQuickLink(room).then(setCopied).catch(e=>setCopied(e.message))}>复制免输链接</button>
      </div>
      {copied&&<strong role="status">{copied}</strong>}
      <button className="text-button" onClick={close}>收起密码</button>
    </div>:<form className={css.passwordBody} onSubmit={e=>{
      e.preventDefault();reset(String(new FormData(e.currentTarget).get("password")??""));
    }}>
      <p>旧密码和免输链接立即失效，老师需重新登录。普通链接和剩余额度不变。</p>
      <label>新密码（6 位数字）<input name="password" autoComplete="new-password" placeholder="留空自动生成" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6}/></label>
      {error&&<p role="alert">{error}</p>}
      <div className={css.passwordActions}>
        <button type="button" className="button secondary" disabled={busy} onClick={close}>取消</button>
        <button className="button primary" disabled={busy}>确认重置</button>
      </div>
    </form>}
  </dialog>;
}
export function RoomAdminPanel({pending}:{pending?:string}){
  const [data,setData]=useState<RoomAdmin>(),[busy,setBusy]=useState(false),[msg,setMsg]=useState("");
  const [secret,setSecret]=useState<PasswordPanel>();
  const [editing,setEditing]=useState<string>();
  const reads=useRef(0);
  const editForm=useRef<HTMLFormElement>(null);
  function editDates(id:string){
    setEditing(id);
    requestAnimationFrame(()=>{
      const end=editForm.current?.querySelector<HTMLInputElement>('input[name="ends"]');
      end?.focus({preventScroll:true});
      end?.scrollIntoView({block:"center"});
    });
  }
  async function load(){
    const n=++reads.current;
    const r=await accountRequest(endpoint,undefined,"GET");
    if(n===reads.current)setData(r.data);
  }
  useEffect(()=>{void load().catch(e=>setMsg(e.message));return ()=>{reads.current++;};},[pending]);
  useEffect(()=>{
    if(!secret?.password)return;
    const hide=()=>setSecret(undefined);
    const timer=setTimeout(hide,120000);
    window.addEventListener("pagehide",hide);
    return ()=>{clearTimeout(timer);window.removeEventListener("pagehide",hide);};
  },[secret]);
  async function save(value:Record<string,unknown>){
    if(busy)return;
    setBusy(true);setMsg("");
    try{
      const r=await accountRequest(endpoint,value);
      reads.current++;setData(r.data);
      if(value.action!=="reveal"){setEditing(undefined);window.dispatchEvent(new Event("xiaobu:room-changed"));}
      if(r.change.password)setSecret(r.change);
      else {setSecret(undefined);setMsg("已保存。");}
    }catch(e){setMsg((e as Error).message);}finally{setBusy(false);}
  }
  const selected=data?.rooms.find(r=>r.id===secret?.id);
  async function copy(text:string){
    try{await navigator.clipboard.writeText(text);setMsg("已复制普通链接，需要另发 6 位托班密码。");}
    catch{window.prompt("长按复制后发给老师",text);}
  }
  function editor(room?:Grant){
    if(!data)return null;
    return <form ref={editForm} className={css.block} onSubmit={e=>{
      e.preventDefault();const f=new FormData(e.currentTarget);
      if(!f.getAll("subjects").length){setMsg("请至少选一科。");return;}
      void save({name:f.get("name"),starts:f.get("starts"),ends:f.get("ends"),subjects:f.getAll("subjects"),
        answers:f.has("answers"),upload:f.has("upload"),...(room?{action:"edit",id:room.id}:
        {action:"create",password:f.get("password")||undefined}),total:Number(f.get("total")),
        ...(room?{previousTotal:room.total}:{})});
    }}>
      <Fields room={room} today={data.today}/>
      <div className={css.actions}><button className="button primary" disabled={busy}>{room?"保存授权":"生成链接和密码"}</button>
        <button type="button" className="button secondary" onClick={()=>setEditing(undefined)}>取消</button></div>
    </form>;
  }
  function add(r:Grant,request?:string){
    return <form className={css.actions} onSubmit={e=>{
      e.preventDefault();void save({action:"add",id:r.id,amount:Number(new FormData(e.currentTarget).get("amount")),request,nonce:crypto.randomUUID()});
    }}><label>追加份数<input style={{width:"6em"}} type="number" name="amount" min={1} max={500} required defaultValue={5}/></label>
      <button className="button primary" disabled={busy}>{request?"批准追加":"追加额度"}</button></form>;
  }
  const reset=(r:Grant,request?:string)=>{
    setMsg("");setSecret({id:r.id,request});
  };
  return <section className={css.wrap}>
    <div className={css.line}><h2><Printer size={21}/> 托班小练习</h2><button className="button secondary" disabled={busy} onClick={()=>void load().catch(e=>setMsg(e.message))}><RefreshCw size={16}/>刷新申请</button></div>
    <p>免输链接只发给老师，拿到链接即可进入。老师只能看到本授权生成或你主动分享的题单。</p>
    {msg&&<p role="status" className={css.notice}>{msg}</p>}
    {secret&&selected&&<RoomPasswordDialog room={selected} panel={secret} busy={busy} error={msg}
      close={()=>{setSecret(undefined);setMsg("");}}
      reset={password=>void save({action:"reset",id:selected.id,request:secret.request,password:password||undefined})}/>}
    {data?.requests.map(q=>{
      const r=data.rooms.find(x=>x.id===q.room)!;
      return <div className={css.notice} key={q.id} tabIndex={-1} data-parent-request={q.kind}><strong>{r.name} · {q.kind==="quota"?"申请追加出题额度":"申请授权密码"}</strong>
        {q.kind==="quota"?add(r,q.id):<button className="button primary" disabled={busy} onClick={()=>reset(r,q.id)}>重置并显示新密码</button>}
        <button className="button secondary" disabled={busy} onClick={()=>void save({action:"deny",id:r.id,request:q.id})}>拒绝申请</button></div>;
    })}
    {data&&<button className="button primary" disabled={busy} onClick={()=>setEditing("new")}><Plus size={17}/>新增授权</button>}
    {editing==="new"&&editor()}
    {data?.rooms.map(r=><article className={css.block+" "+css.grant} key={r.id}>
      <div className={css.line}><h3>{r.name}</h3><strong>{r.revoked?"已撤销":r.ends<data.today?"已到期":r.starts>data.today?"未生效":"剩余 "+r.available+" / "+r.total+" 份"}</strong></div>
      <p className={css.validity}><span>{r.starts} 至 {r.ends}</span>
        {!r.revoked&&<button type="button" disabled={busy} onClick={()=>editDates(r.id)}><Pencil size={14}/>修改有效期</button>}
        <span><SubjectBadges subjects={r.subjects} /></span> {r.reserved>0&&" · 出题中 "+r.reserved+" 份"}</p>
      {!r.revoked&&<>
        <div className={css.passwordRow}>
          <strong><KeyRound size={17}/> 托班密码</strong>
          <div className={css.passwordTools}>
            {r.canRevealPassword&&<button className="button secondary" disabled={busy} onClick={()=>void save({action:"reveal",id:r.id})}><Eye size={16}/>查看密码</button>}
            <button className="button secondary" disabled={busy} onClick={()=>reset(r)}><RotateCcw size={16}/>重置密码</button>
          </div>
          {!r.canRevealPassword&&<p>旧密码无法回看。可直接复制免输链接，或重置一次后随时查看密码。</p>}
        </div>
        <div className={css.grantActions}>
          {r.ends>=data.today&&<button className="button primary" disabled={busy} onClick={()=>void copyQuickLink(r).then(setMsg).catch(e=>setMsg(e.message))}><Copy size={15}/>复制免输链接</button>}
          <button className="button secondary" onClick={()=>void copy(link(r))}><Link2 size={16}/>复制普通链接</button>
          <button className="button secondary" onClick={()=>setEditing(r.id)}><Pencil size={16}/>修改授权</button>
          <button className="button secondary" disabled={busy} onClick={()=>{if(confirm("立即停用此链接和密码？已生成的题单会保留在家里。"))void save({action:"revoke",id:r.id});}}><Ban size={16}/>撤销授权</button>
        </div>
        {editing===r.id&&editor(r)}
        {!r.pending&&<details><summary>追加出题额度</summary>{add(r)}</details>}
        <details><summary>分享家里已有的题单 · 不扣额度</summary>
          {data.family.filter(s=>r.subjects.includes(s.subject)&&(s.state!=="expired"||r.sheets.some(x=>x.id===s.id))).map(s=><label className={css.line} key={s.id}>
            <input type="checkbox" disabled={busy} checked={r.sheets.some(x=>x.id===s.id)} onChange={e=>void save({action:"share",id:r.id,task:s.id,enabled:e.target.checked})}/>
            <SubjectBadge subject={s.subject} /> {s.date} · {sheetCode(s.id)}　{s.title}{s.state==="expired"&&" · 已过期"}</label>)}
          {!data.family.some(s=>r.subjects.includes(s.subject)&&(s.state!=="expired"||r.sheets.some(x=>x.id===s.id)))&&<p>暂时没有可分享的题单。</p>}
        </details>
      </>}
      <details><summary>题单记录 · {r.sheets.length} 份</summary>{r.sheets.map(s=><p key={s.id}><SubjectBadge subject={s.subject} /> {s.date} · {sheetCode(s.id)} · {s.state==="expired"?"已过期":s.shared?"家庭分享":s.state==="failed"?"生成失败，未扣额度":s.title||"生成中"}</p>)}</details>
    </article>)}
  </section>;
}
