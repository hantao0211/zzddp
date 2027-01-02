// Resolve a letter plus wording only when the printed choices prove the
// pairing. Keep the raw passes intact for the original-paper comparison.
export function printedChoice(stem:string, sub:number, reference:string) {
  const text=stem.normalize("NFKC");
  const parts=[...text.matchAll(/\((\d{1,2})\)/gu)];
  let body=text;
  if(sub && parts.length){
    if(!parts.every((part,i)=>Number(part[1])===i+1) || !parts[sub-1])return;
    body=text.slice(parts[sub-1].index!+parts[sub-1][0].length,parts[sub]?.index);
  }
  const labels=[...body.matchAll(/(?:^|[\s(])([A-H])[.、:]\s*/gu)];
  if(labels.length<2 || !labels.every((label,i)=>label[1]===String.fromCharCode(65+i)))return;
  const clean=(value:string)=>value.trim().replace(/\s+/gu," ");
  const wrapped=labels[0][0].startsWith("(");
  const choices=new Map(labels.map((label,i)=>{
    const option=body.slice(label.index!+label[0].length,labels[i+1]?.index);
    return [label[1],clean(wrapped && i===labels.length-1?option.replace(/\)\s*$/u,""):option)];
  }));
  if([...choices.values()].some(v=>!v) || new Set(choices.values()).size!==choices.size)return;
  function resolve(value:string){
    const match=/^([A-H])(?:[.、:]\s*(.*)|\s*\((.+)\))?$/u.exec(clean(value.normalize("NFKC")));
    if(!match || !choices.has(match[1]))return;
    const wording=match[2]??match[3];
    if(wording && clean(wording)!==choices.get(match[1]))return;
    return match[1];
  }
  const key=resolve(reference);
  if(key)return {key,resolve};
}
