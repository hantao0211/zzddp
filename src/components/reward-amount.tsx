import {Footprints} from "lucide-react";
import styles from "./reward-amount.module.css";
/** A saved or promised reward amount. Rendering never applies a boost multiplier. */
export function RewardAmount({value,signed=true}:{value:number;signed?:boolean}){
 return <span className={styles.amount} data-reward-amount><Footprints size={16} aria-hidden="true"/><span>{signed&&value>0?"+":""}{value} 个小脚步</span></span>;
}
