import {WinterScene} from "./winter-garden";
import type {GardenSeason} from "@/domain/garden-season";
import css from "./seasonal-garden.module.css";

function Smile({x,y}:{x:number;y:number}){
 return <g transform={`translate(${x} ${y})`}>
  {[-1,1].map(side=><g key={side}>
   <ellipse cx={side*29} cy="8" rx="8.5" ry="5.2" fill="#f48d87" opacity=".72"/>
   <g className={css.blink}>
    <ellipse cx={side*18} rx="4.7" ry="5.8" fill="#51383a"/>
    <circle cx={side*18-1.3} cy="-1.9" r="1.55" fill="#fff"/>
   </g>
  </g>)}
  <path d="M-4 4q4-3 8 0q-4 8-8 0" fill="#79403c"/>
  <path d="M-7 10q4 4 7-2q3 6 7 2" stroke="#754137" strokeWidth="2" strokeLinecap="round" fill="none"/>
 </g>;
}

function Blossom({x,y,r}:{x:number;y:number;r:number}){
 return <g transform={`translate(${x} ${y}) scale(${r})`}>
  {[0,72,144,216,288].map(angle=><path key={angle} transform={`rotate(${angle})`} d="M0 1C-10-6-6-16-1-12L0-10 2-13C10-14 8-3 0 1" fill="#fff2eb" stroke="#f6b7bb" strokeWidth=".9"/>)}
  <circle r="3" fill="#efae59"/>
 </g>;
}

function Spring(){
 return <svg className={css.friend} viewBox="0 0 230 200" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
  <path d="M221 18Q205 45 145 32M194 31L210 53" fill="none" stroke="#98655c" strokeWidth="5" strokeLinecap="round"/>
  <path d="M135 24q18-6 27 7q-20 5-27-7M194 29q-11 3-13 18q14-4 13-18" fill="#79ad77"/>
  {[[165,22,1],[188,26,1.36],[203,16,1.08],[208,38,1.22],[198,53,.72],[219,23,.74]].map(([x,y,r])=><Blossom key={x} x={x} y={y} r={r}/>)}
  <ellipse cx="137" cy="180" rx="65" ry="9" fill="#568b6540"/>
  <circle cx="181" cy="153" r="16" fill="#fff8ed"/>
  <ellipse cx="139" cy="139" rx="40" ry="42" fill="#ffe6d4"/>
  <path d="M103 122Q137 107 170 122L182 165Q155 178 93 166Z" fill="#d77388"/>
  <path d="M105 151Q139 166 177 151" stroke="#ffb6ac" strokeWidth="5" fill="none"/>
  <g fill="#fff8eb"><ellipse cx="114" cy="173" rx="19" ry="10"/><ellipse cx="162" cy="173" rx="19" ry="10"/></g>
  <g transform="rotate(-7 135 94)">
   <path d="M106 76C72 18 109-14 128 66M141 67C148-5 185 6 164 76" fill="#fffbef" stroke="#f4d6c1" strokeWidth="2"/>
   <path d="M112 66C92 19 110 19 120 65M148 65C153 21 173 15 157 68" fill="#f6ada9"/>
   <ellipse cx="135" cy="95" rx="50" ry="40" fill="#f2d3c5"/>
   <ellipse cx="134" cy="92" rx="49" ry="39" fill="#fffbef"/>
   <Smile x={132} y={93}/>
   <Blossom x={169} y={67} r={1.12}/>
  </g>
  <path d="M124 164l48-54M140 146q-6-18-21-20q1 16 21 20M143 136q16 2 24-10q-15-5-24 10" fill="#609363" stroke="#609363" strokeWidth="3"/>
  <Blossom x={170} y={114} r={1.02}/>
  <g fill="#fff8ec"><ellipse cx="119" cy="141" rx="13" ry="9" transform="rotate(27 119 141)"/><ellipse cx="153" cy="145" rx="13" ry="9" transform="rotate(-25 153 145)"/></g>
  {[[200,173],[218,162],[89,178],[186,182]].map(([x,y])=><g key={x}>
   <path d={`M${x} ${y+8}l-3-16m3 16 8-10`} stroke="#6b9f64" strokeWidth="3" strokeLinecap="round"/>
   <Blossom x={x-3} y={y-9} r={.5}/>
  </g>)}
  <g className={css.butterfly}>
   <path d="M59 46C30 45 32 18 51 29L59 40C59 14 88 18 71 39Q84 48 61 48Q45 59 45 46Z" fill="#efa44d"/>
   <path d="M59 44l-5-13" stroke="#774b38" strokeWidth="3" strokeLinecap="round"/>
   <path d="M50 38l-6-3m21 1 5-6" stroke="#fff4b5" strokeWidth="4" strokeLinecap="round"/>
  </g>
 </svg>;
}

