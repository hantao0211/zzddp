"use client";
import {Sparkles} from "lucide-react";
import {StepAmount} from "./growth-tokens";
import {useBoostView} from "./boost-presentation";
/** Prospective earnings only. Balances, prices and saved receipts keep StepAmount. */
export function EarningAmount({value,eligible=true,date}:{value:number;eligible?:boolean;date?:string}){
 const view=useBoostView(),mode=eligible&&value>0&&(!date||date===view.today)?view.mode:"off";
 if(mode==="off")return <StepAmount value={value} signed/>;
 const preview=mode==="trial";
 return <span className="earning-amount" data-mode={mode} aria-label={`${preview?"试用预览，不实际加奖":"加速期间实际完成可获得"}：基础${value}加奖${value}，合计${value*2}个小脚步`}><span className="earning-total"><StepAmount value={value*2} signed/></span><span className="earning-boost-badge"><Sparkles size={13} aria-hidden="true"/>×2 {preview?"试用":"加速"}</span><small className="earning-breakdown">基础{value} + 加奖{value}{preview?" · 不实际加奖":""}</small></span>;
}
