import { Snowflake } from "lucide-react";
import css from "./winter-garden.module.css";

function Fir({x,y,scale=1}:{x:number;y:number;scale?:number}){
  return <g transform={`translate(${x} ${y}) scale(${scale})`}>
    <path d="M-3 0v-19h6V0" fill="#866f6c"/>
    <path d="M0-94Q-9-67-19-57L-11-58Q-17-45-26-35L-16-37Q-21-24-33-14Q-2-1 33-14Q19-26 16-37L26-35Q17-45 11-58L19-57Q7-74 0-94" fill="currentColor"/>
    <path d="M0-96Q-8-73-18-61Q-20-54-8-61Q-4-54 3-61Q14-55 18-59Q8-73 0-96M-12-52L-26-36Q-26-31-11-37Q-5-31 3-37Q11-33 14-38Q26-32 26-36L13-51Q14-43 2-47Q-9-40-12-52M-18-30Q-23-21-34-15Q-32-7-16-14Q-10-7 1-14Q13-7 19-14Q32-8 34-14L19-29Q17-19 5-24Q-4-16-18-30" fill="var(--frost)"/>
  </g>;
}

function Snowman(){
  return <svg className={css.friend} viewBox="-15 0 230 200" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
    <Fir x={180} y={162} scale={.98}/>
    <Fir x={53} y={153} scale={.79}/>
    <ellipse cx="121" cy="180" rx="89" ry="10" fill="var(--shadow)"/>
    {/* A waving mitten and two twig arms. */}
    <path d="M90 138L55 117M157 141Q181 131 193 107" stroke="#805853" strokeWidth="6" strokeLinecap="round" fill="none"/>
    <g transform="translate(191 108) rotate(29)">
      <path fill="#b34861" d="M-10 0Q-23-7-18-13Q-15-16-10-12Q-11-27 0-28Q15-29 10-9L8 1Z"/>
      <path fill="#dc6672" d="M-9-10Q-12-26 0-28Q9-28 8-17Q7-6-2-4L-10-2Z"/>
      <path d="M-10 0H9" stroke="#fff4db" strokeWidth="8" strokeLinecap="round"/>
    </g>
    <path d="M121 94C70 95 49 166 92 178C114 185 160 184 169 163C181 134 151 94 121 94" fill="#c5dfe9"/>
    <path d="M115 96C79 100 53 160 96 174Q133 183 152 165C172 140 144 96 115 96" fill="#fffdf6"/>
    {[139,157].map(y=><g key={y}><circle cx="115" cy={y} r="4.5" fill="#465574"/><circle cx="114" cy={y-1} r="1.4" fill="#aec2d3"/></g>)}
    {/* The two ends of a knitted scarf. */}
    <path d="M135 108Q149 137 170 135L166 150Q141 147 129 114" fill="#ae3957"/>
    <path d="M138 115Q151 131 143 159L126 156Q132 129 123 119" fill="#d85469"/>
    <path d="M128 142L145 145M127 148L144 151" stroke="#ffb29a" strokeWidth="3"/>
    <path d="M127 155l-1 6m6-5-1 7m6-6-1 6m6-5-1 6" stroke="#c74161" strokeWidth="3" strokeLinecap="round"/>
    <path d="M87 103Q120 117 151 104Q159 104 158 114C155 128 104 134 84 117Q79 111 87 103" fill="#b13d5c"/>
    <path d="M87 103Q120 117 151 104Q160 104 156 112C149 124 101 129 84 114Q80 109 87 103" fill="#e36975"/>
    <g transform="rotate(-7 119 80)">
      <ellipse cx="119" cy="83" rx="44" ry="34" fill="#d6e9f1"/>
      <ellipse cx="115" cy="82" rx="40" ry="32" fill="#fffef9"/>
      <g fill="#f5a5a0" opacity=".8"><ellipse cx="91" cy="95" rx="9" ry="5"/><ellipse cx="140" cy="95" rx="9" ry="5"/></g>
      <g className={css.eyes}>
        {[98,132].map(x=><g key={x}><ellipse cx={x} cy="84" rx="5.2" ry="6.2" fill="#46353b"/><circle cx={x-1.6} cy="82" r="1.9" fill="white"/></g>)}
      </g>
      <path d="M119 92Q119 87 114 88L102 93Q100 95 114 97Q119 97 119 92" fill="#f28b37"/>
      <path d="M107 102Q115 110 124 101" stroke="#603940" strokeWidth="2.7" fill="none" strokeLinecap="round"/>
      <path d="M80 60C83 32 105 18 135 21Q163 25 158 67Z" fill="#ca4e69"/>
      <path d="M80 60C84 35 101 22 130 21Q149 27 145 57Z" fill="#e76e78"/>
      <path d="M87 45Q111 34 157 46L158 56Q108 42 83 55Z" fill="#ffbf9e"/>
      <path d="M95 39l3-4 3 3m6-4 3-4 4 3m6-1 4-3 3 4m6 0 4-2 3 5" stroke="#ffedd5" strokeWidth="2" strokeLinecap="round" fill="none"/>
      <path d="M76 59Q113 47 161 59L160 75Q111 62 76 75Q70 69 76 59" fill="#ad395a"/>
      <path d="M78 55Q117 44 160 56Q166 60 161 71Q117 60 76 71Q71 63 78 55" fill="#e05f72"/>
      {Array.from({length:13},(_,i)=><path key={i} d={`M${80+i*6.3} ${54+Math.pow(i-6,2)*.14}l-1 8`} stroke="#f88a8a" strokeWidth="2.4" strokeLinecap="round"/>)}
      <circle cx="139" cy="61" r="10" fill="#fff0d1"/>
      <path d="M139 55v12m-5-9 10 6m0-6-10 6" stroke="#d34b66" strokeWidth="2" strokeLinecap="round"/>
      <circle cx="141" cy="20" r="13" fill="#ffebd0"/><circle cx="138" cy="17" r="10" fill="#fff9eb"/>
    </g>
    <path d="M27 185q8-8 18-5t22 6M143 183q17-10 30-3t26 3" fill="var(--frost)"/>
  </svg>;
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
    <Snowman/>
    <Snowflake className={css.crystal} aria-hidden="true"/>
    <Snowflake className={css.second} aria-hidden="true"/>
  </div>;
}
