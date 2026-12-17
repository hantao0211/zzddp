type Code = {id:string;answers:boolean};
type Reader = (pixels:ImageData)=>Promise<Code|undefined>;

// Let the file picker dismiss and the selection count paint before decoding.
function paint(){
  return new Promise<void>(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
}

function createReader(){
  let worker:Worker|undefined;
  try{
    worker=new Worker(new URL("../services/practice-scan.worker.ts",import.meta.url));
  }catch{/* Some embedded browsers don't support workers. */}
  const close=()=>{worker?.terminate();worker=undefined;};
  const read:Reader=async pixels=>{
    const active=worker;
    if(active){
      try{
        return await new Promise<Code|undefined>((resolve,reject)=>{
          const timer=setTimeout(reject,10000);
          active.onmessage=event=>{clearTimeout(timer);resolve(event.data??undefined);};
          active.onerror=active.onmessageerror=()=>{clearTimeout(timer);reject();};
          // Keep a fallback copy in case the worker script is blocked.
          active.postMessage(pixels);
        });
      }catch{close();}
    }
    await paint();
    const {readCode}=await import("@/services/practice-scan");
    return readCode(pixels.data,pixels.width,pixels.height);
  };
  return {read,close};
}

async function jpeg(canvas:HTMLCanvasElement,quality:number){
  const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(
    value=>value?resolve(value):reject(Error("照片压缩失败，请重新选择。")),"image/jpeg",quality
  ));
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(Error("照片读取失败，请重新选择。"));
    reader.onload=()=>resolve(String(reader.result).split(",")[1]);
    reader.readAsDataURL(blob);
  });
}

async function openPhoto(file:File){
  try{return await createImageBitmap(file);}
  catch{
    const image=new Image(),url=URL.createObjectURL(file);
    try{image.src=url;await image.decode();return image;}
    catch{throw Error("未能读取这张照片，请重新选择或拍照。");}
    finally{URL.revokeObjectURL(url);}
  }
}

export async function preparePracticePhoto(file:File,codes?:Code[],read?:Reader){
  if(!file.type.startsWith("image/")||file.size>20*1024*1024)throw Error("请选择20MB以内的清晰答卷照片。");
  const bitmap=await openPhoto(file),canvas=document.createElement("canvas");
  try{
    const scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height));
    const w=canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    const h=canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const context=canvas.getContext("2d",{willReadFrequently:true});
    if(!context)throw Error("这张照片暂时无法读取。");
    context.fillStyle="#fff";context.fillRect(0,0,w,h);context.drawImage(bitmap,0,0,w,h);
    if(codes){
      const local=read?undefined:createReader();
      const decode=read??local!.read;
      try{
        const side=Math.max(1,Math.floor(Math.min(w,h)*0.47));
        const before=codes.length;
        // Check all corners, including rotated answer keys or mixed sheets.
        for(const x of [w-side,0])for(const y of [0,h-side]){
          const code=await decode(context.getImageData(x,y,side,side));
          if(code)codes.push(code);
        }
        if(codes.length===before){
          const code=await decode(context.getImageData(0,0,w,h));
          if(code)codes.push(code);
        }
      }finally{local?.close();}
    }
    let image=await jpeg(canvas,.85);
    if(image.length>2650000)image=await jpeg(canvas,.72);
    if(image.length>2650000)throw Error("照片仍偏大，请裁剪到完整答卷页面。");
    return {name:file.name,image};
  }finally{
    if("close" in bitmap)bitmap.close();
    canvas.width=canvas.height=0;
  }
}

export async function matchPracticePages(files:File[],selected?:string,progress?:(page:number)=>void){
  if(!files.length||files.length>3)throw Error("一次请选择1–3张完整答卷。");
  const photos=[],codes:Code[]=[];
  const reader=createReader();
  try{
    for(const [i,file] of files.entries()){
      progress?.(i+1);
      await paint();
      photos.push(await preparePracticePhoto(file,codes,reader.read));
    }
  }finally{reader.close();}
  if(codes.some(c=>c.answers))throw Error("照片中有参考答案，请只提交孩子的答卷。");
  const ids=new Set(codes.map(c=>c.id));
  if(ids.size>1)throw Error("识别到多份题单，请分开提交。");
  const id=codes[0]?.id;
  if(selected&&id&&id!==selected)throw Error("照片卷号与所选题单不一致，请返回用拍照识别题单。");
  return {photos,id};
}
