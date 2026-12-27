import type {Redemption} from "./reading";

export type RedemptionReceipt={
 title:string;
 appliedAt:string;
 status:Redemption["status"];
 refundedAt?:string;
 refundedPoints?:number;
 duplicateCorrection?:boolean;
 timerState?:import("./reward-timer").RewardTimerView["state"];
 finishedAt?:string;
 finishedByParent?:boolean;
};
export type LedgerEntry={id:string;date:string;points:number;label:string;kind:string;createdAt?:string;receipt?:RedemptionReceipt};
export type ReadingLedgerPage={items:LedgerEntry[];page:number;pageSize:number;pages:number;total:number;anchor:number};
