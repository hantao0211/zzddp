import { Snowflake } from "lucide-react";
import css from "./winter-garden.module.css";

function Fir({x,y,scale=1}:{x:number;y:number;scale?:number}){
  return <g transform={`translate(${x} ${y}) scale(${scale})`}>
    <path d="M-3 0v-19h6V0" fill="#866f6c"/>
    <path d="M0-94Q-9-67-19-57L-11-58Q-17-45-26-35L-16-37Q-21-24-33-14Q-2-1 33-14Q19-26 16-37L26-35Q17-45 11-58L19-57Q7-74 0-94" fill="currentColor"/>
    <path d="M0-96Q-8-73-18-61Q-20-54-8-61Q-4-54 3-61Q14-55 18-59Q8-73 0-96M-12-52L-26-36Q-26-31-11-37Q-5-31 3-37Q11-33 14-38Q26-32 26-36L13-51Q14-43 2-47Q-9-40-12-52M-18-30Q-23-21-34-15Q-32-7-16-14Q-10-7 1-14Q13-7 19-14Q32-8 34-14L19-29Q17-19 5-24Q-4-16-18-30" fill="var(--frost)"/>
  </g>;
}

function Cabin(){
  return <svg className={css.cabin} viewBox="0 0 210 130" aria-hidden="true">
    <Fir x={42} y={110} scale={.8}/><Fir x={68} y={108} scale={1.08}/>
    <path d="M130 55V33h11v27" fill="#ad7971"/>
    <path d="M137 28q-11-6 1-11t4-11" stroke="var(--frost)" strokeWidth="5" fill="none" strokeLinecap="round"/>
    <path d="M72 77h93v34H72z" fill="#bb7665"/>
    <path d="M117 73l25-23 24 24v36h-49" fill="#e49b73"/>
    <path d="M65 78l27-31h51l-29 32z" fill="#865a61"/>
    <path d="M63 74l29-30h52l26 29q0 9-9 4l-18-20-22 21Q111 72 98 77T76 77Q61 81 63 74" fill="var(--frost)"/>
    {[84,103,142].map(x=><path key={x} d={`M${x-6} 86h12v14h-12z`} fill="#ffe99e" stroke="#955961" strokeWidth="3"/>)}
    <Fir x={168} y={115} scale={.61}/>
    <path d="M18 114Q53 97 92 106T192 107Q168 123 111 122T18 114" fill="var(--drift)"/>
  </svg>;
}

export function WinterScene({landscapeClass}:{landscapeClass:string}){
  return <div className={css.winter}>
    <div className={landscapeClass}>
      <svg className={css.hills} aria-hidden="true" viewBox="0 0 800 180" preserveAspectRatio="none">
        <path d="M0 150Q165 182 324 121T590 110T800 88V180H0" fill="var(--hill)"/>
        <path d="M0 153Q148 173 335 141T608 141T800 123V180H0" fill="var(--drift)"/>
        <path d="M0 173Q82 149 232 168T490 162T800 161V180H0" fill="var(--frost)" opacity=".63"/>
      </svg>
    </div>
    <Cabin/>
    <div className={css.snow} aria-hidden="true">
      {[13,31,52,69,86,97,42,63,6,37,55,76,92,21,48,67,81,96].map((left,i)=>
        <i key={i} style={{left:left+"%",animationDelay:-(i*3.7+.5)+"s",animationDuration:(7+i%6)+"s"}}/>)}
    </div>
    <Snowflake className={css.crystal} aria-hidden="true"/>
    <Snowflake className={css.second} aria-hidden="true"/>
  </div>;
}
