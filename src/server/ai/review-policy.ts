import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { ModelPolicySchema, retryModelFor, type ModelPolicy, type ModelOverview, type ReviewEntry, type ReviewedQuestion } from "../../domain/model-policy";
import { shanghaiDay } from "../../domain/homework";
import { reviewReadings } from "../homework/grading-readings";
import { GRADING_VERSION, GradingQuestionSchema, GradingResultSchema, GradingVerificationSchema } from "../../domain/grading";
import { aiTransport } from "./transport";
import type { AITask } from "../../domain/ai-contracts";
import { AIRecoveryError, AIServiceError, responseReadError, VisionAI, validateAIImages, type StructuredAI, type AIConfiguration, type AICallScope, type AIImage, type OpenAIAccounting } from "./provider";
import { HomeworkError, type HomeworkStore } from "../homework/store";
import { record, failureCode } from "../diagnostics/events";

class OpenAIBudgetExceeded extends HomeworkError {
  constructor() { super(409,"本月 OpenAI 预算不足"); }
}

type Review = z.infer<typeof GradingVerificationSchema>["checks"][number];
type Call = { key: string; title: string; reason: string; probe?: boolean; identity?:string; retryTask?: AITask; directInspection?: boolean; dailyTask?: AITask; current?:()=>boolean; excludeOpenAI?:boolean; onBudgetFallback?:()=>void };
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
      CREATE TABLE IF NOT EXISTS model_retry_attempts(key TEXT PRIMARY KEY,provider TEXT NOT NULL,model TEXT NOT NULL,status TEXT NOT NULL,result TEXT,error_code TEXT NOT NULL DEFAULT '');
      CREATE INDEX IF NOT EXISTS model_review_days ON model_reviews(day);
      CREATE INDEX IF NOT EXISTS model_review_identity ON model_reviews(identity);`);
    if (!store.db.prepare("PRAGMA table_info(model_reviews)").all().some(column=>column.name==="estimate"))
      store.db.exec("ALTER TABLE model_reviews ADD COLUMN estimate INTEGER");
    if (!store.db.prepare("PRAGMA table_info(model_reviews)").all().some(column=>column.name==="provider"))
      store.db.exec("ALTER TABLE model_reviews ADD COLUMN provider TEXT");
    store.db.exec("UPDATE model_reviews SET status='interrupted' WHERE status='running'");
  }
  get policy(): ModelPolicy {
    const row=this.store.db.prepare("SELECT config FROM model_policy WHERE id=1").get();
    const policy:ModelPolicy = row ? ModelPolicySchema.parse(JSON.parse(String(row.config))) : {dailyModel:this.initial.model,reviewModel:"gpt-6.1-terra" as const,monthlyUsd:0,dailyQuestions:0};
    return {...policy,dailyProvider:policy.dailyProvider ?? this.initial.provider,reviewProvider:policy.reviewProvider ?? "openai"};
  }
  private configuration(policy: ModelPolicy): AIConfiguration {
    const provider=policy.dailyProvider ?? this.initial.provider;
    const apiKey=this.key(provider);
    if(!apiKey) this.waiting(provider === "openai" ? "后台尚未配置 OpenAI 密钥。" : "后台尚未配置 DeepSeek 密钥。");
    return {provider,model:policy.dailyModel,apiKey};
  }
  daily(): AIConfiguration { return this.configuration(this.policy); }
  private key(provider:"deepseek"|"openai") { return this.env[provider === "openai" ? "OPENAI_API_KEY" : "DEEPSEEK_API_KEY"] || (this.initial.provider === provider ? this.initial.apiKey : ""); }
  private openAIKey() { return this.key("openai"); }
  private totals() {
    const day=shanghaiDay(this.store.now());
    const r=this.store.db.prepare("SELECT coalesce(sum(CASE WHEN coalesce(provider,'openai')='openai' THEN amount ELSE 0 END),0) amount,count(CASE WHEN day=? AND probe=0 AND key NOT LIKE 'daily:%' THEN 1 END) today FROM model_reviews WHERE day LIKE ?").get(day,day.slice(0,7)+"%")!;
    return {usedUsd:Number(r.amount)/1e6,today:Number(r.today)};
  }
  overview(): ModelOverview {
    const recent=this.store.db.prepare(`WITH recent AS (SELECT rowid AS seq,* FROM model_reviews ORDER BY rowid DESC LIMIT 30)
      SELECT r.provider,r.day,r.title,r.reason,r.model,r.status,r.amount/1000000.0 amount,r.estimate/1000000.0 estimate,r.outcome,
        CASE WHEN q.value IS NOT NULL THEN r.key END questionKey,
        CASE WHEN r.probe=0 AND r.key NOT LIKE 'retry:%' AND r.key NOT LIKE 'daily:%' AND p.id IS NULL THEN '原题照片已不可用' END unavailableReason
      FROM recent r ${questionJoin} ORDER BY r.seq DESC`).all() as unknown as ReviewEntry[];
    return {policy:this.policy,...this.totals(),recent,configured:!!this.key(this.policy.reviewProvider ?? "openai"),budgetFallbackModel:this.budgetFallbackModel(this.policy)};
  }
  question(key: string): ReviewedQuestion {
    const row=this.store.db.prepare(`SELECT g.id,g.date,g.active,g.primary_page_id,g.result,
      json_extract(g.source,'$.subject') subject,json_extract(g.source,'$.title') title,q.value AS item, r.result AS review,r.provider AS review_provider,r.model AS review_model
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
        readings:check ? [{...check,stage:"crossModel",...(row.review_provider==="deepseek" || row.review_provider==="openai" ? {provider:row.review_provider,model:String(row.review_model)} : {})}] : []};
    }
    const result=GradingResultSchema.parse(JSON.parse(String(row.result)));
    const id=JSON.parse(String(row.item)).id;
    const question=result.questions.find(q=>q.id===id)!;
    const readings=reviewReadings(this.store.db,String(row.id),result,true)?.[question.id] || [];
    return {...base,question,readings};
  }
  private waiting(message: string): never { throw new HomeworkError(409,message); }
  private budgetFallbackModel(policy:ModelPolicy):string {
    if(policy.dailyProvider==="deepseek") return policy.dailyModel;
    if(policy.reviewProvider==="deepseek") return policy.reviewModel;
    return this.initial.provider==="deepseek" ? this.initial.model : "deepseek-flash";
  }
  // Check policy changes and the shared extra-review cap separately from money:
  // neither is a reason to route around an administrator's settings.
  private allowed(policy:ModelPolicy,call:Call) {
    if(call.current && !call.current()) this.waiting("作业要求已更新");
    const effective=call.probe ? policy : this.policy;
    const changed=call.dailyTask
      ? effective.dailyProvider!==policy.dailyProvider || effective.dailyModel!==policy.dailyModel
      : call.retryTask
        ? !effective.retryFailedTasks || effective.dailyProvider!==policy.dailyProvider || effective.dailyModel!==policy.dailyModel || retryModelFor(effective)!==retryModelFor(policy) || this.budgetFallbackModel(effective)!==this.budgetFallbackModel(policy)
        : effective.reviewProvider!==policy.reviewProvider || effective.reviewModel!==policy.reviewModel;
    if(changed) this.waiting("模型设置已更新，请重试。");
    if(!call.probe && !call.dailyTask && this.totals().today>=effective.dailyQuestions) this.waiting("每日自动复核额度已用完");
    return effective;
  }
  private reserveTask(call:Call) {
    if (!call.probe && !call.dailyTask && !(call.retryTask && ["reading_review","reading_dialogue","tutor_answer","homework_dialogue"].includes(call.retryTask))) this.store.reserve();
  }
  private accounting(policy: ModelPolicy, call: Call, request = this.request): OpenAIAccounting {
    const model=call.dailyTask ? policy.dailyModel : call.retryTask ? retryModelFor(policy) : policy.reviewModel;
    const rates=prices[model as keyof typeof prices];
    if(!rates) this.waiting("该 OpenAI 模型尚未配置费用核算。");
    const [inputRate,outputRate]=rates;
    return {
      fullTask: (!!call.retryTask || !!call.dailyTask) && !call.probe,
      beforeRequest: async body=>{
        const effective=this.allowed(policy,call);
        if (this.totals().usedUsd>=effective.monthlyUsd) throw new OpenAIBudgetExceeded();
        let response: Response;
        try { response=await request("https://api.openai.com/v1/responses/input_tokens",{
          ...aiTransport("openai"),method:"POST",signal:AbortSignal.timeout(60000),
          headers:{Authorization:"Bearer "+this.openAIKey(),"Content-Type":"application/json"},
          body:JSON.stringify({model:body.model,input:body.input,instructions:body.instructions,text:body.text}),
        }); }
        catch (error) { throw responseReadError(error,"OPENAI_INPUT"); }
        if (!response.ok) throw new AIServiceError("OPENAI_INPUT_HTTP_"+response.status,true,"OpenAI 输入用量预检查未通过。");
        let input: unknown;
        try { input=(await response.json())?.input_tokens; }
        catch (error) {
          if (error instanceof SyntaxError) throw new AIServiceError("OPENAI_INPUT_INVALID",true,"输入用量预检查未返回有效结果。");
          throw responseReadError(error,"OPENAI_INPUT");
        }
        if (typeof input!=="number" || !Number.isSafeInteger(input)||input<=0||input>272000) this.waiting("输入用量超出可核算范围");
        // Include a margin for cache writes plus the maximum permitted output.
        const reserve=Math.ceil(input*inputRate*2.5+Number(body.max_output_tokens)*outputRate);
        this.store.transaction(()=>{
          const effective=this.allowed(policy,call);
          if ((this.totals().usedUsd*1e6+reserve)>Math.round(effective.monthlyUsd*1e6)) throw new OpenAIBudgetExceeded();
          if(call.excludeOpenAI) this.waiting("OpenAI 已参与中断复测，不重复计作独立依据。");
          this.reserveTask(call);
          this.store.db.prepare("INSERT INTO model_reviews(key,day,title,reason,model,provider,status,amount,probe,identity) VALUES(?,?,?,?,?,'openai','running',?,?,?)")
            .run(call.key,shanghaiDay(this.store.now()),call.title,call.reason,model,reserve,Number(!!call.probe),call.identity ?? call.key);
        });
      },
      usage:(input,output)=>{
        if (Number.isSafeInteger(input)&&input>=0&&Number.isSafeInteger(output)&&output>=0)
          this.store.db.prepare("UPDATE model_reviews SET amount=?,estimate=? WHERE key=?").run(Math.ceil(input*inputRate*2.5+output*outputRate),Math.ceil(input*inputRate+output*outputRate),call.key);
      }
    };
  }
  private client(policy:ModelPolicy,call:Call,request = this.request): StructuredAI {
    if (!this.openAIKey()) this.waiting("后台尚未配置 OpenAI 密钥。");
    const ai=new VisionAI({provider:"openai",model:call.dailyTask ? policy.dailyModel : call.retryTask ? retryModelFor(policy) : policy.reviewModel,apiKey:this.openAIKey()},request,this.accounting(policy,call,request));
    return {run:async(task,schema,metadata,images=[],scope)=>{
      try {return await ai.run(task,schema,metadata,images);}
      catch(error) {
        // Only a pre-dispatch budget rejection permits fallback. In particular,
        // do not treat a timeout, cap, stale policy or failed probe as a budget hit.
        if(!(error instanceof OpenAIBudgetExceeded) || call.probe || call.retryTask || task==="check_model_image") throw error;
        call.onBudgetFallback?.();
        return this.deepseekClient(policy,call,request,true).run(task,schema,metadata,images,scope);
      }
    }};
  }
  private reviewClient(policy:ModelPolicy,call:Call): StructuredAI {
    return (policy.reviewProvider ?? "openai") === "openai" ? this.client(policy,call) : this.deepseekClient(policy,call);
  }
  private deepseekClient(policy:ModelPolicy,call:Call,request=this.request,budgetFallback=false):StructuredAI {
    const apiKey=this.key("deepseek");
    if(!apiKey) this.waiting(budgetFallback ? "OpenAI 预算不足，后台尚未配置 DeepSeek 密钥，暂时无法自动接替。" : "后台尚未配置 DeepSeek 密钥。");
    const model=budgetFallback || call.retryTask ? this.budgetFallbackModel(policy) : policy.reviewModel;
    const ai=new VisionAI({provider:"deepseek",model,apiKey,directInspection:call.directInspection},request);
    return {run: async (task,schema,metadata,images=[])=>{
      validateAIImages(images);
      this.store.transaction(()=>{
        const effective=this.allowed(policy,call);
        if(budgetFallback && this.budgetFallbackModel(effective)!==model) this.waiting("接替模型已更新，请重试。");
        this.reserveTask(call);
        this.store.db.prepare("INSERT INTO model_reviews(key,day,title,reason,model,provider,status,amount,probe,identity) VALUES(?,?,?,?,?,'deepseek','running',0,?,?)")
          .run(call.key,shanghaiDay(this.store.now()),call.title,call.reason+(budgetFallback ? " · OpenAI预算不足，自动使用DeepSeek" : ""),model,Number(!!call.probe),call.identity ?? call.key);
      });
      return ai.run(task,schema,metadata,images);
    }};
  }
  // Each entry represents one attempted paid generation. The reservation is
  // committed before dispatch, so a crashed worker cannot charge for it again.
  private pendingRetries = new Map<string, Promise<unknown>>();

  dailyClient(signal?: AbortSignal): StructuredAI {
    const request: typeof fetch = signal
      ? (url, init) => this.request(url, {...init, signal: AbortSignal.any([signal, ...(init?.signal ? [init.signal] : [])])})
      : this.request;
    const requestId = signal ? randomUUID() : undefined;
    const configuration=this.daily();
    const daily = new VisionAI(configuration, request);
    return {
      run: async <T>(task: AITask, schema: z.ZodType<T>, metadata: unknown, images: AIImage[] = [], scope?: AICallScope): Promise<T> => {
        let budgetSwitched=false;
        try {
          if(configuration.provider === "openai") {
            const policy=this.policy;
            if(policy.dailyProvider!=="openai" || policy.dailyModel!==configuration.model) this.waiting("日常模型已更新，请重试。");
            const key="daily:"+randomUUID();
            try {
              const result=await this.client(policy,{key,title:retryTitles[task],reason:"日常任务",dailyTask:task,onBudgetFallback:()=>{budgetSwitched=true;}},request).run(task,schema,metadata,images);
              this.store.db.prepare("UPDATE model_reviews SET status='done',outcome='日常任务已完成' WHERE key=?").run(key);
              return result;
            } catch(error) { this.fail(key); throw error; }
          }
          return await daily.run(task, schema, metadata, images);
        } catch (primaryError) {
          if (!(primaryError instanceof AIServiceError) || !primaryError.retryable || signal?.aborted || task === "check_model_image") throw primaryError;
          const policy = this.policy;
          // A budget handoff has already used the alternate provider. Never bounce back.
          const secondary=configuration.provider==="openai" ? "deepseek" : "openai";
          if (budgetSwitched || policy.dailyProvider!==configuration.provider || policy.dailyModel!==configuration.model || !policy.retryFailedTasks || !this.key(secondary) || !policy.dailyQuestions) throw primaryError;
          const evidence = images.map(image => [image.fileId, image.mimeType, createHash("sha256").update(image.base64).digest("hex")]);
          const key = "retry:" + createHash("sha256").update(JSON.stringify(["bidirectional-v1",configuration.provider,configuration.model,secondary,secondary==="openai"?retryModelFor(policy):this.budgetFallbackModel(policy),task, scope?.runId, scope?.round, requestId, z.toJSONSchema(schema), metadata, evidence])).digest("hex");
          const saved = this.store.db.prepare("SELECT result,error_code FROM model_retry_attempts WHERE key=?").get(key);
          const pending = this.pendingRetries.get(key);
          if (pending) return schema.parse(await pending);
          if (saved) {
            if (saved.result) return schema.parse(JSON.parse(String(saved.result)));
            throw new AIRecoveryError(primaryError.code, String(saved.error_code || "INTERRUPTED"));
          }
          const retry = this.retryStep(policy, key, task, schema, metadata, images, primaryError, request, !requestId, scope);
          this.pendingRetries.set(key, retry);
          try { return await retry; }
          finally { this.pendingRetries.delete(key); }
        }
      }
    };
  }

  private async retryStep<T>(policy: ModelPolicy, key: string, task: AITask, schema: z.ZodType<T>, metadata: unknown,
    images: AIImage[], primaryError: AIServiceError, request: typeof fetch, cacheResult: boolean, scope?: AICallScope): Promise<T> {
    const provider=policy.dailyProvider==="openai" ? "deepseek" : "openai";
    const model=provider==="openai" ? retryModelFor(policy) : this.budgetFallbackModel(policy);
    // Claim before any network/preflight call; failures and process restarts cannot resend it.
    if (!this.store.db.prepare("INSERT OR IGNORE INTO model_retry_attempts(key,provider,model,status) VALUES(?,?,?,'running')").run(key,provider,model).changes) throw primaryError;
    // Only a fresh manual inspection following truncated output can
    // use a direct JSON response. Blind verification retains its reasoning.
    const directInspection = provider === "deepseek" && task === "grade_homework" &&
      !!scope?.runId && !!scope.round?.startsWith("retry:") &&
      !!this.store.db.prepare(`SELECT 1 FROM model_reviews m JOIN model_retry_attempts a ON m.key=a.key
        WHERE m.identity=? AND m.title=? AND a.provider='deepseek' AND a.model=?
          AND a.status='failed' AND a.error_code='INCOMPLETE_RESPONSE' LIMIT 1`)
        .get("recovery:"+scope.runId,retryTitles.grade_homework,model);
    const call = {key, directInspection, identity:scope?.runId ? "recovery:"+scope.runId : key, title: retryTitles[task], reason: "中断复测 · " + primaryError.code, retryTask: task};
    try {
      const result = await (provider==="openai" ? this.client(policy, call, request) : this.deepseekClient(policy, call, request)).run(task, schema, metadata, images);
      this.store.db.prepare("UPDATE model_reviews SET status='done',outcome='已返回复测结果',result=? WHERE key=?")
        .run(cacheResult ? JSON.stringify(result) : null, key);
      this.store.db.prepare("UPDATE model_retry_attempts SET status='done',result=? WHERE key=?").run(cacheResult ? JSON.stringify(result) : null,key);
      return result;
    } catch (error) {
      this.store.db.prepare("UPDATE model_retry_attempts SET status='failed',error_code=? WHERE key=?").run(failureCode(error),key);
      record({event:"ai.retry",error:true,code:failureCode(error),ref:key.slice(6,14),stage:task});
      this.fail(key);
      // Both failed; stop automatic bouncing. A new explicit recovery scope can
      // try once again, while the original diagnostic remains in the ledger.
      throw new AIRecoveryError(primaryError.code, failureCode(error));
    }
  }
  recoveredGradingRound(runId: string) {
    return !!this.store.db.prepare("SELECT 1 FROM model_reviews WHERE identity=? AND coalesce(provider,'openai')='openai' AND status='done' AND title IN (?,?) LIMIT 1")
      .get("recovery:"+runId, retryTitles.grade_homework, retryTitles.verify_homework_grading);
  }
  private fail(key:string) { this.store.db.prepare("UPDATE model_reviews SET status='failed' WHERE key=? AND status='running'").run(key); }
  private saving=false;
  async save(policy:ModelPolicy) {
    if(this.saving) this.waiting("正在验证模型，请稍后再试");
    this.saving=true;
    try {
      const old=this.policy;
      policy=ModelPolicySchema.parse({...policy,dailyProvider:policy.dailyProvider ?? old.dailyProvider,reviewProvider:policy.reviewProvider ?? old.reviewProvider,retryModel:policy.retryModel ?? retryModelFor(old)});
      this.configuration(policy);
      if (policy.retryFailedTasks === undefined && old.retryFailedTasks !== undefined) policy={...policy,retryFailedTasks:old.retryFailedTasks};
      const enabled=policy.dailyQuestions>0 && (policy.reviewProvider==="deepseek" || policy.monthlyUsd>0);
      let probedOpenAIModel:string|undefined;
      const probe=async (ai:StructuredAI)=>{
        const result=await ai.run("check_model_image",z.object({color:z.enum(["红","橙","黄","绿","蓝","紫","黑","白"])}),{instruction:"这是一个合成图像测试。只返回 JSON 的 color 字段，从红、橙、黄、绿、蓝、紫、黑、白八个颜色中选择一个。"},[probeImage]);
        if(result.color!=="蓝") this.waiting("样图识读验证失败");
      };
      if (policy.dailyProvider!==old.dailyProvider || policy.dailyModel!==old.dailyModel || (policy.dailyProvider==="openai" && policy.monthlyUsd>0 && !old.monthlyUsd)) {
        const key=randomUUID();
        try {
          await probe(policy.dailyProvider === "openai"
            ? this.client(policy,{key,title:"日常模型设置",reason:"样图验证",probe:true,dailyTask:"check_model_image"})
            : new VisionAI(this.configuration(policy),this.request));
          this.store.db.prepare("UPDATE model_reviews SET status='done',outcome='样图通过' WHERE key=?").run(key);
        } catch { this.fail(key); this.waiting("日常模型样图验证未通过，请检查密钥、代理或预算。原设置已保留。"); }
      }
      if(enabled && (policy.reviewProvider!==old.reviewProvider || policy.reviewModel!==old.reviewModel || (policy.reviewProvider!=="deepseek" && !old.monthlyUsd) || !old.dailyQuestions)) {
        const key=randomUUID();
        try {
          await probe(this.reviewClient(policy,{key,title:"复核模型设置",reason:"样图验证",probe:true}));
          if(policy.reviewProvider!=="deepseek") probedOpenAIModel=policy.reviewModel;
          this.store.db.prepare("UPDATE model_reviews SET status='done',outcome='样图通过' WHERE key=?").run(key);
        } catch { this.fail(key); this.waiting("复核模型样图验证未通过，请检查密钥、模型、网络或预算。原设置已保留。"); }
      }
      const retryEnabled=!!policy.retryFailedTasks && policy.dailyQuestions>0 && (policy.dailyProvider==="openai" || policy.monthlyUsd>0);
      const wasRetryEnabled=!!old.retryFailedTasks && old.dailyQuestions>0 && (old.dailyProvider==="openai" || old.monthlyUsd>0);
      const retryChanged=policy.dailyProvider!==old.dailyProvider || (policy.dailyProvider==="openai" ? this.budgetFallbackModel(policy)!==this.budgetFallbackModel(old) : retryModelFor(policy)!==retryModelFor(old));
      if(retryEnabled && (!wasRetryEnabled || retryChanged) && !(policy.dailyProvider==="deepseek" && probedOpenAIModel===retryModelFor(policy))) {
        const key=randomUUID();
        try {
          const call={key,title:"中断复测模型设置",reason:"样图验证",probe:true,retryTask:"check_model_image" as const};
          await probe(policy.dailyProvider==="openai" ? this.deepseekClient(policy,call) : this.client(policy,call));
          this.store.db.prepare("UPDATE model_reviews SET status='done',outcome='样图通过' WHERE key=?").run(key);
        } catch {this.fail(key);this.waiting("中断复测模型验证未通过，原设置已保留。");}
      }
      this.store.db.prepare("INSERT OR REPLACE INTO model_policy(id,config) VALUES(1,?)").run(JSON.stringify(policy));
      if(policy.reviewProvider!==old.reviewProvider || policy.reviewModel!==old.reviewModel) this.unavailableUntil=0;
      return this.overview();
    } finally {this.saving=false}
  }
  async review(identity:unknown, title:string,reason:string,metadata:unknown,photo:AIImage[],questionId:string,runId:string,excludeOpenAI=false):Promise<{check:Review;key:string}|null> {
    const policy=this.policy;
    const digest=createHash("sha256").update(JSON.stringify(policy.reviewProvider==="deepseek" ? ["blind-provider-v1",identity,policy.dailyProvider,policy.dailyModel,policy.reviewProvider,policy.reviewModel] : ["blind-v1",identity,policy.dailyModel,policy.reviewModel])).digest("hex");
    const key=digest+"."+runId;
    const cached=this.store.db.prepare("SELECT key,result,provider FROM model_reviews WHERE identity=? AND result IS NOT NULL LIMIT 1").get(digest);
    if(!cached && this.store.db.prepare("SELECT 1 FROM model_reviews WHERE key=?").get(key)) return null;
    if(cached && excludeOpenAI && cached.provider!=="deepseek") return null;
    if(cached) return cached.result ? {key:String(cached.key),check:{...JSON.parse(String(cached.result)),questionId}} : null;
    if (this.inFlight.has(digest) || this.unavailableUntil>this.store.now()) return null;
    this.inFlight.add(digest);
    try {
      const data=await this.reviewClient(policy,{key,title,reason,identity:digest,excludeOpenAI,current:()=>!!this.store.db.prepare("SELECT 1 FROM grading_runs WHERE id=? AND active=1").get(runId)}).run("verify_homework_grading",GradingVerificationSchema,metadata,photo);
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

const retryTitles: Record<AITask,string> = {
  explain_mistake:"错题解题思路",
  season_plan:"假期计划整理",season_check:"假期作业完成检查",
  transcribe_essay:"作文原文整理",
  recognize_memo:"备忘录识别", extract_homework:"作业识别", organize_homework:"作业整理",
  inspect_study_traces:"预习复习检查", assess_written_completion:"作业完成检查", recheck_written_parts:"作答位置核对",
  grade_homework:"作业初批", verify_homework_grading:"作业核对", review_homework_question:"作业反馈",
  read_marked_exam:"试卷识读", index_exam_page:"试卷目录识读", locate_exam_answers:"试卷答案定位",
  transcribe_exam_answers:"试卷答案转录", recover_exam_handwriting:"试卷笔迹辨读", explain_exam_reading:"试卷反馈",
  generate_practice:"生成练习", verify_practice:"练习核验", grade_practice:"练习批改", index_curriculum:"教材整理",
  reading_review:"阅读评价", reading_dialogue:"阅读对话", tutor_answer:"小助手问答", homework_dialogue:"作业对话",
  check_model_image:"模型验证"
};
