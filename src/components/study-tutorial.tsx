"use client";
import {useEffect,useRef,useState} from "react";
import {ChevronLeft,ChevronRight,Download,HelpCircle,X} from "lucide-react";
export type TutorialTopic="home"|"reading"|"growth"|"assistant"|"practice"|"materials"|"mall"|"room";
export const tutorials:Record<TutorialTopic,{name:string;pages:{title:string;text:string}[]}>= {
 room:{name:"托班小练习",pages:[
  {title:"申请与打印",text:"先在「我的题单」找待交卷的练习。需要新题时，点「申请题单」，选科目并确认。出题成功用 1 份额度，不够时可向家长申请追加。展开题单，点「预览打印」或「下载题单 PDF」，重复打印不扣额度。"},
  {title:"拍照与批改",text:"点「拍照交卷」，拍全首页右上角的二维码和所有作答页，一次选 1–3 张。也可以在对应题单点「上传答卷」。核对卷号后提交，批改完成后查看原卷。参考答案和上传功能由家长授权。想先试一次，可用「测试练习」，不扣额度、不发小脚步。"}
 ]},
 mall:{name:"商城",pages:[{title:"看看小小期待",text:"逛逛奖励卡片，点开查看价格、次数、申请和使用期限。固定奖励用小脚步，购物卡填写实际金额；想兑换时再申请。"},{title:"把约定说清楚",text:"等家长确认，在期限内使用。家长可以说明原因后更正价格或期限；已经兑换的奖励仍保留当时约定。"}]},
 practice:{name:"小练习",pages:[{title:"先在纸上试一试",text:"选择主课，下载或打印题单，认真作答。只使用课内错题，课外和待分类的题分开保留。"},{title:"看见自己的进步",text:"拍完整答卷，查看逐题结果，下次再测。首份和后续每份按页面显示的规则奖励。课业和托班三科共享每日上限，不要求全部答对。"}]},
 materials:{name:"课程资料",pages:[{title:"先整理正在学的内容",text:"确认年级和学期，添加教材或练习册，再上传原件。先补版本、目录和当前单元，不必一次上传全书。"},{title:"课内课外分清楚",text:"标明归属，选择需要整理的页，核对原页来源。PDF每次最多整理8页，只使用已经整理的内容。"}]},
 home:{name:"课业",pages:[{title:"认识今天的任务",text:"拍备忘录，核对清单，识别有误可修改。复习、背诵等非书面作业，做完后可手动确认。"},{title:"上传与检查",text:"从对应作业上传，查看状态，再打开详情。遇到疑问，先看对应照片和具体原因，再决定是否补充。"}]},
 reading:{name:"阅读",pages:[{title:"开始阅读",text:"添加书籍，接着上次结束页的下一页开始。可以计时，也能直接填写页码和时长。"},{title:"留下自己的想法",text:"用自己的话说一说，保存阅读打卡，再和小步聊聊。可以打字或语音，章节、感想和照片选填。"}]},
 growth:{name:"成长",pages:[{title:"每一步都算数",text:"记录实际完成的活动，等家长确认后小脚步到账。家务每天合计一次，羽毛球课和英语线上课每周各一次。"},{title:"把约定说清楚",text:"小脚步可以去独立的商城兑换心愿。先看价格、次数和期限；家长更正需要说明原因，已兑换奖励保留原约定。"}]},
 assistant:{name:"小步",pages:[{title:"有问题就来问",text:"可以打字、语音或选图，一起找思路。对话附图最多三张。"},{title:"看清依据再确认",text:"结合对应作业提问，看清解释，需要时确认修改。聊天附图用于问答；作业归档请用“交作业”。"}]}
};
export function TutorialButton({topic}:{topic:TutorialTopic}){const [open,setOpen]=useState(false);return <><button type="button" className="icon-button study-help" aria-label={`${tutorials[topic].name}使用教程`} title="使用教程" onClick={()=>setOpen(true)}><HelpCircle size={21}/></button>{open&&<StudyTutorial topic={topic} close={()=>setOpen(false)}/>}</>;}
export function StudyTutorial({topic,close}:{topic:TutorialTopic;close:()=>void}){
 const ref=useRef<HTMLDialogElement>(null),body=useRef<HTMLDivElement>(null),touch=useRef<{x:number;y:number}|null>(null),[page,setPage]=useState(0);
 const guide=tutorials[topic],current=guide.pages[page],name=`${topic}-${page+1}`;
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null;ref.current?.showModal();return()=>{ref.current?.close();previous?.focus({preventScroll:true});};},[]);
 function flip(next:number){const value=Math.max(0,Math.min(guide.pages.length-1,next));if(value===page)return;setPage(value);body.current?.scrollTo({top:0});}
 return <dialog ref={ref} className="study-tutorial" aria-labelledby={`tutorial-title-${topic}`} onCancel={e=>{e.preventDefault();e.stopPropagation();close();}} onKeyDown={e=>{if(e.key==="ArrowRight"||e.key==="ArrowLeft"){e.preventDefault();flip(page+(e.key==="ArrowRight"?1:-1));}}}>
 <header><h2 id={`tutorial-title-${topic}`}>{guide.name}{topic==="room"?"教程":"小教程"}</h2><button className="icon-button" aria-label="关闭教程" onClick={close}><X/></button></header>
 <div ref={body} className="study-tutorial-body" onTouchStart={e=>{touch.current=e.touches.length===1?{x:e.touches[0].clientX,y:e.touches[0].clientY}:null;}} onTouchEnd={e=>{const start=touch.current;touch.current=null;if(!start||!e.changedTouches.length)return;const dx=e.changedTouches[0].clientX-start.x,dy=e.changedTouches[0].clientY-start.y;if(Math.abs(dx)>60&&Math.abs(dx)>Math.abs(dy)*1.5)flip(page+(dx<0?1:-1));}}>
 <TutorialPage key={name} name={name} current={current} next={page+1<guide.pages.length?topic+"-"+(page+2):undefined}/>
 </div><footer><button className="button secondary" disabled={page===0} onClick={()=>flip(page-1)}><ChevronLeft size={18}/>上一页</button><span role="status" aria-live="polite">{page+1} / {guide.pages.length}</span><button className="button secondary" disabled={page===guide.pages.length-1} onClick={()=>flip(page+1)}>下一页<ChevronRight size={18}/></button></footer><p className="tutorial-swipe-hint">左右滑动也能翻页</p>
 </dialog>;
}

