import {useEffect,useRef,type ReactNode} from "react";
import {createPortal} from "react-dom";
import css from "./trip-reader.module.css";

export function TripDialog({label,full=false,close,children}:{label:string;full?:boolean;close:()=>void;children:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
  const dialog=ref.current!;
  dialog.showModal();
  const current=dialog.querySelector<HTMLElement>('[aria-current="date"]');
  current?.scrollIntoView({block:"nearest"});
  return ()=>dialog.close();
 },[]);
 return createPortal(<dialog ref={ref} aria-label={label} className={full?css.reader:css.sheet}
  onCancel={event=>{event.preventDefault();close()}}
  onClick={event=>{if(!full&&event.target===event.currentTarget)close()}}>
  {children}
 </dialog>,document.body);
}
