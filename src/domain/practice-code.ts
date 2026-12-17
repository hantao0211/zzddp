import { BarcodeFormat, EncodeHintType, QRCodeWriter } from "@zxing/library";

// A permanent worksheet ID, never a credential. Answer sheets deliberately
// carry a different prefix so they cannot be submitted by mistake.
export function paperMark(id:string,answers=false){
  const value=(answers?"XB-A:":"XB-P:")+id.toUpperCase();
  const bits=new QRCodeWriter().encode(value,BarcodeFormat.QR_CODE,0,0,new Map([[EncodeHintType.ERROR_CORRECTION,"M"]]));
  const n=bits.getWidth();
  let d="";
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(bits.get(x,y))d+="M"+x+" "+y+"h1v1h-1z";
  return {n,d};
}
export function parsePaperCode(value:string){
  const m=/^XB-([PA]):([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.exec(value);
  if(!m)return;
  return {id:m[2].toLowerCase(),answers:m[1].toUpperCase()==="A"};
}
