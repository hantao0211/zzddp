import type { MistakeView } from "./grading";
import { gradingDisplayQuestion } from "./grading-display";
import { isSignatureRecord } from "./grading-signature";
import { knowledgeGroups } from "./knowledge-groups";

// These are teaching examples, kept separate from the child's answers and the official grading.
const miniLessons = {
  "错别字": ["先想这个字在词里是什么意思，再看容易弄混的偏旁或笔画。", "辨别的“辨”中间是一点一撇，辩论的“辩”中间是言字旁，和说话有关。"],
  "字音与拼音": ["先读完整个词，再确定多音字的读音。", "“行走”的“行”读 xíng，“银行”的“行”读 háng。"],
  "词语理解与运用": ["把两个词分别放回句子，比较它们通常跟谁搭配。", "“爱护”常搭配花草、公物，“爱戴”常用来表达对人的尊敬和喜爱。"],
  "句子与表达": ["先找谁在做什么，再检查词语搭配和句子是否完整。", "“我提高了许多知识”搭配不当。可以说“我增长了许多知识”。"],
  "阅读理解": ["先圈出问题里的关键词，找到原文证据，再用自己的话说明。", "问人物为什么回头，要找触发动作的原因。“他回头了”只说了结果。"],
  "习作与写作": ["用看得见的动作或听得见的声音写出感受。", "把“我很紧张”写具体，可以写“我捏着衣角，手心里全是汗”。"],
  "积累与背诵": ["把句子按意思分成几段，先想画面，再回忆原句。", "“白日依山尽，黄河入海流”可以先想落日，再想奔流的黄河。"],
  "be 动词": ["先看主语。现在时里，I 配 am，you、we、they 和复数名词配 are，he、she、it 和单数名词配 is。", "I am ready. She is ready. They are ready. 主语变了，be 动词也要跟着变。"],
  "一般过去时": ["说过去已经发生的事，普通动词在肯定句中要用过去式。有些加 ed，有些要单独记。", "I visited my friend yesterday. 这里 visit 加 ed。go 的过去式则是 went。"],
  "现在进行时": ["表示正在做的动作，常用 am、is 或 are 加动词的 ing 形式。", "She is reading. They are reading. 注意不要漏掉 is 或 are。"],
  "单词与拼写": ["先弄懂词义，再把单词拆成容易记住的几段，注意漏写和重复的字母。", "school（学校）可以分成 sch 和 ool 来记。中间是两个 o，开头的 h 也别漏掉。"],
  "第三人称单数": ["一般现在时的肯定句里，主语是 he、she、it 或一个人时，普通动词通常加 s 或 es。", "I study. → She studies. 辅音字母加 y 结尾，去 y 加 ies。play 的 y 前是元音字母，所以用 plays。"],
  "Do 和 Does": ["一般现在时用普通动词提问时，he、she、it 或单数名词用 Does，I、you、we、they 用 Do。后面的动词用原形。", "She likes milk. → Does she like milk? 已经用了 Does，like 就不用再加 s。"],
  "名词单复数": ["先看数量。可数名词表示多个时通常加 s，有些词的复数形式要单独记。", "one book → two books，one child → two children。"],
  "语法与句型": ["先找主语，再看表示时间的词，最后检查动词形式。", "I play every day. 表示经常做。I am playing now. 表示现在正在做。"],
  "语音与听辨": ["听清开头、中间和结尾的音，先比较最容易混的那一处。", "ship 和 sheep 的开头和结尾一样，中间分别是 /ɪ/ 和 /iː/。"],
  "短语与搭配": ["把经常一起出现的词当成一个整体，在短句里记。", "listen to music 是听音乐。listen 后面接听的内容时别漏掉 to。"],
  "阅读与表达": ["先看疑问词决定要找什么，再回到原句找证据。", "Where 问地点，When 问时间。Tom reads at home after school. 地点是 at home，时间是 after school。"],
  "四则运算与运算律": ["先算括号里，再算乘除，最后算加减。同一级的运算从左到右。", "24 ÷ 3 × 2 先算 24 ÷ 3 = 8，再算 8 × 2 = 16。"],
  "竖式计算": ["整数加减法要把相同数位对齐。个位满十就向十位进一，个位不够减就从十位借一当十。", "52 − 18，个位用 12 − 8 = 4，十位剩 4，再减 1 得 3，所以是 34。"],
  "分数": ["把一个整体平均分，分母表示平均分成几份，分子表示取了几份。", "一张饼平均分成 8 份，吃了 3 份，就是吃了这张饼的 3/8。"],
  "数与分数": ["看清数字在哪个数位上，它表示几个这样的计数单位。", "302 里的 3 表示 3 个百，23 里的 3 表示 3 个一。"],
  "数量关系与应用": ["先说清每个数表示什么，找出每份数、份数和总数的关系。", "每盒 6 支，4 盒共 6 × 4 = 24 支。反过来，24 支平均分到 4 盒，每盒 6 支。"],
  "单位换算": ["先找两个单位之间的进率。把大单位换成小单位要乘进率，反过来要除以进率。", "1 米 = 100 厘米，3 米 = 300 厘米。面积的进率不同，1 平方米 = 10000 平方厘米。"],
  "平均数": ["把几份数量合在一起，再平均分成同样多份，得到的数就是平均数。", "三天分别读了 6、8、13 页。加起来 27 页，平均每天读 27 ÷ 3 = 9 页。"],
  "角的认识": ["角的大小看两条边张开的程度。直角是 90°，锐角小于 90°，钝角大于 90° 且小于 180°。", "89° 是锐角，119° 是钝角。180° 是平角，不能算作钝角。"],
  "三角形": ["按角分类时看最大的角。三个角都是锐角，才是锐角三角形。有一个直角或钝角，就分别是直角三角形或钝角三角形。", "三个角是 30°、60°、90°，最大的角是直角，所以这是直角三角形。"],
  "图形与测量": ["周长量的是围一圈有多长，面积量的是铺满里面有多大。注意单位。", "长 5 厘米、宽 3 厘米的长方形，周长是 16 厘米，面积是 15 平方厘米。"],
  "统计与概率": ["看统计图时，先看横轴、纵轴各表示什么，再看每格的大小。", "纵轴每格代表 5 人，直条从 0 起占 4 格，就表示 20 人。"],
  "规律与代数": ["先比较相邻两项，再用找到的规律检查后面几项。", "3、7、11、15 每次都加 4。照这个规律，下一项是 19。"],
  "其他错题": ["先看原题和批改依据，找出自己卡住的那一步，再试着讲给别人听。", ""],
} as const;

