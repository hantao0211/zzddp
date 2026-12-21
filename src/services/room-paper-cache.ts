import type {RoomPaperView,RoomSheet,TeacherRoom} from "../domain/practice-room";

const maxPhotos=10;
const maxBytes=20*1024*1024;
const lifetime=5*60*1000;

export function originalKey(room:TeacherRoom,sheet:RoomSheet){
  return [room.id,room.revision,sheet.id,sheet.photoVersion,sheet.state].join(":");
}

type Entry={paper:RoomPaperView;bytes:number;until:number};

// Owned by the open teacher page only. Never persist uploaded photos on a shared device.
export class RoomPaperCache{
  private entries=new Map<string,Entry>();
  private pending=new Map<string,Promise<RoomPaperView>>();
  clear(){
    this.entries.clear();
    this.pending.clear();
  }
  sync(room:TeacherRoom){
    if(!room.upload){this.clear();return;}
    const sheets=room.trial?[...room.sheets,room.trial]:room.sheets;
    const allowed=new Set(sheets.filter(s=>s.photoVersion).map(s=>originalKey(room,s)));
    const now=Date.now();
    for(const [key,entry] of this.entries)if(!allowed.has(key)||entry.until<=now)this.entries.delete(key);
    for(const key of this.pending.keys())if(!allowed.has(key))this.pending.delete(key);
  }
  async read(key:string,load:()=>Promise<RoomPaperView>){
    const cached=this.entries.get(key);
    if(cached){
      this.entries.delete(key);
      if(cached.until>Date.now()){
        this.entries.set(key,cached);
        return cached.paper;
      }
    }
    const existing=this.pending.get(key);
    if(existing)return existing;
    const request=load();
    this.pending.set(key,request);
    try{
      const paper=await request;
      // A late response after logout, revocation or a new submission cannot restore a discarded entry.
      if(this.pending.get(key)!==request)return paper;
      let count=paper.photos.length;
      // Conservative upper bound for the encoded photo strings, not decoded image buffers.
      const bytes=paper.photos.reduce((sum,p)=>sum+2*(p.image?.length??0),0);
      if(!count||count>maxPhotos||bytes>maxBytes)return paper;
      let total=bytes;
      for(const entry of this.entries.values()){count+=entry.paper.photos.length;total+=entry.bytes;}
      for(const [old,entry] of this.entries){
        if(count<=maxPhotos&&total<=maxBytes)break;
        this.entries.delete(old);
        count-=entry.paper.photos.length;
        total-=entry.bytes;
      }
      this.entries.set(key,{paper,bytes,until:Date.now()+lifetime});
      return paper;
    }finally{
      if(this.pending.get(key)===request)this.pending.delete(key);
    }
  }
}
