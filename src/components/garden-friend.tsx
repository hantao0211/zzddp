"use client";

import { ImagePlus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { GardenSeason } from "@/domain/garden-season";
import { TripDialog } from "./trip-dialog";
import css from "./seasonal-garden.module.css";

const seasons = {
  spring: ["春天", "朱迪"], summer: ["夏天", "维尼"],
  autumn: ["秋天", "奇奇和蒂蒂"], winter: ["冬天", "雪乖乖"],
};

// Only a small, locally re-encoded image is retained. Never use a saved URL as an image source.
async function localPicture(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const ratio = Math.min(1, 480 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/webp", 0.9);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function GardenFriend({ season, viewerKey }: { season: GardenSeason; viewerKey: string }) {
  const key = "xiaobu:journal-decoration:" + viewerKey + ":friend:" + season;
  // JournalGarden remounts this client-only button for each viewer and season.
  // Resolve the saved artwork before the first <img> can request the default.
  const [choice, setChoice] = useState(() => {
    try {
      const value = localStorage.getItem(key);
      if (value === "cookie" || (value && /^data:image\/(webp|png);base64,/.test(value))) return value;
    } catch { /* Local storage is optional. */ }
    return "";
  });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const [time, name] = seasons[season];
  const cookie = season === "winter" ? "snowcookie" : "cookie";
  const art = !choice ? season : choice === "cookie" ? cookie : "custom";
  const src = art === "custom" ? choice : "/garden/" + art + ".webp";

  useEffect(() => () => { request.current++; }, []);

  function close() {
    request.current++;
    setBusy(false);
    setError("");
    setOpen(false);
  }
  function choose(value: string) {
    setChoice(value);
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
      close();
    } catch {
      setBusy(false);
      setError("已更换，但浏览器无法保存，刷新后会恢复原来的选择。");
    }
  }
  async function pick(file: File) {
    const id = ++request.current;
    setBusy(true);
    setError("");
    try {
      const data = await localPicture(file);
      if (id === request.current) choose(data);
    } catch {
      if (id !== request.current) return;
      setBusy(false);
      setError("这张图片无法打开，请换一张 JPG、PNG 或 WebP 图片。");
    }
  }
  const label = "更换" + time + "的伙伴";
  return <>
    <button type="button" className={css.friend} data-art={art} aria-label={label}
      title={label} aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <img src={src} alt={art === "custom" ? "自选图片" : choice ? "饼饼" : name} />
    </button>
    {open && <TripDialog label={label} close={close}>
      <div className={css.chooser}>
        <header><h2>{time}的伙伴</h2><button type="button" aria-label="关闭" onClick={close}><X size={20}/></button></header>
        <div role="group" aria-label="选择伙伴">
          <button type="button" disabled={busy} aria-pressed={!choice} onClick={() => choose("")}>
            <img alt="" src={"/garden/" + season + ".webp"}/>{name}
          </button>
          <button type="button" disabled={busy} aria-pressed={choice === "cookie"} onClick={() => choose("cookie")}>
            <img alt="" src={"/garden/" + cookie + ".webp"}/>饼饼
          </button>
          <button type="button" disabled={busy} aria-pressed={art === "custom"} onClick={() => input.current?.click()}>
            {art === "custom" ? <img alt="" src={src}/> : <ImagePlus size={30}/>}
            {busy ? "处理中…" : "自选图片"}
          </button>
        </div>
        <input hidden type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif" ref={input}
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void pick(file);
          }}/>
        <p>只更换{time}的伙伴。自选图片仅保存在此浏览器，更换伙伴后会移除。</p>
        {error && <p role="alert">{error}</p>}
      </div>
    </TripDialog>}
  </>;
}