type Topic=keyof typeof miniLessons;
export type ReviewBook={subject:string;topic:Topic;lesson:readonly [string,string];items:MistakeView[]};

function topicFor(item:MistakeView):Topic{
  const q=item.question;
  const manual=item.manualTags?.knowledge?.filter(k=>k!=="待分类");
  const points=manual?.length?manual:[...(item.tags?.knowledge??[]),...q.knowledgePoints];
  const knowledge=points.join(" ");
  const stem=manual?.length?"":q.label+" "+q.question;
  const reason=manual?.length?"":[q.causeExplanation,q.explanation].join(" ");
  const text=knowledge+" "+stem;
  if(item.subject==="语文"){
    if(/错别字|形近字|字形|词语书写|看拼音写|听写|默写词语|写错字|别字|错字|偏旁写错/.test(text+" "+reason)||(!manual?.length&&q.dictationCorrection))return "错别字";
    if(/字音|注音|多音字|读音|声调|拼音/.test(text))return "字音与拼音";
    if(/默写|背诵/.test(text))return "积累与背诵";
  }
  if(item.subject==="英语"){
    if(/\bdo\s*(和|或|与|、|\/)\s*does\b|\bdoes\s*(和|或|与|、|\/)\s*do\b/i.test(text)||(!manual?.length&&/^(do|does)$/i.test(q.expectedAnswer.trim())&&/^(do|does)$/i.test(q.studentAnswer.trim())))return "Do 和 Does";
    if(/现在进行时/.test(text))return "现在进行时";
    if(/一般过去时|动词过去式/.test(text))return "一般过去时";
    if(/be\s*动词|am[,、 ]+is[,、 ]+are/i.test(text)&&!/过去/.test(text))return "be 动词";
    if(/第三人称单数|三单|主谓一致/.test(text+" "+reason)&&!/过去|进行时/.test(text))return "第三人称单数";
    if(/名词复数|名词单复数|复数形式|可数名词复数|复数名词/.test(text))return "名词单复数";
    if(/语法|时态|句型|单词的?适当形式|动词形式|主谓|介词|代词|冠词/.test(knowledge)||/用.{0,12}适当形式/.test(stem))return "语法与句型";
    if(/单词拼写|拼写错误|单词默写|词汇|听写|默写|写出单词|写单词|拼写单词|漏写字母/.test(text+" "+reason)||(!manual?.length&&q.dictationCorrection))return "单词与拼写";
  }
  if(item.subject==="数学"){
    if(/单位换算|单位转换|换算单位/.test(text))return "单位换算";
    if(/平均数/.test(text))return "平均数";
    if(/锐角三角形|钝角三角形|直角三角形|三角形按角/.test(text))return "三角形";
    if(/锐角|钝角|直角|周角|平角|角度|量角器|角的分类/.test(text)&&!/三角形|直角坐标/.test(text))return "角的认识";
    if(/分数|分子|分母|几分之/.test(text))return "分数";
    if(/加法竖式|减法竖式|进位加法|退位减法/.test(text))return "竖式计算";
    if(/竖式|计算题|口算|脱式/.test(text)&&!knowledgeGroups(item.subject,points).some(k=>k!=="待分类"))return "四则运算与运算律";
  }
  for(const group of knowledgeGroups(item.subject,[...points,stem])){
    if(group==="词汇与拼写")return "单词与拼写";
    if(group==="识字与书写"&&/书写|写字|生字/.test(text))return "错别字";
    if(Object.hasOwn(miniLessons,group))return group as Topic;
  }
  if(!manual?.length&&item.subject==="英语"&&[q.studentAnswer,q.expectedAnswer].every(v=>/^[a-zA-Z]{2,24}$/.test(v.trim())))return "单词与拼写";
  return "其他错题";
}

