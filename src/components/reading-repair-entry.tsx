import {CalendarCheck, Sprout} from "lucide-react";
import type {ReadingRepairEntry} from "@/domain/reading";

const repairClock = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", year:"numeric", month:"numeric", day:"numeric",
  hour:"2-digit", minute:"2-digit", second:"2-digit", hourCycle:"h23",
});

export function ReadingRepairRow({entry}:{entry:ReadingRepairEntry}){
  return <div className="reading-history-entry reading-repair-entry">
    <span className="reading-history-label">
      <strong><CalendarCheck size={16} aria-hidden="true"/>阅读补卡 <time dateTime={entry.date}>{entry.date}</time></strong>
      <small>补卡于 <time dateTime={entry.repairedAt}>{repairClock.format(new Date(entry.repairedAt))}</time></small>
    </span>
    <span className="reading-book-streak"><Sprout size={15} aria-hidden="true"/>连续{entry.readingStreak}天</span>
  </div>;
}