function Summer(){
 return <svg className={css.friend} viewBox="0 0 230 200" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
  <circle cx="51" cy="35" r="21" fill="#ffcf61" stroke="#fff3b3" strokeWidth="4"/>
  <path d="M5 54q3-10 16-9q12-23 32 0q21-3 22 9Z" fill="#fffdf3" opacity=".92"/>
  <path d="M84 23q7-3 12 4q4-8 12-7m-1 19q6-3 11 2q5-7 11-5" stroke="#518a99" strokeWidth="2.4" strokeLinecap="round" fill="none"/>
  <path d="M223 171Q195 96 214 26" stroke="#a47958" strokeWidth="10" strokeLinecap="round" fill="none"/>
  <path d="M216 36Q174-9 145 26Q175 22 177 28L185 23 186 30ZM217 37Q168 19 160 69L184 51 182 46 191 48ZM215 32Q190 47 201 83Q208 61 215 60L212 53 218 55ZM214 32Q207 18 224 5Q229 28 214 40Z" fill="#49957b"/>
  <ellipse cx="136" cy="181" rx="71" ry="8" fill="#b482474a"/>
  <ellipse cx="137" cy="144" rx="44" ry="40" fill="#c87c46"/>
  <path d="M95 128Q136 111 177 128L184 164Q132 179 91 164Z" fill="#32a6ad"/>
  <path d="M96 138Q129 147 177 138M96 152Q129 161 177 152" stroke="#fff5ce" strokeWidth="7" fill="none"/>
  <g fill="#e6a25b"><ellipse cx="107" cy="171" rx="19" ry="15"/><ellipse cx="167" cy="171" rx="19" ry="15"/></g>
  <g transform="rotate(6 136 95)">
   <ellipse cx="136" cy="94" rx="50" ry="41" fill="#e6a25b"/>
   <ellipse cx="135" cy="109" rx="22" ry="15" fill="#ffe5b9"/>
   <Smile x={135} y={95}/>
   <path d="M95 69Q99 25 136 26T176 68" fill="#ffd06c" stroke="#e5a452" strokeWidth="2"/>
   <path d="M98 56Q131 48 174 56L177 69 94 68Z" fill="#dd635a"/>
   <ellipse cx="136" cy="69" rx="63" ry="10" fill="#e39a41"/>
   <ellipse cx="136" cy="66" rx="63" ry="10" fill="#ffdb7b"/>
   {[96,175].map(x=><g key={x}><circle cx={x} cy="69" r="14" fill="#e8a15d"/><circle cx={x} cy="69" r="8" fill="#b16a45"/></g>)}
  </g>
  <g transform="rotate(-6 139 137)">
   <path d="M95 126a42 42 0 0 0 84 0Z" fill="#38825a"/>
   <path d="M99 126a38 37 0 0 0 76 0Z" fill="#e5ef9c"/>
   <path d="M103 126a34 33 0 0 0 68 0Z" fill="#fc6561"/>
   {[115,128,141,154].map((x,i)=><ellipse key={x} cx={x} cy={134+i%2*8} rx="2" ry="3.6" fill="#733f3c"/>)}
  </g>
  <g fill="#efae69"><circle cx="101" cy="137" r="12"/><circle cx="173" cy="137" r="12"/></g>
  <path d="M204 164l4 9 10 2-8 6 1 9-9-5-9 3 3-10-5-7 10 1Z" fill="#ed8563"/>
 </svg>;
}

