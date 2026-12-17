import { useId, type ReactNode } from "react";
import { CalendarDays } from "lucide-react";

/** Keep the title, one-line note, and right-hand status steady across the four tabs. */
export function StudyPageHeading({title,subtitle,aside,accessory,className=""}:{title:string;subtitle:ReactNode;aside:ReactNode;accessory?:ReactNode;className?:string}) {
  return <div className={`study-page-heading ${className}`}>
    <div className="study-page-heading-copy"><h1>{title}</h1><div className="study-page-subtitle">{subtitle}</div></div>
    {accessory}
    <div className="study-page-heading-aside">{aside}</div>
  </div>;
}

/** Stable date display while retaining the platform's accessible date picker. */
export function StudyHeadingDate({value,onChange,recent,onRecentChange}:{value:string;onChange:(value:string)=>void;recent:boolean;onRecentChange:(enabled:boolean)=>void}) {
  const weekdayId = useId();
  const day = new Date(value + "T00:00:00Z").getUTCDay();
  const weekday = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][day];
  return <div className="study-date-choice">
    <label className="recent-homework-days"><input type="checkbox" checked={recent} onChange={event=>onRecentChange(event.target.checked)} />最近作业日</label>
    <label className="hw-date journal-date study-heading-badge study-heading-date">
      <span>作业日期</span>
      <CalendarDays aria-hidden="true"/>
      <time dateTime={value} aria-hidden="true">{value.replaceAll("-","/")}<small id={weekdayId}>{weekday}</small></time>
      <input type="date" aria-label="作业日期" aria-describedby={weekdayId} value={value} onChange={event=>{if(event.target.value)onChange(event.target.value);}}/>
    </label>
  </div>;
}
