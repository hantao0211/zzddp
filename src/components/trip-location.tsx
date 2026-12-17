"use client";
import {useEffect,useId,useRef,useState} from "react";
import {LocateFixed} from "lucide-react";
import {nearbyCity,type TravelCity} from "@/domain/travel-location";
import css from "./season-journal.module.css";

let cityTable:Promise<TravelCity[]>|undefined;
function cities(){
 // Fetch the same static file everywhere. No coordinates in the request.
 return cityTable??=fetch("/travel-cities-v1.json",{cache:"force-cache"}).then(async response=>{
  if(!response.ok)throw Error();
  const data=await response.json();
  if(!Array.isArray(data.cities))throw Error();
  return data.cities as TravelCity[];
 }).catch(error=>{cityTable=undefined;throw error});
}

export function TripLocation({value,change,auto,placeholder="例如：日本 · 小樽"}:{placeholder?:string;value:string;change:(s:string)=>void;auto:boolean}){
 const id=useId(),sequence=useRef(0);
 const [busy,setBusy]=useState(false),[note,setNote]=useState("");
 function locate(){
  const key=++sequence.current;
  function finish(message:string,city?:string){
   if(sequence.current!==key)return;
   if(city)change(city);
   setNote(message);setBusy(false);
  }
  if(!navigator.geolocation)return finish("这台设备暂时无法定位，可以手动填写。");
  setBusy(true);setNote("");
  navigator.geolocation.getCurrentPosition(async({coords})=>{
   if(sequence.current!==key)return;
   if(coords.accuracy>10000)return finish("定位范围太大，请重试或手动填写。");
   try{
    const city=nearbyCity(await cities(),coords.latitude,coords.longitude);
    if(city)finish("附近城市，可修改 · GeoNames",city);
    else finish("没找到附近城市，可以手动填写。");
   }catch{finish("暂时无法加载地名，请重试或手动填写。")}
  },error=>finish(error.code===1?"未获得定位权限，可以手动填写。":"暂时无法定位，请重试或手动填写。"),
  {enableHighAccuracy:false,maximumAge:60000,timeout:10000});
 }
 useEffect(()=>{
  // Only a new entry for today can use a permission already granted.
  const key=sequence.current;
  if(auto&&navigator.permissions?.query){
   navigator.permissions.query({name:"geolocation"}).then(permission=>{
    if(permission.state==="granted"&&key===sequence.current)locate();
   }).catch(()=>{/* A manual tap still works without the Permissions API. */});
  }
  return ()=>{sequence.current++};
 },[auto]);
 return <div>
  <div className={css.locationRow}>
   <label htmlFor={id}>地点（选填）</label>
   <button type="button" className="text-button" disabled={busy} onClick={locate}>
    <LocateFixed size={16}/>{busy?"定位中…":"自动定位"}
   </button>
  </div>
  <input id={id} maxLength={60} value={value} placeholder={placeholder} onChange={e=>{
   sequence.current++;setBusy(false);setNote("");change(e.target.value);
  }}/>
  {note&&<small role="status">{note}</small>}
 </div>
}
