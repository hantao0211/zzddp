const width=1080, inset=48, gap=14, inner=width-inset*2;

// Wrap on graphemes so that emoji and combining marks stay together.
export function posterLines(text:string,measure:(s:string)=>number,limit:number){
 const segmenter=typeof Intl.Segmenter==="function"?new Intl.Segmenter("zh",{granularity:"grapheme"}):null;
 const lines:string[]=[];
 for(const paragraph of text.replace(/\r\n?/g,"\n").replace(/\n{3,}/g,"\n\n").split("\n")){
  let line="";
  const glyphs=segmenter?Array.from(segmenter.segment(paragraph),part=>part.segment):Array.from(paragraph);
  for(const glyph of glyphs){
   if(line&&measure(line+glyph)>limit){lines.push(line);line=""}
   line+=glyph;
  }
  lines.push(line);
 }
 return lines;
}

// Preserve the complete frame of each photo and the order chosen by the writer.
export function posterPhotos(aspects:number[]){
 const rows=aspects.length===3?[[0],[1,2]]:
  aspects.length===2&&aspects.every(r=>r>1.2)?[[0],[1]]:[aspects.map((_,i)=>i)];
 let y=inset;
 return rows.flatMap(row=>{
  const sum=row.reduce((n,i)=>n+aspects[i],0);
  const h=Math.min(1240,(inner-gap*(row.length-1))/sum);
  let x=(width-h*sum-gap*(row.length-1))/2;
  const rects=row.map(i=>{
   const w=h*aspects[i],rect={x,y,w,h};
   x+=w+gap;
   return rect;
  });
  y+=h+gap;
  return rects;
 });
}

export async function tripPoster(images:HTMLImageElement[],title:string,body:string){
 await Promise.all(images.map(img=>img.decode()));
 const canvas=document.createElement("canvas");
 const ctx=canvas.getContext("2d");
 if(!ctx)throw Error();
 try{
  const photos=posterPhotos(images.map(img=>img.naturalWidth/img.naturalHeight));
  const last=photos.at(-1);
  let y=last?last.y+last.h:inset;
  const paragraphs=[];
  for(const [text,style,leading,color] of [
   [title,'bold 54px "PingFang SC", sans-serif',76,"#342831"],
   [body,'42px "PingFang SC", sans-serif',66,"#4d4146"]
  ] as const){
   if(!text)continue;
   ctx.font=style;
   const lines=posterLines(text,s=>ctx.measureText(s).width,inner);
   y+=paragraphs.length?16:last?36:0;
   paragraphs.push({y,style,leading,color,lines});
   y+=lines.length*leading;
  }
  const height=Math.ceil(y+inset);
  // Bound both dimensions even for journals with hundreds of manual line breaks.
  const scale=Math.min(1,8000/height);
  canvas.width=Math.ceil(width*scale);
  canvas.height=Math.ceil(height*scale);
  ctx.scale(scale,scale);
  ctx.fillStyle="#fffaf5";
  ctx.fillRect(0,0,canvas.width/scale,canvas.height/scale);
  photos.forEach(({x,y,w,h},i)=>ctx.drawImage(images[i],x,y,w,h));
  ctx.textBaseline="middle";
  for(const p of paragraphs){
   ctx.font=p.style;
   ctx.fillStyle=p.color;
   p.lines.forEach((line,i)=>ctx.fillText(line,inset,p.y+(i+.5)*p.leading,inner));
  }
  const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",.94));
  if(!blob)throw Error();
  return new File([blob],"travel-story.jpg",{type:"image/jpeg",lastModified:0});
 }finally{canvas.width=canvas.height=0}
}
