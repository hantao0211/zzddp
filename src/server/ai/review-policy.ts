import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { ModelPolicySchema, type ModelPolicy, type ModelOverview, type ReviewEntry, type ReviewedQuestion } from "../../domain/model-policy";
import { shanghaiDay } from "../../domain/homework";
import { reviewReadings } from "../homework/grading-readings";
import { GRADING_VERSION, GradingQuestionSchema, GradingResultSchema, GradingVerificationSchema } from "../../domain/grading";
import { aiTransport } from "./transport";
import { VisionAI, type AIConfiguration, type AIImage, type OpenAIAccounting } from "./provider";
import { HomeworkError, type HomeworkStore } from "../homework/store";

type Review = z.infer<typeof GradingVerificationSchema>["checks"][number];
type Call = { key: string; title: string; reason: string; probe?: boolean; identity?:string; current?:()=>boolean };
// Standard API, USD per million tokens. Count input before each chargeable request.
const prices = {"gpt-6.1-terra":[1,5],"gpt-6-luna":[0.1,0.5],"gpt-6.1-sol":[2,10]} as const;
// A billed call's key contains its exact grading run. Older failed calls lack a
// result ID, but the task title and unique label were stored together in that run.
const questionJoin = `LEFT JOIN grading_runs g ON r.probe=0 AND g.id=substr(r.key,66)
  LEFT JOIN submitted_pages p ON p.id=g.primary_page_id
  LEFT JOIN analysis_cache a ON g.result IS NULL AND a.key='grade-first:${GRADING_VERSION}:' || g.id
  LEFT JOIN json_each(coalesce(g.result,a.result),'$.questions') q ON p.id IS NOT NULL AND
    CASE WHEN g.result IS NOT NULL AND json_extract(r.result,'$.questionId') IS NOT NULL
      THEN json_extract(q.value,'$.id')=json_extract(r.result,'$.questionId')
      ELSE r.title=json_extract(g.source,'$.title') || ' · ' || json_extract(q.value,'$.label') END`;
