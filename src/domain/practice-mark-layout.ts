import type { RoomPaperView } from "./practice-room";
import { partLabel } from "./practice-parts";

type Answer = RoomPaperView["answers"][number];
type Verdict = Answer["verdict"];
export const ink = {
  correct: {symbol:"✓", color:"#087349", name:"正确"},
  wrong: {symbol:"×", color:"#c21f34", name:"错误"},
  uncertain: {symbol:"?", color:"#975000", name:"待核对"},
  blank: {symbol:"○", color:"#975000", name:"未答"},
};

export function paperMarks(answers: Answer[], questionIds?: string[]) {
  const rows = answers.flatMap((answer, i) => {
    const index = questionIds?.indexOf(answer.questionId) ?? -1;
    const num = (index < 0 ? i : index) + 1;
    const parts = answer.parts?.length ? answer.parts : [answer];
    return parts.map(part => {
      const detail = "sub" in part;
      const label = "第" + num + "题" + (detail ? partLabel(part) : "");
      const mark = part.mark && {
        ...part.mark, x: Math.max(30, Math.min(970, part.mark.x - (detail ? 0 : 30))),
        y: Math.max(25, Math.min(975, part.mark.y))
      };
      return {num, label, sub:detail ? part.sub : 0, blank:detail ? part.blank : 0,
        detail, verdict:part.verdict, mark};
    });
  }).sort((a,b) => a.num-b.num || a.sub-b.sub || a.blank-b.blank);

  // Keep every verdict in the key. Don't guess coordinates or put one cross
  // over two different answers when their anchors collide.
  return rows.map(row => {
    const m = row.mark;
    const collision = m && rows.some(other => other !== row && other.mark?.photo === m.photo &&
      Math.abs(other.mark.y - m.y) < 28 && Math.abs(other.mark.x - m.x) < 50);
    return collision ? {...row, mark:null} : row;
  });
}

// The key belongs to the entire sheet. Each photo can be saved on its own,
// even when an unlocated answer has no reliable page association.
export function paperKey(rows: ReturnType<typeof paperMarks>) {
  const text: {x:number; y:number; value:string; color:string; size:number; verdict?:Verdict}[] = [];
  const label = (x:number,y:number,value:string,size=13,color="#51443f") =>
    text.push({x,y,value,size,color});
  const symbol = (x:number,y:number,verdict:Verdict) =>
    text.push({x,y,value:ink[verdict].symbol,color:ink[verdict].color,size:18,verdict});
  label(12,18,"全卷批改",14);
  (["correct","wrong","uncertain","blank"] as const).forEach((verdict,i) => {
    const x = [90,150,210,292][i];
    label(x,18,ink[verdict].symbol,17,ink[verdict].color);
    label(x+19,18,ink[verdict].name,12);
  });
  // Wrap a question as a unit whenever it fits on a fresh line.
  const titleWidth=43, markWidth=20, gap=10;
  const subLabelWidth = (sub:number) => !sub ? 0 : sub >= 10 ? 30 : 20;
  const widths = new Map<number,number>();
  rows.forEach((row,i) => {
    const prev=rows[i-1];
    const group=prev?.num!==row.num || prev.sub!==row.sub;
    widths.set(row.num,(widths.get(row.num) ?? titleWidth)+markWidth+(group ? subLabelWidth(row.sub) : 0));
  });
  let x=12, y=48;
  for (const [i,row] of rows.entries()) {
    const prev = rows[i-1];
    const start = row.num !== prev?.num;
    const group = row.sub !== prev?.sub || start;
    const subWidth = subLabelWidth(row.sub);
    const needed = start ? gap + widths.get(row.num)! : (group ? subWidth : 0) + markWidth;
    const newLine = x > 12 && x + needed > 352;
    if (newLine) { x=12; y+=27; }
    if (start || newLine) {
      if (x>12) x+=gap;
      label(x,y,"第"+row.num+"题");
      x+=titleWidth;
    }
    if ((group || newLine) && row.sub) {
      label(x,y,"("+row.sub+")",12,"#6e625f");
      x+=subWidth;
    }
    symbol(x,y,row.verdict);
    x+=markWidth;
  }
  return {width:360, height:y+18, text};
}
