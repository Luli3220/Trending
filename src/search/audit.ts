import { createHash } from 'node:crypto'
import type { Evidence, Security } from '../contracts.ts'
import { industryHeadline } from '../data/live.ts'
import { dateCN } from '../data/model.ts'
import { issuerMatches, type Dossier } from './profile.ts'

export function sales(text:string) {
  for(const page of text.split(/(?=【第\d+页】)/)) {
    const compact=page.replace(/\s/g,'')
    if (!compact.includes('产量销量') || (compact.match(/累计同比/g)??[]).length<2) continue
    const columns='本月去年同期本年累计去年累计累计同比'
    if (/本月|去年同期/.test(compact) && !compact.includes(columns+columns)) continue
    const line=/合计\s+((?:[\d,]+\s+){4}[-+−]?\d+(?:\.\d+)?%\s+(?:[\d,]+\s+){4}[-+−]?\d+(?:\.\d+)?%)/.exec(page)
    if (!line) continue
    const values=line[1].split(/\s+/).slice(5)
    if(!values.slice(0,4).every(v=>/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(v))) continue
    const [current,prior,total,priorTotal,cumulative]=values.map(v=>Number(v.replace(/[,％%]/g,'').replace('−','-')))
    if(!prior || !priorTotal || ![current,prior,total,priorTotal].every(Number.isSafeInteger)
       || Math.abs(100*(total/priorTotal-1)-cumulative)>.015) continue
    const yoy=Number(((current/prior-1)*100).toFixed(2))
    return {current,prior,total,priorTotal,cumulative,yoy,row:line[0],page:Number(page.match(/【第(\d+)页】/)?.[1]??1)}
  }
}

type Item=Pick<Evidence,'id'|'source'|'title'|'url'|'publishedAt'|'symbols'|'kind'> & {reason:string}
export type Candidate={key:string;lead:Item;others:Item[];score:number;excerpt:string;fresh:boolean;related?:Pick<Evidence,'title'|'url'>;check?:ReturnType<typeof sales>}
export type Audit={input:number;merged:number;discarded:Item[];events:Candidate[]}
const day=(e:Item|Evidence)=>dateCN(Date.parse(e.publishedAt))
const period=(v:string)=>v.normalize('NFKC').replace(/\s/g,'').match(/(\d{4})年(\d{1,2})月产销快报/)?.slice(1).map(Number).join('-')
const revision=/更正|修订|补充|更新|修訂|補充/
const canon=(e:Item|Evidence)=>(e.kind==='filing'?e.title.replace(/^.{1,12}[:：]/,''):e.title)
  .normalize('NFKC').replace(/[\p{P}\s]/gu,'').toLowerCase()

function classify(e:Evidence,d:Dossier,now:number):[number,string] {
  const age=now-Date.parse(e.publishedAt)
  if(!e.title || !Number.isFinite(age) || age<0) return [0,'缺少标题或时间异常']
  if(e.kind==='filing'){
    if(revision.test(e.title))return [105,'更正或补充文件单列，需复核旧版']
    if(period(e.title))return [100,'发行人月度产销']
    if(/投资者|业绩|重大|回购|分红|收购|预告|交付|季度报告/.test(e.title))return [90,'重要披露']
    return [65,'发行人代码匹配']
  }
  if(e.kind==='policy'){
    if(age>365*86400_000 && age<=760*86400_000 && e.body && e.topic==='汽车以旧换新'
      && /20\d\d年汽车以旧换新/.test(e.title))return [35,'上年政策，仅用于跨年对照']
    if(age>365*86400_000)return [0,'旧版政策仅供补证']
    if(d.topic && e.title.includes(d.topic)) return [80,'档案政策 · '+d.topic+'，需核对适用条件']
    return /汽车|车辆|乘用车|以旧换新/.test(e.title) ? [70,'行业政策，需核对适用条件'] : [0,'未命中行业或档案主题']
  }
  if(e.kind==='news' && e.mode==='live'){
    if(age>86400_000) return [0,'快讯超过 24 小时']
    if(issuerMatches(d.issuerId,e.title)) return [94,'命中发行人名称']
    const brand=d.facts.find(f=>f.kind==='品牌' && e.title.includes(f.term) && /车|销量|发布|交付|新能源|电池|智驾/.test(e.title))
    if(brand) return [92,'档案品牌 · '+brand.term+'，需核实主体']
    const peer=d.group?.peers.find(name=>e.title.includes(name))
    if(peer) return [53,'档案同行 · '+peer+'，仅供比较']
    if(!industryHeadline(e.title)) return [0,'标题未命中持仓、品牌或行业']
    return [58,'汽车行业背景，不能视作公司事实']
  }
  if(e.kind==='community')return [45,'公开讨论或热度，仅供观察']
  return e.kind==='quote'?[85,'持仓对应市场']:[60,'行业观察']
}

