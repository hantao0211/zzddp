import test from "node:test";
import assert from "node:assert/strict";
import {travelCaption,travelShareData} from "../src/domain/travel-share";
import {posterLines,posterPhotos} from "../src/components/trip-poster";

test("Moments preserves Chinese paragraphs and wraps without splitting emoji",()=>{
 const measure=(s:string)=>[...s].length;
 assert.deepEqual(posterLines("去看雪\r\n\r\n真开心！",measure,3),["去看雪","","真开心","！"]);
 assert.deepEqual(posterLines("一起👩‍👧去",measure,3),["一起","👩‍👧","去"]);
 const long="雪".repeat(1500);
 assert.equal(posterLines(long,measure,20).join(""),long);
});

test("Moments keeps all frames in reading order and at their original ratio",()=>{
 for(const ratios of [[.75],[.6,.8],[1.5,1.8],[.8,1.3,.5]]){
  const frames=posterPhotos(ratios);
  assert.equal(frames.length,ratios.length);
  frames.forEach(({x,y,w,h},i)=>{
   assert.ok(Math.abs(w/h-ratios[i])<.0001);
   assert.ok(x>=47&&x+w<=1033&&y>=48);
   const prev=frames[i-1];
   if(prev)assert.ok(y>=prev.y+prev.h||y===prev.y&&x>=prev.x+prev.w);
  });
 }
});

test("only the saved title and actual journal body appear in the caption",()=>{
 const entry={title:" 初雪 ",text:" 走到山脚。\n雪停了！ ",location:"私有地点",photos:["privateId"],createdAt:"private time"};
 assert.equal(travelCaption(entry),"初雪\n\n走到山脚。\n雪停了！");
 assert.equal(travelCaption({text:"第一行\n第二行"}),"第一行\n第二行");
 assert.equal(travelCaption({text:""}),"");
});

test("keep all selected pictures in order, fall back to photos only when needed",()=>{
 const files=[1,2,3].map(n=>new File(["image"],n+".jpg",{type:"image/jpeg"}));
 assert.deepEqual(travelShareData("文字",files,()=>true),{text:"文字",files});
 assert.deepEqual(travelShareData("文字",files,d=>!d.text),{files});
 assert.deepEqual(travelShareData("",files,()=>true),{files});
 assert.deepEqual(travelShareData("文字",[],()=>true),{text:"文字"});
 assert.equal(travelShareData("",[],()=>true),undefined);
 assert.equal(travelShareData("文字",files,d=>!d.files),undefined);
});
