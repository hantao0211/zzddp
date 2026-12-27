import {z} from "zod";

export const ReadingRepairRulesSchema=z.object({enabled:z.boolean(),monthlyCount:z.number().int().min(1).max(12),countRewards:z.boolean()}).strict();
export type ReadingRepairRules=z.infer<typeof ReadingRepairRulesSchema>;
export type ReadingRepairCard={id:string;month:string;expiresAt:string;usedOn:string|null;usedAt:string|null;countRewards:boolean};
export type PracticeRepairCard=Omit<ReadingRepairCard,"countRewards">;
export type WalletCardType={key:string;kind:"boost"|"reading_repair"|"practice_repair"|"season_repair";title:string;description:string;source:string;available:number;hours?:number;cardId?:string;expiresAt?:string;enabled:boolean};
export type RepairPreview={missedDate:string;previousDays:number;reading?:{logId:string;title:string;minutes:number}};
export type CardWalletState={repairPreview?:RepairPreview;serverNow:string;types:WalletCardType[];repairRules:ReadingRepairRules|null;repairCards:ReadingRepairCard[];repairDays:string[];practiceRepairCards?:PracticeRepairCard[];practiceRepairDays?:string[];seasonRepairDays?:string[]};
