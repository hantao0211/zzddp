// The selected calendar day already uses Beijing dates. School holidays are independent.
export function gardenSeason(day:string){
 const month=Number(day.slice(5,7));
 if(month>=3&&month<=5)return "spring";
 if(month>=6&&month<=8)return "summer";
 if(month>=9&&month<=11)return "autumn";
 return "winter";
}
export type GardenSeason=ReturnType<typeof gardenSeason>;
export const gardenNotes={
 spring:"花瓣轻轻落，小芽冒出头。",
 summer:"海风吹过来，浪花挠脚丫。",
 autumn:"捡一片秋叶，夹进书里吧。",
 winter:"雪花轻轻落，小步慢慢走。"
};
