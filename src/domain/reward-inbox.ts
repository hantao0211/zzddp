import type {RecapPeriod} from "./growth-recap";
export type RewardDestination={id:string;kind:"reading"|"practice"|"book";title:string;points:number;period?:RecapPeriod;day?:string;bookId?:string;status:"claimable"|"needsReview"};
export type RewardInbox={count:number;points:number;items:RewardDestination[]};
