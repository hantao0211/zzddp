import css from "./season-journal.module.css";

function Pine({x,y,h}:{x:number;y:number;h:number}){
 return <g transform={`translate(${x} ${y}) scale(${h/40})`}>
  <path d="M0 -38V0" stroke="#655951" strokeWidth="2"/>
  <path fill="#497575" d="M0 -42L-8 -24L-4 -25L-11 -13L-6 -15L-13 -4Q0 -1 13 -4L6 -15L11 -13L4 -25L8 -24Z"/>
  <path fill="#78a299" d="M0 -42L-8 -24L-4 -25L-11 -13L-6 -15L-13 -4L0 -8Z"/>
  <path fill="var(--hill-light)" d="M0 -42L-6 -28L0 -31L6 -28Z"/>
 </g>
}

function Carriage({x,engine=false}:{x:number;engine?:boolean}){
 return <g transform={`translate(${x} 0)`}>
  <path d="M0 76V58Q0 55 4 55H53Q58 55 58 60V76Z" fill="#b94c5f"/>
  <path d="M1 58Q1 55 5 55H53Q57 55 57 58" fill="#f9c8a2"/>
  <path d="M0 60H58V71H0Z" fill="#fff0cb"/>
  {[4,14,24,34,44].map(n=><rect key={n} x={n} y="61" width="7" height="7" rx="1.5" fill={n===44&&engine?"#f3ad66":"#45606a"}/>)}
  {engine&&<path d="M49 55H55Q61 55 63 63L65 71Q66 76 61 76H52V60Z" fill="#ce5c61"/>}
  {engine&&<><path fill="#3f5862" d="M55 60H61L63 68H55Z"/><circle cx="62" cy="72" r="1.6" fill="#fff2af"/></>}
  <path d="M1 76H58" stroke="#574955" strokeWidth="2"/>
  <circle cx="9" cy="78" r="3" fill="#584f58"/><circle cx="48" cy="78" r="3" fill="#584f58"/>
 </g>
}

export function TripLandscape({summer}:{summer:boolean}){
 return <svg aria-hidden="true" className={css.landscape} data-summer={summer} viewBox="0 0 410 108" fill="none">
  <circle cx="264" cy="35" r="25" fill="#f5b470"/>
  <path d="M42 36Q46 28 59 29Q72 11 92 29Q108 29 109 36ZM293 27Q298 22 310 22Q322 6 336 20Q351 19 355 27Z" fill="#fffaf0" opacity=".84"/>
  <path stroke="#876e70" strokeWidth="1.7" strokeLinecap="round" d="M122 21q6 0 8 4q2 -5 8 -6M145 13q4 0 6 3q2 -4 6 -4"/>
  <path fill="var(--hill-far)" d="M0 90L90 51L120 62L162 39L224 70L284 36L303 44L357 19L410 47V108H0Z"/>
  <path fill="var(--hill)" d="M68 88L149 53L207 13Q211 10 216 15L235 33L254 45L316 84L410 56V108H68Z"/>
  <path fill="var(--hill-shadow)" d="M211 13L252 65L238 58L249 75L306 79L245 39L234 32Z"/>
  <path fill="var(--hill-light)" d="M163 44L207 13Q211 10 216 15L235 33L254 45L228 37L232 46L212 30L200 43L200 35L178 48L184 40ZM320 36L357 19L393 38L367 31L366 36L355 28L345 35L345 30Z"/>
  <path fill="var(--meadow)" d="M0 104Q74 53 164 77T312 61T410 55V108H0Z"/>
  <path fill="var(--hill-light)" d="M0 93Q65 74 191 89T410 62V108H0Z"/>
  <path d="M70 82H353" stroke="#856866" strokeWidth="4"/>
  <path d="M91 84V108M132 84V108M173 84V108M214 84V108M255 84V108M296 84V108" stroke="#ab8580" strokeWidth="6"/>
  <Carriage x={103}/><Carriage x={163}/><Carriage x={223} engine/>
  <path fill="var(--meadow)" d="M0 103Q58 74 135 96T291 87T410 75V108H0Z"/>
  {[[77,96,28],[95,98,42],[115,102,22],[316,94,35],[334,91,56],[355,97,43],[394,91,53]].map(([x,y,h])=><Pine key={x} x={x} y={y} h={h}/>)}
  <path fill="var(--hill-light)" d="M0 106Q34 89 112 103T291 99T410 90V108H0Z"/>
 </svg>
}
