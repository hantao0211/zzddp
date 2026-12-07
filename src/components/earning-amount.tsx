"use client";
import {StepAmount} from "./growth-tokens";
import {useBoostView} from "./boost-presentation";
import {BoostTip} from "./boost-tip";
/** Prospective earnings only. Balances, prices and saved receipts keep StepAmount. */
export function EarningAmount({value,eligible=true,date}:{value:number;eligible?:boolean;date?:string}){
 const view=useBoostView(),mode=eligible&&value>0&&(!date||date===view.today)?view.mode:"off";
 if(mode==="off")return <StepAmount value={value} signed/>;
 return <span className="earning-amount" data-mode={mode}><span className="earning-total"><StepAmount value={value*2} signed/></span><BoostTip value={value}/></span>;
}