export function buildReviewBooks(items:MistakeView[]){
  const seen=new Set<string>(),books=new Map<string,ReviewBook>();
  for(const item of items){
    if(seen.has(item.id)||item.origin==="practice"||item.provenance?.kind==="practice"||item.question.verdict!=="wrong"||isSignatureRecord(item.question))continue;
    seen.add(item.id);
    const topic=topicFor(item),subject=item.subject;
    const key=subject+"-"+topic;
    const book=books.get(key)??{subject,topic,lesson:miniLessons[topic],items:[] as MistakeView[]};
    book.items.push({...item,question:gradingDisplayQuestion(item.question)});
    books.set(key,book);
  }
  return [...books.values()].sort((a,b)=>Number(a.topic==="其他错题")-Number(b.topic==="其他错题")||b.items.length-a.items.length);
}

// Highlight only a short differing span. Long explanations and sentences stay intact.
export function changedSpan(answer:string,other:string){
  if(!answer||!other||answer===other||![answer,other].every(t=>/^[a-zA-Z'-]{1,32}$|^[\u3400-\u9fff]{1,12}$/.test(t)))return [answer,"",""];
  let start=0,end=0;
  const n=Math.min(answer.length,other.length);
  while(start<n&&answer[start]===other[start])start++;
  while(end<n-start&&answer.at(-1-end)===other.at(-1-end))end++;
  return [answer.slice(0,start),answer.slice(start,answer.length-end),answer.slice(answer.length-end)];
}