export class ReviewPolicy {
  constructor(private store: HomeworkStore, private initial: AIConfiguration, private env: Record<string,string|undefined> = process.env, private request: typeof fetch = fetch) {
    store.db.exec(`CREATE TABLE IF NOT EXISTS model_policy(id INTEGER PRIMARY KEY CHECK(id=1), config TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS model_reviews(key TEXT PRIMARY KEY,day TEXT NOT NULL,title TEXT NOT NULL,reason TEXT NOT NULL,
      model TEXT NOT NULL,status TEXT NOT NULL,identity TEXT NOT NULL,amount INTEGER NOT NULL,probe INTEGER NOT NULL,outcome TEXT NOT NULL DEFAULT '',result TEXT);
      CREATE INDEX IF NOT EXISTS model_review_days ON model_reviews(day);
      CREATE INDEX IF NOT EXISTS model_review_identity ON model_reviews(identity);`);
    if (!store.db.prepare("PRAGMA table_info(model_reviews)").all().some(column=>column.name==="estimate"))
      store.db.exec("ALTER TABLE model_reviews ADD COLUMN estimate INTEGER");
    store.db.exec("UPDATE model_reviews SET status='interrupted' WHERE status='running'");
  }
  get policy(): ModelPolicy {
    const row=this.store.db.prepare("SELECT config FROM model_policy WHERE id=1").get();
    return row ? ModelPolicySchema.parse(JSON.parse(String(row.config))) : {dailyModel:this.initial.model,reviewModel:"gpt-6.1-terra",monthlyUsd:0,dailyQuestions:0};
  }
  daily(): AIConfiguration { return {...this.initial,model:this.policy.dailyModel}; }
  private totals() {
    const day=shanghaiDay(this.store.now());
    const r=this.store.db.prepare("SELECT coalesce(sum(amount),0) amount,count(CASE WHEN day=? AND probe=0 THEN 1 END) today FROM model_reviews WHERE day LIKE ?").get(day,day.slice(0,7)+"%")!;
    return {usedUsd:Number(r.amount)/1e6,today:Number(r.today)};
  }
  overview(): ModelOverview {
    const recent=this.store.db.prepare(`WITH recent AS (SELECT rowid AS seq,* FROM model_reviews ORDER BY rowid DESC LIMIT 30)
      SELECT r.day,r.title,r.reason,r.model,r.status,r.amount/1000000.0 amount,r.estimate/1000000.0 estimate,r.outcome,
        CASE WHEN q.value IS NOT NULL THEN r.key END questionKey,
        CASE WHEN r.probe=0 AND p.id IS NULL THEN '原题照片已不可用' END unavailableReason
      FROM recent r ${questionJoin} ORDER BY r.seq DESC`).all() as unknown as ReviewEntry[];
    return {policy:this.policy,...this.totals(),recent,configured:!!this.env.OPENAI_API_KEY && this.initial.provider==="deepseek"};
  }
  question(key: string): ReviewedQuestion {
    const row=this.store.db.prepare(`SELECT g.id,g.date,g.active,g.primary_page_id,g.result,
      json_extract(g.source,'$.subject') subject,json_extract(g.source,'$.title') title,q.value AS item, r.result AS review
      FROM model_reviews r ${questionJoin} WHERE r.key=? AND q.value IS NOT NULL`).get(key);
    if (!row) throw new HomeworkError(404,"这条复核记录的原题已不可用。");
    const base={date:String(row.date),subject:String(row.subject),title:String(row.title),pageId:String(row.primary_page_id),archived:!row.active};
    if (!row.result) {
      const item=GradingQuestionSchema.parse(JSON.parse(String(row.item)));
      const id=createHash("sha256").update(row.id+":"+item.label).digest("hex");
      const check=row.review ? GradingVerificationSchema.shape.checks.element.parse(JSON.parse(String(row.review))) : null;
      if (check && check.questionId!==id) throw new HomeworkError(404,"这条复核记录无法定位到原题。");
      return {...base,unfinished:true,question:{...item,id,verdict:"uncertain",verification:"uncertain",confidence:"low",
        explanation:"该批次没有保存最终判定。",causeExplanation:"",nextStep:""},
        readings:check ? [{...check,stage:"crossModel"}] : []};
    }
    const result=GradingResultSchema.parse(JSON.parse(String(row.result)));
    const id=JSON.parse(String(row.item)).id;
    const question=result.questions.find(q=>q.id===id)!;
    const readings=reviewReadings(this.store.db,String(row.id),result,true)?.[question.id] || [];
    return {...base,question,readings};
  }
  private waiting(message: string): never { throw new HomeworkError(409,message); }
  private accounting(policy: ModelPolicy, call: Call): OpenAIAccounting {
    const [inputRate,outputRate]=prices[policy.reviewModel];
    return {
      beforeRequest: async body=>{
        const {usedUsd,today}=this.totals();
        if (usedUsd>=policy.monthlyUsd || (!call.probe && today>=policy.dailyQuestions)) this.waiting("OpenAI 复核额度已用完");
        const response=await this.request("https://api.openai.com/v1/responses/input_tokens",{
          ...aiTransport("openai"),method:"POST",signal:AbortSignal.timeout(20000),
          headers:{Authorization:"Bearer "+this.env.OPENAI_API_KEY,"Content-Type":"application/json"},
          body:JSON.stringify({model:body.model,input:body.input,instructions:body.instructions,text:body.text}),
        });
        if (!response.ok) this.waiting("OpenAI 暂时无法核算输入用量");
        const {input_tokens:input}=await response.json();
        if (!Number.isSafeInteger(input)||input<=0||input>272000) this.waiting("输入用量超出可核算范围");
        // Include a margin for cache writes plus the maximum permitted output.
        const reserve=Math.ceil(input*inputRate*2.5+Number(body.max_output_tokens)*outputRate);
        this.store.transaction(()=>{
          if(call.current && !call.current()) this.waiting("作业要求已更新");
          const effective=call.probe ? policy : this.policy;
          const latest=this.totals();
          if (effective.reviewModel!==policy.reviewModel || (latest.usedUsd*1e6+reserve)>Math.round(effective.monthlyUsd*1e6) || (!call.probe && latest.today>=effective.dailyQuestions))
            this.waiting("本期 OpenAI 复核额度不足");
          if (!call.probe) this.store.reserve();
          this.store.db.prepare("INSERT INTO model_reviews(key,day,title,reason,model,status,amount,probe,identity) VALUES(?,?,?,?,?,'running',?,?,?)")
            .run(call.key,shanghaiDay(this.store.now()),call.title,call.reason,policy.reviewModel,reserve,Number(!!call.probe),call.identity ?? call.key);
        });
      },
      usage:(input,output)=>{
        if (Number.isSafeInteger(input)&&input>=0&&Number.isSafeInteger(output)&&output>=0)
          this.store.db.prepare("UPDATE model_reviews SET amount=?,estimate=? WHERE key=?").run(Math.ceil(input*inputRate*2.5+output*outputRate),Math.ceil(input*inputRate+output*outputRate),call.key);
      }
    };
  }
  private client(policy:ModelPolicy,call:Call) {
    if (!this.env.OPENAI_API_KEY || this.initial.provider!=="deepseek") this.waiting("双模型需要 DeepSeek 日常服务和 OpenAI 密钥");
    return new VisionAI({provider:"openai",model:policy.reviewModel,apiKey:this.env.OPENAI_API_KEY},this.request,this.accounting(policy,call));
  }
  private fail(key:string) { this.store.db.prepare("UPDATE model_reviews SET status='failed' WHERE key=? AND status='running'").run(key); }
  private saving=false;
  async save(policy:ModelPolicy) {
    if(this.saving) this.waiting("正在验证模型，请稍后再试");
    this.saving=true;
    try {
      if(this.initial.provider!=="deepseek") this.waiting("日常服务须先配置为 DeepSeek。");
      const old=this.policy;
      const enabled=policy.monthlyUsd>0 && policy.dailyQuestions>0;
      const probe=async (ai:VisionAI)=>{
        const result=await ai.run("check_model_image",z.object({color:z.enum(["红","橙","黄","绿","蓝","紫","黑","白"])}),{instruction:"这是一个合成图像测试。只返回 JSON 的 color 字段，从红、橙、黄、绿、蓝、紫、黑、白八个颜色中选择一个。"},[probeImage]);
        if(result.color!=="蓝") this.waiting("样图识读验证失败");
      };
      if (policy.dailyModel!==old.dailyModel) {
        try { await probe(new VisionAI({...this.initial,model:policy.dailyModel},this.request)); }
        catch { this.waiting("日常模型样图验证未通过，原设置已保留。"); }
      }
      if(enabled && (policy.reviewModel!==old.reviewModel || !old.monthlyUsd || !old.dailyQuestions)) {
        const key=randomUUID();
        try {
          await probe(this.client(policy,{key,title:"模型设置",reason:"样图验证",probe:true}));
          this.store.db.prepare("UPDATE model_reviews SET status='done',outcome='样图通过' WHERE key=?").run(key);
        } catch { this.fail(key); this.waiting("OpenAI 样图验证未通过，请检查模型、代理或预算。原设置已保留。"); }
      }
      this.store.db.prepare("INSERT OR REPLACE INTO model_policy(id,config) VALUES(1,?)").run(JSON.stringify(policy));
      return this.overview();
    } finally {this.saving=false}
  }
  async review(identity:unknown, title:string,reason:string,metadata:unknown,photo:AIImage[],questionId:string,runId:string):Promise<{check:Review;key:string}|null> {
    const policy=this.policy;
    const digest=createHash("sha256").update(JSON.stringify(["blind-v1",identity,policy.dailyModel,policy.reviewModel])).digest("hex");
    const key=digest+"."+runId;
    const cached=this.store.db.prepare("SELECT key,result FROM model_reviews WHERE identity=? AND result IS NOT NULL LIMIT 1").get(digest);
    if(!cached && this.store.db.prepare("SELECT 1 FROM model_reviews WHERE key=?").get(key)) return null;
    if(cached) return cached.result ? {key:String(cached.key),check:{...JSON.parse(String(cached.result)),questionId}} : null;
    if (this.inFlight.has(digest) || this.unavailableUntil>this.store.now()) return null;
    this.inFlight.add(digest);
    try {
      const data=await this.client(policy,{key,title,reason,identity:digest,current:()=>!!this.store.db.prepare("SELECT 1 FROM grading_runs WHERE id=? AND active=1").get(runId)}).run("verify_homework_grading",GradingVerificationSchema,metadata,photo);
      if(data.checks.length!==1 || data.checks[0].questionId!==questionId) throw Error("invalid review");
      this.store.db.prepare("UPDATE model_reviews SET status='done',result=? WHERE key=?").run(JSON.stringify(data.checks[0]),key);
      return {key,check:data.checks[0]};
    }catch(error) {
      this.fail(key);
      if(!(error instanceof HomeworkError)) this.unavailableUntil=this.store.now()+60000;
      return null;
    } finally {this.inFlight.delete(digest)}
  }
  private unavailableUntil=0;
  private inFlight=new Set<string>();
  outcome(key:string, text:string){this.store.db.prepare("UPDATE model_reviews SET outcome=? WHERE key=?").run(text,key);}
}

const probeImage:AIImage={fileId:"model-test",mimeType:"image/png",base64:"iVBORw0KGgoAAAANSUhEUgAAAEgAAABICAIAAADajyQQAAAAdUlEQVR4nO3PgQ3DMADDsPz/9PZEh8kpDR1gns+lO/8+8KuBrQ1sbWBrA1vbi2Hn5AIDiwQGFgkMLBIYWCQwsEhgYJHAwCKBgUUCA4sEBhYJDCwSGFgkMLBIYGCRwMAigYFFegY2OrC1ga0NbG1gawNb27WwL3ta1mozrQ5qAAAAAElFTkSuQmCC"};
