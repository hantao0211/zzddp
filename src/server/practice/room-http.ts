import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { isParent, type Viewer } from "../../domain/accounts";
import { roomRoot, sheetCode } from "../../domain/practice-room";
import { HomeworkError } from "../homework/store";
import type { PracticeRooms } from "./rooms";
import { practiceRewardRules } from "../reading/reward-settings";
import { practiceDocument } from "./document";
import { renderPracticePdf } from "./pdf";
import { sendPrivatePhoto } from "../private-photo";
import { studyPreview } from "../trip-preview-cache";

const cookie="__Secure-xb-room";
export async function handleRoom(rooms:PracticeRooms,req:IncomingMessage,res:ServerResponse,viewer:Viewer|null,
  read:(max:number)=>Promise<unknown>,send:(value:unknown)=>void){
  const url=new URL(req.url!,"https://localhost");
  const path=url.pathname.slice(roomRoot.length);
  const post=req.method==="POST";
  const ip=String(req.headers["x-real-ip"]||req.socket.remoteAddress);
  const session=req.headers.cookie?.split(";").map(c=>c.trim()).find(c=>c.startsWith(cookie+"="))?.slice(cookie.length+1)??"";
  const setSession=(value:string,age:number)=>res.setHeader("Set-Cookie",
    cookie+"="+value+"; Path="+roomRoot+"; Secure; HttpOnly; SameSite=Strict; Max-Age="+age);
  try {
    if(!post&&req.method!=="GET")throw new HomeworkError(405,"请求方式有误。");
    if(!post&&path==="pending"){
      if(!viewer||!isParent(viewer))throw new HomeworkError(403,"请使用家长账号。");
      return send({count:rooms.pendingCount(viewer)});
    }
    if(post&&path==="quick-link"){
      if(!viewer||!isParent(viewer))throw new HomeworkError(403,"请家长登录后管理托班。");
      return send(rooms.quickLink(viewer,await read(256)));
    }
    if(path==="manage"){
      if(!isParent(viewer)||!viewer)throw new HomeworkError(403,"请家长登录后管理托班。");
      const change=post?await rooms.manage(viewer,await read(4096)):null;
      return send({data:rooms.admin(viewer),change});
    }
    if(post&&path==="login"){
      const result=await rooms.login(await read(512),ip);
      setSession(result.session,Math.floor((result.expires-rooms.now)/1000));
      return send(result.room);
    }
    if(post&&path==="password"){
      rooms.request("password",z.object({invite:z.string()}).parse(await read(512)).invite,ip);
      return send({ok:true});
    }
    if(post&&path==="logout"){rooms.logout(session);setSession("",0);return send({ok:true});}
    const grant=rooms.identity(session);
    const expected=req.headers["x-practice-room"];
    if(expected&&expected!==grant.id)throw new HomeworkError(401,"请重新打开此托班的授权链接。");
    if(!post&&path==="state")return send({...rooms.state(grant),trial:rooms.trials.view(grant)});
    if(post&&path==="trial")return send(rooms.trials.open(grant));
    if(!post&&path==="recommend")return send(rooms.recommend(session));
    if(post&&path==="quota"){rooms.request("quota",session,ip);return send({ok:true});}
    if(post&&path==="generate")return send({id:rooms.generate(session,await read(1024))});
    const m=path.match(/^items\/([a-f0-9-]{36})\/(document|submit|original|restore|lesson)$/);
    if(m&&post&&m[2]==="lesson"){
      const {id}=z.object({id:z.string().min(1).max(60)}).strict().parse(await read(512));
      const sheet=rooms.document(session,m[1],true);
      if(sheet.trial||!rooms.lessons)throw new HomeworkError(404,"没有这道正式练习。");
      res.setHeader("Cache-Control","private, no-store");
      const result=await rooms.lessons.get({source:"practice",sheet:sheet.id,id},true);
      rooms.document(session,m[1],true);
      return send(result);
    }
    if(m&&!post&&m[2]==="original"){
      res.setHeader("Cache-Control","private, no-store");
      const version=z.coerce.number().int().positive().parse(url.searchParams.get("v"));
      if(url.searchParams.has("photo")){
        const id=z.string().uuid().parse(url.searchParams.get("photo"));
        // Recheck the active grant, submission actor and current photo set even on an OSS hit.
        const bytes=rooms.originalPage(session,m[1],version,id);
        const size=url.searchParams.get("size")==="screen"?"screen":null;
        return await sendPrivatePhoto(req,res,{mime:"image/jpeg",bytes},size,
          size?studyPreview(rooms.db,url,"practice",id):undefined,true);
      }
      return send(rooms.original(session,m[1],version,url.searchParams.get("view")==="pages"));
    }
    if(m&&post&&m[2]==="restore"){
      rooms.allowSubmit(session,m[1]);
      rooms.restore(session,m[1],await read(8_500_000));
      return send({ok:true});
    }
    if(m&&post&&m[2]==="submit"){
      rooms.allowSubmit(session,m[1]);
      rooms.submit(session,m[1],await read(8_500_000));
      return send({ok:true});
    }
    if(m&&!post&&m[2]==="document"){
      const answers=url.searchParams.get("answers")==="1";
      const {paper,id,date,trial}=rooms.document(session,m[1],answers);
      if(url.searchParams.get("format")==="pdf"){
        const pdf=await renderPracticePdf(practiceDocument(paper,trial?"测试练习 · 仅供演示":"托班小练习",date,answers,id,trial,practiceRewardRules(rooms.store.reading),!trial&&rooms.store.row(id).status==="ready"?rooms.store.rewards.offer():undefined));
        rooms.document(session,m[1],answers);
        const name=`${trial?"测试练习":"小练习"}-${paper.subject}-${sheetCode(id)}-${answers?"参考答案":"题单"}.pdf`;
        res.writeHead(200,{"Content-Type":"application/pdf","Content-Length":pdf.length,
          "Content-Disposition":`attachment; filename="practice-${sheetCode(id)}${answers?"-answers":""}.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`});
        res.end(pdf);return;
      }
      // No source IDs, family profile, answers in worksheets, photos or marks.
      return send({title:paper.title,subject:paper.subject,questions:paper.questions.map(q=>({
        id:q.id,question:q.question,estimatedMinutes:q.estimatedMinutes,
        ...(answers?{answer:q.answer,explanation:q.explanation}:{})
      }))});
    }
    throw new HomeworkError(404,"未找到此操作。");
  } catch(e){
    if(e instanceof z.ZodError)throw new HomeworkError(400,"请检查密码、日期、科目及额度设置。");
    throw e;
  }
}
