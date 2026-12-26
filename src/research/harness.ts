import type {Evidence, Expert, Phase, ResearchInput, ResearchResult, SearchLog, Strategy} from '../contracts.ts'
import {chat, CapacityError, ContextLimitError, parseJSON, type Chat, type Turn, type ToolCall, type completeJSON} from '../server/model.ts'
import {readWeb, webSearch, searchEnabled} from '../server/search.ts'
import {focus, editorSkill, crossSkill, independentSkill, searchSkill} from './skills.ts'
import {protocol} from './protocol.ts'

export type Options = {
  complete?:typeof completeJSON|null
  chat?:Chat
  search?:typeof webSearch|null
  read?:typeof readWeb
  signal?:AbortSignal
  onTool?:()=>void
  progress?:(message:string)=>void
  strategy?:Strategy
  studioBudget?:{calls?:number;tools?:number;ms?:number}
  beforeRequest?:(phase:unknown)=>void
  toolsRemaining?:()=>number
  limits?:Partial<Record<Phase,number>>
  audit?:(h:Harness)=>void
}
type Actor=Expert|'editor'
export const labels={business:'商业情报',macro:'宏观政策',fundamental:'企业基本面',editor:'主编'}
export type Obj=Record<string,unknown>
export function object(v:unknown):Obj {
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error('需要 JSON 对象')
  return v as Obj
}
export function text(v:unknown) {
  if(typeof v!=='string'||!v.trim()||/<think|https?:\/\/|建议(?:买入|卖出|清仓|加仓)/i.test(v))
    throw Error('请检查空字段、链接或交易指令')
  return v.trim()
}
const time=(s:string)=>new Date(Date.parse(s)+28800000).toISOString().slice(0,19).replace('T',' ')
const tools=[
  {type:'function',function:{name:'search',description:'检索公开网页，可用多种语言和 site:、after:、before:、lang:。返回带编号的材料。',parameters:{
    type:'object',properties:{query:{type:'string'},purpose:{type:'string',description:'要核实的问题'}},required:['query']}}},
  {type:'function',function:{name:'read',description:'按材料编号读取原文。可给关键词定位，或从 offset 字符处继续。',parameters:{
    type:'object',properties:{id:{type:'string'},keyword:{type:'string'},offset:{type:'integer',minimum:0}},required:['id']}}},
]
const budgets={independent:10,discussion:4,editor:5,question:5}

