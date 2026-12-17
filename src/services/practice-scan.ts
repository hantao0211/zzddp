import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource, DecodeHintType } from "@zxing/library";
import { parsePaperCode } from "@/domain/practice-code";

export function readCode(pixels:Uint8ClampedArray,w:number,h:number){
  const gray=new Uint8ClampedArray(w*h);
  for(let i=0;i<gray.length;i++)gray[i]=(pixels[4*i]+2*pixels[4*i+1]+pixels[4*i+2])>>2;
  try{
    const image=new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(gray,w,h)));
    return parsePaperCode(new QRCodeReader().decode(image,new Map([[DecodeHintType.TRY_HARDER,true]])).getText());
  }catch{return undefined;}
}
