import type { PracticeSubject, PracticeAnswer, PracticePart } from "./practice";

export const roomRoot = "/assistant-api/learning/room/";
export const sheetCode = (id: string) => id.slice(0, 8).toUpperCase();
export type RoomAccess = {
  id: string;
  name: string;
  starts: string;
  ends: string;
  subjects: PracticeSubject[];
  answers: boolean;
  upload: boolean;
  total: number;
  available: number;
  reserved: number;
  pending: "password" | "quota" | null;
};
export type RoomSheet = {
  expiresOn?: string;
  shared?: boolean;
  photoVersion?: number;
  firstBlank?: string;
  firstReview?: string;
  hasUncertain?: boolean;
  id: string;
  subject: PracticeSubject;
  date: string;
  title: string;
  state: "expired" | "preparing" | "failed" | "ready" | "submitted" | "review" | "gradingFailed" | "done";
};
export type RoomTrial = RoomSheet & {
  needsOriginal?:boolean;
  results?:{question:string;studentAnswer:string;verdict:PracticeAnswer["verdict"];answer?:string;explanation?:string}[];
};
export type RoomPaperView={
  // Legacy clients and demo sheets use inline JPEGs. Formal sheet previews load by page.
  photos:{id:string;image?:string}[];
  answers:(Pick<PracticeAnswer,"questionId"|"verdict"|"mark"> & {
    parts?: Pick<PracticePart,"sub"|"blank"|"verdict"|"mark">[];
  })[];
};
export type PracticeRates = Pick<import("./reward-settings").PracticeRewardRules,"firstPoints"|"laterPoints"|"dailyPoints">;
export function practiceRates({firstPoints,laterPoints,dailyPoints}:PracticeRates):PracticeRates{
  return {firstPoints,laterPoints,dailyPoints};
}
export type TeacherRoom = RoomAccess & { offer?:PracticeOffer; dailyPoints?:number; rewardRules?:PracticeRates; sheets: RoomSheet[]; revision: number; trial?:RoomTrial };
export type RoomAdmin = {
  requests: {id:string;room:string;kind:"password"|"quota";created:string}[];
  today: string;
  rooms: (TeacherRoom & { invite: string; revoked: boolean; canRevealPassword: boolean })[];
  family: RoomSheet[];
};

// Keep the teacher view, print preview and downloaded worksheet in sync.
export function practiceRateLabel(rules:PracticeRates){
  const {dailyPoints,firstPoints,laterPoints}=rules;
  if(!dailyPoints||(!firstPoints&&!laterPoints))return "小练习基础奖励已关闭";
  return `首份 +${Math.min(firstPoints,dailyPoints)}，之后每份 +${Math.min(laterPoints,dailyPoints)}，每天最多 ${dailyPoints} 个基础小脚步`;
}
export function practiceRewardNote(rules?:PracticeRates){
  if(!rules)return "托班与课业「15分钟小练习」共享每日小脚步上限。";
  return practiceRateLabel(rules)+"。托班与课业「15分钟小练习」三科共享，完成并交卷后结算。";
}

export type PracticeOffer={day:string;points:number;boosted:boolean};
export function practiceOfferText({points,boosted}:PracticeOffer){
  return points>0?"现在完成，可得 "+points+" 个小脚步"+(boosted?"（含加速）":""):"现在完成，不加小脚步，仍记录完成";
}
export function printedPracticeOffer(offer:PracticeOffer){
  return offer.day+" 打印时预计 "+offer.points+" 个小脚步"+(offer.boosted?"（含加速）":"")+"，以交卷时的奖励资格为准。";
}
