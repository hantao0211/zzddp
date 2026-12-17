import styles from "./journal-pin.module.css";

export function JournalPin({count,open,show}:{count:number;open:boolean;show:()=>void}){
 return <button type="button" className={styles.pin} aria-label={"打开日常手记"+(count?"，"+count+" 条日志":"")}
   title="日常手记" aria-haspopup="dialog" aria-expanded={open} onClick={show}>
  <svg viewBox="0 0 84 90" aria-hidden="true" focusable="false">
   <g transform="rotate(-7 43 41)">
    {/* A cloth cover, ribbon and the edges of the pages. */}
    <rect x="11" y="15" width="63" height="66" rx="6" fill="#ae5363"/>
    <rect x="12" y="14" width="61" height="64" rx="5" fill="#e49898"/>
    <path d="M54 74h10v13l-5-3-5 3Z" fill="#578475"/>
    <rect x="14" y="14" width="57" height="62" rx="4" fill="#ffe9ca" stroke="#d8a889"/>
    <path d="M15 13h52q3 0 3 4v46L60 73H15Z" fill="#fff8e6" stroke="#d8b191" strokeWidth="1.1"/>
    <path d="M22 17v54" stroke="#e8a7a0" strokeWidth="1.2"/>
    <path d="M24 26h42M24 46h42M24 66h36" stroke="#bcd3ce" strokeWidth="1.15"/>
    <path d="M60 73V63h10Z" fill="#efcf9f"/>
    {[22,33,44,55,66].map(y=><g key={y}>
     <circle cx="17" cy={y} r="2.5" fill="#925863"/>
     <path d={"M17 "+y+"q-12 -4 -12 1q0 3 5 3"} stroke="#80575b" strokeWidth="3.2" strokeLinecap="round" fill="none"/>
     <path d={"M16 "+(y-1)+"q-9 -3 -10 0"} stroke="#e2b49a" strokeWidth="1.3" strokeLinecap="round" fill="none"/>
    </g>)}
    <g fill="#653c42" fontSize="18.5" fontWeight="750" textAnchor="middle" letterSpacing="1">
     <text x="45" y="43">日常</text>
     <text x="45" y="63">手记</text>
    </g>
    <path d="M62 20q3-5 5-1q2 3-5 6q-7-4-5-6q2-3 5 1Z" fill="#d9677c"/>
   </g>
   {/* The pin stays fixed while the book tilts. */}
   <ellipse cx="44" cy="19" rx="10" ry="4.5" fill="#8d4835" opacity=".2"/>
   <path d="m44 13-6 8" stroke="#785051" strokeWidth="2.2" strokeLinecap="round"/>
   <circle cx="44" cy="12" r="8.2" fill="#a13f51"/>
   <circle cx="44" cy="10" r="7.6" fill="#e6616c"/>
   <ellipse cx="41.6" cy="7.3" rx="3.2" ry="1.9" fill="#ffb8a7" transform="rotate(-30 42 7)"/>
  </svg>
  {count>0&&<span aria-hidden="true">{count>99?"99+":count}</span>}
 </button>
}