// 缓存限本期。每个会话各自维护可见材料和引用编号。
export class Harness {
  input:ResearchInput
  options:Options
  findings:Pick<ResearchResult,'originals'|'sections'|'messages'|'meeting'>={sections:[],messages:[]}
  initial:Evidence[]
  rows:Evidence[]=[]
  warnings:string[]=[]
  logs:SearchLog[]=[]
  private sequence=0
  nextSequence(){return ++this.sequence}
  search?:typeof webSearch
  private searches=new Map<string,Promise<Evidence[]>>()
  private pages=new Map<string,Promise<Evidence>>()
  constructor(input:ResearchInput,options:Options) {
    this.input=input
    this.options=options
    if(input.mode==='live')this.search=options.search===undefined?(searchEnabled()?webSearch:undefined):options.search??undefined
    this.initial=this.add(input.evidence.filter(e=>!e.symbols.length||input.holdings.some(h=>e.symbols.includes(h.symbol))))
  }
  private add(items:Evidence[]) {
    const cutoff=Math.min(Date.parse(this.input.date+'T23:59:59.999+08:00'),this.input.asOf?Date.parse(this.input.asOf):Infinity)
    const found=new Set<Evidence>()
    for(const row of items){
      if(!row.id||row.mode!==this.input.mode||!(Date.parse(row.publishedAt)<=cutoff)||
        (row.url&&!/^https?:\/\//i.test(row.url)))continue
      let item=this.rows.find(r=>r.id===row.id||r.url&&r.url===row.url)
      if(!item){item=structuredClone(row);this.rows.push(item)}
      else if(item.excerptOnly&&!row.excerptOnly&&item.url===row.url)Object.assign(item,{...row,id:item.id})
      found.add(item)
    }
    return [...found]
  }
  reuse(query:string,ids:string[]){
    const rows=this.rows.filter(row=>ids.includes(row.id))
    if(rows.length)this.searches.set(query.trim().replace(/\s+/g,' ').toLowerCase(),Promise.resolve(rows))
  }
  async lookup(query:string){
    const key=query.trim().replace(/\s+/g,' ').toLowerCase()
    if(!this.search||!key||key.length>500||/https?:\/\/|sk-[\w-]{10,}|[\w.-]+@[\w.-]+\.\w+|[\u0000-\u001f]/i.test(query))throw Error()
    const cached=this.searches.get(key)
    if(cached)return {rows:await cached,cache:true}
    const job=this.search(query,this.options.signal).then(list=>this.add(list.slice(0,5)))
    this.searches.set(key,job)
    try{return {rows:await job,cache:false}}catch(e){this.searches.delete(key);throw e}
  }
  async page(row:Evidence) {
    if(!row.excerptOnly)return
    if(!this.search||!row.url)throw Error()
    let job=this.pages.get(row.id)
    if(!job){
      job=(this.options.read??readWeb)(row,this.options.signal)
      this.pages.set(row.id,job)
    }
    try{
      const fresh=await job
      if(fresh.id!==row.id||fresh.mode!==row.mode||fresh.url!==row.url||fresh.excerptOnly)throw Error()
      Object.assign(row,fresh)
    }catch(e){this.pages.delete(row.id);throw e}
  }
}

export class Session {
  harness:Harness
  role:Actor
  stage:Phase
  rows:Evidence[]
  private remaining:number
  private readOnly:boolean
  constructor(h:Harness,role:Actor,stage:Phase,rows:Evidence[],toolsEnabled:boolean|'read'=true){
    this.readOnly=toolsEnabled==='read'
    this.harness=h
    this.role=role
    this.stage=stage
    this.rows=[...rows]
    this.remaining=toolsEnabled?Math.min(budgets[stage],h.options.limits?.[stage]??budgets[stage]):0
  }
  code(id:string) {
    const i=this.rows.findIndex(e=>e.id===id)
    if(i<0)throw Error('引用未在本轮出现')
    return 'E'+(i+1)
  }
  encode=<T extends {evidenceIds:string[]}>(item:T)=>({...item,evidenceIds:item.evidenceIds.map(id=>this.code(id))})
  private find(id:unknown) {
    const m=/^\[?E?(\d+)\]?$/i.exec(String(id).trim())
    const row=m&&this.rows[Number(m[1])-1]
    if(!row)throw Error('材料编号无效，请核对本次可见的 E 编号')
    return row
  }
  refs(raw:unknown,required=true) {
    if(!required&&raw==null)return []
    if(!Array.isArray(raw)||(required&&!raw.length))throw Error('需要实际引用的 evidenceIds 数组')
    return [...new Set(raw.map(id=>{
      const row=this.find(id)
      if(row.excerptOnly)throw Error(this.code(row.id)+' 只有摘要，请读取正文或换用已核实的材料')
      return row.id
    }))]
  }
  // 只清理与结构化引用一致的内联标记，保留正文，虚构编号仍退修。
  prose(value:unknown,ids:string[]) {
    if(typeof value!=='string')return text(value)
    const clean=value.replace(/[【[(（]\s*E\d+(?:\s*[,，、;；]\s*E\d+)*\s*[】\])）]|\[\d{1,3}\]/gi,tag=>{
      for(const code of tag.match(/E?\d+/gi)??[]){
        if(!ids.includes(this.find(code).id))throw Error('正文标记与 evidenceIds 不一致')
      }
      return ''
    })
    return text(clean)
  }
  copy(v:Obj,required=true) {
    const evidenceIds=this.refs(v.evidenceIds,required)
    const summary=this.prose(v.summary,evidenceIds),full=this.prose(v.full,evidenceIds)
    return {summary,full,evidenceIds}
  }
  private describe(row:Evidence,limit:number) {
    return {id:this.code(row.id),title:row.title,source:row.source,publishedAt:row.supplied?'用户提交，发布时间待核实':time(row.publishedAt),url:row.url,
      excerptOnly:row.excerptOnly,text:row.text.slice(0,limit),document:row.body?.text.slice(0,limit),
      length:(row.body?.text??row.text).length}
  }
  private async execute(call:ToolCall) {
    const {role,stage,harness:h}=this
    const log:SearchLog={sequence:h.nextSequence(),role,stage,tool:call.function.name,query:'',purpose:'',ids:[],status:'未执行'}
    if(this.remaining--<=0||(h.options.toolsRemaining?.()??1)<=0)return {error:'本次调查已到上限，请据已有材料交付'}
    h.logs.push(log)
    log.status='正在查询'
    try {
      const args=object(JSON.parse(call.function.arguments))
      if(!this.readOnly&&call.function.name==='search'&&typeof args.query==='string'){
        log.purpose=typeof args.purpose==='string'?args.purpose.slice(0,150):'搜索公开资料'
        const {rows,cache}=await h.lookup(args.query)
        log.query=args.query
        log.status=(cache?'复用 · ':'')+rows.length+' 条结果'
        for(const row of rows)if(!this.rows.includes(row))this.rows.push(row)
        log.ids=rows.map(r=>r.id)
        return {results:rows.map(r=>this.describe(r,1000))}
      }
      if(call.function.name==='read'){
        const row=this.find(args.id)
        log.purpose='阅读《'+row.title+'》'
        log.ids=[row.id]
        await h.page(row)
        const body=row.body?.text??row.text
        const keyword=typeof args.keyword==='string'?args.keyword.slice(0,100):''
        let start=Number.isSafeInteger(args.offset)?Math.max(0,Number(args.offset)):0
        if(keyword){
          const pos=body.toLowerCase().indexOf(keyword.toLowerCase(),start)
          if(pos<0)return {error:log.status='正文中未找到该词'}
          start=Math.max(0,pos-1000)
        }
        log.status='原文 · '+start+'–'+Math.min(start+7500,body.length)
        return {id:args.id,start,length:body.length,content:body.slice(start,start+7500)}
      }
    }catch{/* 不回显工具异常、密钥或不合法的参数 */}
    log.status='工具不可用或参数无效'
    return {error:log.status}
  }
  async run<T>(context:Obj,parse:(v:Obj)=>T,instruction?:string):Promise<T>{
    const {role,stage,harness:h}=this
    const {date,asOf,holdings}=h.input
    const system=instruction??[role==='editor'?editorSkill:focus[role],h.search?searchSkill:'',
      stage==='independent'?independentSkill:stage==='discussion'?crossSkill:'',protocol(stage)].filter(Boolean).join('\n\n')
    const limit=Math.max(120,Math.min(6000,Math.floor(18000/Math.max(1,this.rows.length))))
    const cited=new Set(Array.isArray(context.sections)?context.sections.flatMap(s=>s.evidenceIds):[])
    const companies=holdings.map(({name,symbol,group})=>({name,symbol:symbol.startsWith('@')?undefined:symbol,group:group??'held'}))
    const packet={date,asOf:asOf&&time(asOf),holdings:companies,stage,role,...context,
      evidence:this.rows.map(r=>this.describe(r,cited.has(this.code(r.id))?Math.max(850,limit):limit))}
    const messages:Turn[]=[{role:'system',content:system},{role:'user',content:JSON.stringify(packet)}]
    let effort:'high'|'max'|'off'=stage==='editor'?'max':'high'
    let correction:Obj|undefined,attempt=0
    const attempts=stage==='editor'?4:3
    while(attempt<attempts){
      h.options.signal?.throwIfAborted()
      h.options.beforeRequest?.(context.phase)
      this.remaining=Math.min(this.remaining,h.options.toolsRemaining?.()??this.remaining)
      let draft:unknown
      try{
        if(h.options.complete){
          draft=await h.options.complete(system,JSON.stringify({...packet,correction}),effort==='off'?'high':effort)
        }else{
          const available=this.remaining<=0?[]:h.search&&!this.readOnly?tools:this.rows.length?[tools[1]]:[]
          const answer=await (h.options.chat??chat)(messages,available,effort,h.options.signal)
          h.options.signal?.throwIfAborted()
          if(answer.tool_calls?.length){
            if(!available.length||answer.tool_calls.length>20)throw Error('无效工具调用')
            // 同一轮推理字段只随原会话回传，绝不写入报告、进度或日志。
            messages.push(answer)
            for(const call of answer.tool_calls){
              h.options.signal?.throwIfAborted()
              const logCount=h.logs.length
              const output=await this.execute(call)
              h.options.signal?.throwIfAborted()
              if(h.logs.length>logCount)h.options.onTool?.()
              messages.push({role:'tool',tool_call_id:call.id,content:JSON.stringify(output)})
            }
            if(this.remaining<=0){
              // 结束工具循环。让最终请求只接收工具产物，避免模型在无工具时继续输出调用标记。
              const results=messages.filter(m=>m.role==='tool').map(m=>JSON.parse(m.content!))
              messages.splice(0,messages.length,
                {role:'system',content:instruction??[role==='editor'?editorSkill:focus[role],protocol(stage)].join('\n')},
                {role:'user',content:JSON.stringify({...packet,results,correction,task:'调查已结束。根据现有资料提交最终 JSON。'})})
            }
            continue
          }
          draft=parseJSON(answer.content??'')
        }
      }catch(e){
        if(e instanceof CapacityError)throw e
        if(e instanceof ContextLimitError){
          if(effort==='off'||!e.message.startsWith('输出'))throw e
          h.warnings.push(labels[role]+'首稿超过输出容量，已舍弃并请求精简重写')
          effort='off'
          this.remaining=0
          attempt++
          messages.push({role:'user',content:'上次稿件超出容量，请聚焦最重要的变化，精简后提交完整 JSON。'})
          continue
        }
        const status=e instanceof Error&&/^模型请求未成功，HTTP \d+$/.test(e.message)?e.message:'请求或 JSON 格式异常'
        h.warnings.push(labels[role]+' · '+status)
        if(/HTTP 40[0123]/.test(status)||++attempt>=2)break
        messages.push({role:'user',content:'请返回符合协议的完整 JSON 对象。'})
        continue
      }
      h.options.signal?.throwIfAborted()
      try{return parse(object(draft))}
      catch(error){
        const feedback=error instanceof Error?error.message.slice(0,900):'请复核引用'
        h.warnings.push(labels[role]+'第'+(++attempt)+'稿退修 · '+feedback)
        if(context.phase==='audit'){
          // 重试从原始候选稿开始，避免把格式错误的验算回复误当作待审文稿。
          correction={feedback,task:'仅修复你自己的核对记录格式。审查对象始终是 draft 正文，不要将本条提示或返回格式视为稿件问题。'}
          messages.splice(0,messages.length,{role:'system',content:system},{role:'user',content:JSON.stringify({...packet,correction})})
          continue
        }
        correction={feedback,priorDraft:draft,task:attempt===attempts-1?
          '最后一次校对。删去未获证据支持的具体数字与推断，保留有依据的事实及影响。只用有效编号，提交完整 JSON。':
          '请核对依据，修正后重新提交完整 JSON。'}
        messages.push({role:'user',content:JSON.stringify(correction)})
      }
    }
    throw Error(labels[role]+'未返回通过核验的结果')
  }
}