function Maple(){
 return <path d="M0 9V4L-10 3 -8 0 -13-6 -5-4 -5-10 -2-7 0-15 4-7 7-10 6-3 13-6 10 0 12 3 2 5 1 10Z" fill="currentColor"/>;
}
function Autumn(){
 return <svg className={css.friend} viewBox="0 0 230 200" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
  <path d="M209 165V83m-1 29-17-18" stroke="#9d6954" strokeWidth="6"/>
  <path d="M205 9Q161 52 179 78C167 130 224 127 225 85Q231 41 205 9Z" fill="#ee9160"/>
  <path d="M203 23Q179 54 184 69T194 98Q202 72 218 56Z" fill="#f4ad55"/>
  <ellipse cx="141" cy="181" rx="75" ry="8" fill="#ad61443d"/>
  <path d="M145 167C205 166 151 85 190 79C246 66 242 183 160 180Z" fill="#ba5437"/>
  <path d="M171 170C222 136 146 97 191 80C236 64 245 147 171 170" fill="#e5803e"/>
  <path d="M194 90C220 85 228 118 205 140Q218 112 197 109Q181 106 194 90" fill="#ffb65f"/>
  <ellipse cx="132" cy="143" rx="40" ry="42" fill="#d86b3b"/>
  <ellipse cx="132" cy="152" rx="26" ry="29" fill="#ffe1b0"/>
  <g fill="#be562f"><ellipse cx="112" cy="177" rx="18" ry="8"/><ellipse cx="158" cy="177" rx="18" ry="8"/></g>
  <g transform="rotate(-6 133 82)">
   <path d="M89 68Q77 45 89 26Q108 27 117 57M145 55Q153 24 177 25Q189 58 169 72Z" fill="#c15e39"/>
   <path d="M95 59L93 37 112 61M155 55L173 37 170 62" fill="#ffbda0"/>
   <ellipse cx="133" cy="86" rx="49" ry="43" fill="#ed8a49"/>
   <path d="M116 49L127 67 124 45M136 44 137 65 145 46" fill="#b45331"/>
   <path d="M132 92C103 54 67 92 90 112Q128 144 173 115C207 94 162 55 132 92" fill="#fff0d2"/>
   <Smile x={133} y={88}/>
  </g>
  <path d="M98 119q34 16 67-2l6 11q-32 18-75 4Z" fill="#527f74"/>
  <path d="M155 129l18 21 12-8-21-19" fill="#75a088"/>
  <g transform="translate(128 149) rotate(-16)">
   <path d="M-19 0Q-18 20 0 24Q18 20 19 0" fill="#af5735"/>
   <path d="M-21 1Q-22-15 0-15Q22-14 22 1Q1 5-21 1" fill="#744530"/>
   <path d="M0-13Q0-22 8-23" stroke="#744530" strokeWidth="4" fill="none"/>
   <path d="M-7-16q-13-1-16-12q18-3 23 11" fill="#889642"/>
  </g>
  <circle cx="108" cy="145" r="11" fill="#f39a59"/><circle cx="151" cy="152" r="11" fill="#f39a59"/>
  <g color="#db6043" transform="translate(57 38) rotate(-32) scale(1.42)"><Maple/></g>
  <g color="#dc8440" transform="translate(194 178) rotate(44)"><Maple/></g>
 </svg>;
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
   <div className={css.particles}>{[4,22,36,59,77,93,13].map((n,i)=><i key={n} className={css.drift} style={{left:n+"%",top:(i*31+6)%86+"%",animationDelay:-(i*2.17)+"s",animationDuration:(8+i%4)+"s"}}>
    {season==="autumn"&&<svg viewBox="-14 -16 28 28"><Maple/></svg>}
   </i>)}</div>
   {season==="spring"?<Spring/>:summer?<Summer/>:<Autumn/>}
  </>}
 </div>;
}