function similar(a:string,b:string) {
  if (Math.min(a.length,b.length)<12 || (a.match(/\d+/g)??[]).join()!==(b.match(/\d+/g)??[]).join()) return false
  if ((a.match(/增|降|跌|涨|减|升|否|不|未|无|停|取消/g)??[]).join()!==(b.match(/增|降|跌|涨|减|升|否|不|未|无|停|取消/g)??[]).join()) return false
  const grams=(v:string)=>new Set(Array.from(v.slice(1),(_,i)=>v.slice(i,i+2)))
  const x=grams(a),y=grams(b)
  return 2*[...x].filter(t=>y.has(t)).length/(x.size+y.size)>=.88
}
function duplicate(a:Candidate,b:Item) {
  const v=a.lead
  if(v.kind!==b.kind) return
  if(b.kind==='filing' && (revision.test(b.title)||revision.test(v.title)) && canon(b)!==canon(v))return
  if(b.url && [v,...a.others].some(r=>r.url===b.url))return '同一原文'
  if(b.kind==='filing' && period(b.title) && period(b.title)===period(v.title) && !revision.test(b.title+v.title))
    return '同一发行人、同月产销披露'
  if(day(v)!==day(b))return
  if(b.kind==='filing' && v.symbols[0]===b.symbols[0] && v.source!==b.source && canon(v)===canon(b))return '同市场同日同标题'
  if(b.kind==='news' && (canon(v)===canon(b)||similar(canon(v),canon(b))))return '同日相同或近似快讯'
}

// 只比同口径的个人报废更新条款。任一文件缺正文或条件对不上时不推算差额。
export function comparePolicies(current:Evidence,rows:Evidence[]) {
  const year=current.title.match(/(20\d\d)年汽车以旧换新补贴实施细则/)?.[1]
  if (!year || current.body?.kind!=='policy' || /征求意见|草案/.test(current.title)) return ''
  const prior=rows.find(e=>e.kind==='policy' && e.body?.kind==='policy' &&
    e.title.includes((Number(year)-1)+'年汽车以旧换新') && !/征求意见|草案/.test(e.title))
  const now=current.body.text.replace(/\s/g,'')
  const then=prior?.body?.text.replace(/\s/g,'')??''
  const rate=now.match(/报废[^。，；]{0,40}并购买新能源乘用车的，按新车销售价格（价税合计[^）]*）的(\d+(?:\.\d+)?%)给予补贴[^。；]{0,40}最高(\d+(?:\.\d+)?万元)/)
  const fixed=then.match(/报废[^。；]{0,100}并购买新能源乘用车[^。；]{0,40}补贴(\d+(?:\.\d+)?万元)/)
  if (!rate || !fixed) return ''
  return {prior:prior!,text:'跨年对照 · 报废换购新能源乘用车，'+(Number(year)-1)+'年定额'+fixed[1]+'，'+year+'年按含税价'+rate[1]+'，上限'+rate[2]+'。须分别满足当年资格，不能直接推算企业利润。\n'}
}

export function screen(rows:Evidence[],d:Dossier,held:Security[],now:number,prior:string[]=[]){
  const audit:Audit={input:0,merged:0,discarded:[],events:[]}
  const candidates:Evidence[]=[]
  const symbols=held.filter(h=>h.issuerId===d.issuerId).map(h=>h.symbol)
  // 优先用有正文的披露作代表，A/H 同表尽量选已能复算的中文版本。
  const weight=(e:Evidence)=>Number(!!e.body)*2+Number(e.kind==='filing' && !e.symbols[0]?.endsWith('.HK'))
  for(const e of [...rows].sort((a,b)=>weight(b)-weight(a))){
    if(e.symbols.length && !e.symbols.some(s=>(e.kind==='filing'?d.listings:symbols).includes(s)))continue
    if(e.topic && e.topic!=='汽车以旧换新' && e.topic!==d.topic)continue
    audit.input++
    const [score,reason]=classify(e,d,now)
    const {id,title,kind,url,source,publishedAt}=e
    const item:Item={id,title,kind,source,symbols:e.symbols,publishedAt,reason,...(url?{url}:{})}
    if(!score){audit.discarded.push(item);continue}
    let mergeReason:string|undefined
    const match=audit.events.find(g=>(mergeReason=duplicate(g,item)))
    if(match && mergeReason){
      match.others.push({...item,reason:mergeReason})
      audit.merged++
      continue
    }
    const monthly=kind==='filing' && !revision.test(title) && period(title)
    const identity=monthly || [canon(e),day(e),kind==='news'?'':e.symbols[0],kind==='filing'?null:url??id]
    const key=createHash('sha256').update(JSON.stringify([d.issuerId,kind,identity])).digest('hex').slice(0,24)
    const check=kind==='filing' && /产销/.test(title) && e.body ? sales(e.body.text) : undefined
    const data=check ? d.name+'《'+title+'》第'+check.page+'页，销量合计 '+check.current+' 辆，上年同期 '+check.prior+
      ' 辆，复算单月同比 '+check.yoy+'%，年内累计同比 '+check.cumulative+'%。\n':''
    const comparison=kind==='policy'?comparePolicies(e,rows):''
    const note=kind==='news' || kind==='policy'?reason+'。\n':''
    const text=data+(comparison?comparison.text:'')+note+e.text
    audit.events.push({key,lead:item,others:[],score,excerpt:text.slice(0,1050),fresh:!prior.includes(key),
      ...(comparison?{related:{title:comparison.prior.title,url:comparison.prior.url}}:{}),...(check?{check}:{})})
    candidates.push({...e,text,...(comparison?{relatedId:comparison.prior.id}:{}),symbols:kind==='filing'?symbols:e.symbols})
  }
  audit.events.sort((a,b)=>b.score-a.score || b.lead.publishedAt.localeCompare(a.lead.publishedAt))
  const byId=new Map(candidates.map(e=>[e.id,e]))
  return {audit,evidence:audit.events.map(g=>byId.get(g.lead.id)!)}
}