// Each page owns its load state so a late failure cannot affect a different page.
function TutorialPage({name,current,next}:{name:string;current:{title:string;text:string};next?:string}){
 const [local,setLocal]=useState(false),[loaded,setLoaded]=useState(false),[failed,setFailed]=useState(false);
 const [retry,setRetry]=useState(0),[saving,setSaving]=useState(false);
 const root=local?"/tutorials/":"/assistant-api/tutorials/";
 const src=root+name+".webp"+(retry?"?retry="+retry:"");
 useEffect(()=>{
  if(loaded||local)return;
  const timer=window.setTimeout(()=>setLocal(true),3500);
  return ()=>window.clearTimeout(timer);
 },[local,loaded]);
 useEffect(()=>{
  if(!loaded||local||!next)return;
  const image=new Image();
  image.referrerPolicy="no-referrer";
  image.fetchPriority="low";
  image.src="/assistant-api/tutorials/"+next+".webp";
 },[loaded,local,next]);
 return <figure>
  <div className="tutorial-art">
   {!loaded&&!failed&&<p role="status">正在打开这一页…</p>}
   <img key={src} src={src} referrerPolicy="no-referrer" alt={current.title+"："+current.text}
    decoding="async" onLoad={()=>setLoaded(true)} onError={()=>local?setFailed(true):setLocal(true)} hidden={failed}/>
   {failed&&<p role="alert">图片暂未打开，下面也可以阅读步骤。<button type="button" className="button primary compact" onClick={()=>{setFailed(false);setRetry(v=>v+1);}}>重新加载图片</button></p>}
  </div>
  <figcaption>
   <strong>{current.title}</strong><p>{current.text}</p>
   <a href={root+name+".png"} download referrerPolicy="no-referrer" onClick={()=>setSaving(true)}><Download size={16}/>保存这一页图片</a>
   {saving&&!local&&<p>未能保存？<a href={"/tutorials/"+name+".png"} download>从原站下载</a></p>}
  </figcaption>
 </figure>;
}
