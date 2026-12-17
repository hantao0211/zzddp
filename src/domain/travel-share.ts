import type {TravelEntry} from "./season-travel";

// Whitelist what leaves the journal. Never attach the trip, photo URLs or location fields.
export function travelCaption(entry:Pick<TravelEntry,"title"|"text">){
 return [entry.title?.trim(),entry.text.trim()].filter(Boolean).join("\n\n");
}

export function travelShareData(text:string,files:File[],canShare:(data:ShareData)=>boolean){
 const data:ShareData={};
 if(text)data.text=text;
 if(files.length)data.files=files;
 if(!text&&!files.length)return;
 if(canShare(data))return data;
 if(text&&files.length&&canShare({files}))return {files};
}
