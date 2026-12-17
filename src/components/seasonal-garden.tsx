import {WinterScene} from "./winter-garden";
import type {GardenSeason} from "@/domain/garden-season";
import css from "./seasonal-garden.module.css";

function Maple(){
 return <path d="M0 9V4L-10 3 -8 0 -13-6 -5-4 -5-10 -2-7 0-15 4-7 7-10 6-3 13-6 10 0 12 3 2 5 1 10Z" fill="currentColor"/>;
}
function Distance({season}:{season:GardenSeason}){
 return <svg className={css.distance} viewBox="0 0 200 125" aria-hidden="true">
  {season==="summer"?<>
   <path d="M53 95h96l-13 15H66Z" fill="#be6658"/>
   <path d="M102 20v76" stroke="#9d705c" strokeWidth="4"/>
   <path d="M97 28L55 88H97Z" fill="#fff9e6"/>
   <path d="M107 38Q139 63 143 88H107Z" fill="#ff9977"/>
   <path d="M103 17l21 5-21 7" fill="#d35760"/>
   <path d="M26 113q11 4 30 0t32 0t36 0t45 0" stroke="#e3ffff" strokeWidth="4" fill="none"/>
  </>:<>
   <path d="M76 106L84 50H107L116 106Z" fill="#fff1cc"/>
   <path d="M77 57L96 27 114 57Z" fill="#bb5e55"/>
   <path d="M92 107V88h9v19" fill="#996058"/>
   <g className={css.mill}>
    {[0,90,180,270].map(a=><path key={a} transform={`rotate(${a} 96 51)`} d="M96 51V9h11v30l-9 1v11" fill="#fffbed" stroke="#af8164" strokeWidth="1.6"/>)}
    <circle cx="96" cy="51" r="4" fill="#875945"/>
   </g>
   {[36,56,132,164].map((x,i)=><g key={x}><path d={`M${x} 84v29`} stroke="#996053" strokeWidth="4"/><ellipse cx={x} cy={81+i%2*9} rx="15" ry={25-i%2*6} fill={season==="spring"?(i%2?"#98c884":"#78b18a"):(i%2?"#e8944d":"#d16a45")}/></g>)}
   <path d="M5 121Q94 85 198 121Z" fill="var(--near)"/>
  </>}
 </svg>;
}

export function Scenery({season}:{season:GardenSeason}){
 const summer=season==="summer";
 return <div className={css.scenery} aria-hidden="true">
  {season==="winter"?<WinterScene landscapeClass={css.landscape}/>:<>
   <div className={css.landscape}>
    <svg viewBox="0 0 800 180" preserveAspectRatio="none" className={css.hills}>
     <path d="M0 150Q166 180 359 115T627 93T800 78V180H0" fill="var(--far)"/>
     <path d={summer?"M0 155Q240 154 384 114T800 96V180H0":"M0 167Q186 190 380 145T800 115V180H0"} fill="var(--near)"/>
     {summer&&<path d="M282 152Q354 131 414 138T600 121T800 127" stroke="#fff" opacity=".75" fill="none" strokeWidth="2"/>}
     <path d="M0 172Q90 151 247 168T545 156T800 149V180H0" fill="var(--front)"/>
    </svg>
   </div>
   <Distance season={season}/>
   <div className={css.particles}>{[4,22,36,59,77,93,13].map((n,i)=>
    (season==="spring" && n===59 || season==="autumn" && n===77) ? null : <i key={n} className={css.drift} style={{left:n+"%",top:(i*31+6)%86+"%",animationDelay:-(i*2.17)+"s",animationDuration:(8+i%4)+"s"}}>
    {season==="autumn"&&<svg viewBox="-14 -16 28 28"><Maple/></svg>}
   </i>)}</div>
  </>}
 </div>;
}
