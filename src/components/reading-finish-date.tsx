"use client";
import {useState} from "react";

export function ReadingFinishDate({value,change}:{value:string;change:(value:string)=>void}){
 const [emptyMode,setEmptyMode]=useState("unknown");
 const mode=value ? (value.length===7?"month":"date") : emptyMode;
 return <div className="reading-fields">
  <label>实际读完时间<select value={mode} onChange={event=>{
   const next=event.target.value;
   setEmptyMode(next);
   change(next==="month"?value.slice(0,7):"");
  }}>
   <option value="unknown">记不清了</option>
   <option value="month">只记得月份</option>
   <option value="date">记得具体日期</option>
  </select></label>
  {mode!=="unknown"&&<label>{mode==="month"?"读完月份":"读完日期"}<input type={mode} value={value} onChange={event=>change(event.target.value)} required/></label>}
 </div>;
}
