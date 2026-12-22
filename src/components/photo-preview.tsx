"use client";
import { previewSources, studyPreviewUrl } from "@/services/photo-source";
import { useCallback, useEffect, useRef, useState, type ReactNode, type ImgHTMLAttributes } from "react";
import { createPortal } from "react-dom";
import { X, ZoomIn, ZoomOut } from "lucide-react";

export function PhotoPreviewButton({ src, alt, label, children, className = "text-button", original = false }: {
  src: string;
  alt: string;
  label?: string;
  original?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  return <>
    <button type="button" ref={trigger} className={className} aria-label={label} aria-haspopup="dialog"
      onClick={() => setOpen(true)}>{children}</button>
    {open && createPortal(<PhotoPreview src={src} alt={alt} original={original} close={() => {
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    }} />, document.body)}
  </>;
}

function PhotoPreview({ src, alt, original, close }: { src: string; alt: string; original: boolean; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    closeButton.current?.focus({ preventScroll: true });
    return () => element?.close();
  }, []);

  function dismiss() {
    dialog.current?.close();
    close();
  }

  return <dialog className="photo-viewer" ref={dialog} aria-label="照片预览" onCancel={event => {
    event.preventDefault();
    event.stopPropagation();
    dismiss();
  }}>
    <header>
      <h2>照片预览</h2>
      <button ref={closeButton} type="button" className="photo-viewer-close" onClick={dismiss}>
        <X size={20} aria-hidden="true" />关闭照片
      </button>
    </header>
    {original ? <PhotoStage key={src} src={src} alt={alt}/> : <PhotoPreviewContent src={src} alt={alt}/>}
  </dialog>;
}

type PhotoProps = { src: string; alt: string; fullSrc?: string };
// Opt in only for display. Canvas, downloads, blob uploads and full images retain the local URL.
function usePreviewSource(src: string) {
  const [failed, setFailed] = useState("");
  const current = failed === src ? src : studyPreviewUrl(src);
  const fallback = useCallback(() => setFailed(src), [src]);
  const retryLocal = current === src ? undefined : fallback;
  return {current, retryLocal};
}

export function StudyImage({src, onError, ...props}: ImgHTMLAttributes<HTMLImageElement> & {src:string}) {
  const {current, retryLocal} = usePreviewSource(src);
  return <img {...props} src={current} referrerPolicy="no-referrer" onError={retryLocal || onError}/>;
}

type LoadState = "loading" | "slow" | "ready" | "error";

function ViewerImage({ src, alt, hidden, loaded }: PhotoProps & {
  hidden: boolean; loaded: (status: LoadState) => void;
}) {
  const image = useRef<HTMLImageElement>(null);
  const {current, retryLocal} = usePreviewSource(src);
  useEffect(() => {
    const element = image.current!;
    if (element.complete) {
      if (!element.naturalWidth && retryLocal) retryLocal();
      else loaded(element.naturalWidth ? "ready" : "error");
      return;
    }
    const timer = setTimeout(() => {
      if (!element.complete) retryLocal ? retryLocal() : loaded("slow");
    }, retryLocal ? 6000 : 15000);
    return () => clearTimeout(timer);
  }, [current, loaded, retryLocal]);
  return <img ref={image} src={current} alt={alt} loading="eager" referrerPolicy="no-referrer"
    style={hidden ? { visibility:"hidden", position:"absolute" } : undefined}
    onLoad={() => loaded("ready")} onError={retryLocal || (() => loaded("error"))} />;
}

export function PhotoPreviewContent(props: PhotoProps) {
  return <PhotoStage key={props.src} alt={props.alt} {...(props.fullSrc ? props : previewSources(props.src))}/>;
}

function PhotoStage({src, fullSrc, alt}: PhotoProps) {
  const stage = useRef<HTMLDivElement>(null);
  const [zoomed, setZoomed] = useState(false);
  const [preview, setPreview] = useState<LoadState>("loading");
  const [full, setFull] = useState<LoadState>("loading");
  const [attempt, setAttempt] = useState(0);
  const [fullAttempt, setFullAttempt] = useState(0);
  const detail = zoomed && fullSrc;
  const status = detail ? full : preview;

  function toggleZoom() {
    setZoomed(!zoomed);
    setFull("loading");
    stage.current?.scrollTo({ top:0, left:0, behavior:"instant" });
  }
  function retry() {
    if (detail) { setFull("loading"); setFullAttempt(n => n+1); }
    else { setPreview("loading"); setAttempt(n => n+1); }
  }
  const notice = status === "error" ? "照片暂时无法打开。" : status === "slow" ? "照片加载较慢，可以继续等待或重试。" : detail ? "正在加载高清原图…" : "正在加载照片…";
  const message = status !== "ready" && <div className="photo-viewer-error">
    <p role={status === "error" ? "alert" : "status"}>{notice}</p>
    {(status === "slow" || status === "error") && <button type="button" className="button primary" onClick={retry}>重试</button>}
  </div>;
  return <>
    <div ref={stage} className="photo-viewer-stage" data-zoom={zoomed && (!detail || full === "ready")}>
      <ViewerImage key={"preview"+attempt} src={src} alt={alt} loaded={setPreview} hidden={preview !== "ready" || !!detail && full === "ready"}/>
      {detail && <ViewerImage key={"full"+fullAttempt} src={detail} alt={alt} loaded={setFull} hidden={full !== "ready"}/>}
      {!detail && message}
    </div>
    {(preview === "ready" || detail || (fullSrc && (preview === "slow" || preview === "error"))) && <footer>
      {detail && message}
      <button type="button" className="photo-viewer-zoom" aria-pressed={zoomed} onClick={toggleZoom}>
        {zoomed ? <ZoomOut size={18} aria-hidden="true" /> : <ZoomIn size={18} aria-hidden="true" />}
        {zoomed ? "缩回整页" : "放大看细节"}
      </button>
    </footer>}
  </>;
}
