import type {Action,Evidence,Message,Report,ReportSection,ResearchInput,ResearchResult,Role,SearchLog} from '../contracts.ts'
import {completeJSON,modelEnabled,ContextLimitError} from '../server/model.ts'
import {webSearch,searchEnabled} from '../server/search.ts'
import {prepare} from './briefing.ts'
import {checkReport,review} from './check.ts'
import {EvidenceDesk,roles,unique,type Search} from './evidence.ts'
import {voice,focus,planSkill,independentSkill,crossSkill,editorSkill,speech} from './skills.ts'

type Complete=typeof completeJSON
interface ResearchOptions {complete?:Complete|null;search?:Search|null;progress?:(message:string)=>void}
type Obj=Record<string,unknown>
function object(v:unknown):Obj{
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error('需要 JSON 对象')
  return v as Obj
}
function text(v:unknown){
  if(typeof v!=='string'||!v.trim()||/<think|https?:\/\/|建议(?:买入|卖出|清仓|加仓)/i.test(v))throw Error('请检查字段缺失、链接或交易指令')
  return v.trim()
}
const label={macro:'政策',market:'行情',fundamental:'基本面',sentiment:'舆情',editor:'主编'}
const actions:Action[]=['PASS','AGREE','ASK','INVITE','CHALLENGE','SEARCH','REVISE','SUPPORT']
const regularSearch=()=>searchEnabled()?webSearch:null
const localTime=(time:string)=>new Date(Date.parse(time)+8*3600_000).toISOString().slice(0,19).replace('T',' ')

// Evidence IDs are contiguous inside each individual request. No global ID can
// accidentally refer to another analyst's private set of documents.
function packet(rows:Evidence[],input:ResearchInput){
  const code=(id:string)=>'E'+(rows.findIndex(e=>e.id===id)+1)
  const encode=(ids:string[])=>ids.filter(id=>rows.some(e=>e.id===id)).map(code)
  const evidence=rows.map((e,i)=>({
    id:'E'+(i+1),kind:e.kind,title:e.title,source:e.source,url:e.url,symbols:e.symbols,
    publishedAt:localTime(e.publishedAt),retrievedAt:localTime(e.fetchedAt),baseline:e.baseline,
    text:e.text,document:e.body?.text,locator:e.body?.locator,
    related:e.relatedId?encode([e.relatedId]):undefined,
  }))
  function refs(value:unknown,required=true){
    if(!Array.isArray(value)||(!value.length&&required))throw Error('请填写实际引用的 evidenceIds 数组')
    const ids=value.map(id=>{
      const match=typeof id==='string'?/^\[?E?(\d+)\]?$/i.exec(id.trim()):null
      const row=match?rows[Number(match[1])-1]:rows.find(r=>r.id===id)
      if(!row)throw Error('材料编号无效，只能引用 evidence 中实际存在的 id')
      return row.id
    })
    const paired=rows.flatMap(e=>ids.includes(e.id)&&e.relatedId&&rows.some(r=>r.id===e.relatedId)?[e.relatedId]:[])
    return unique([...ids,...paired])
  }
  function read(v:Obj,required=true){
    const evidenceIds=refs(v.evidenceIds??[],required)
    const summary=text(v.summary),full=text(v.full)
    if(required||evidenceIds.length){
      const issues=review([v.title,summary,full].join('\n'),rows.filter(r=>evidenceIds.includes(r.id)),input.date,input.holdings)
      if(issues.length)throw Error(issues.join('。'))
    }
    return {summary,full,evidenceIds}
  }
  const effectiveDates=rows.flatMap(e=>e.body?.kind==='policy'?
    [...e.body.text.matchAll(/自(\d{4})年(\d{1,2})月(\d{1,2})日起(?:执行|实施|施行|生效)/g)].map(m=>{
      const date=[m[1],m[2].padStart(2,'0'),m[3].padStart(2,'0')].join('-')
      return {id:code(e.id),date,status:date<=input.date?'已到执行日期':'尚未到执行日期'}
    }):[])
  return {encode,refs,read,context:{date:input.date,mode:input.mode,holdings:input.holdings,profiles:input.dossiers,
    previous:input.previous,changes:input.changes,effectiveDates,evidence}}
}

// One author's bad citation never switches another analyst to a scripted answer.
async function request<T>(complete:Complete,instruction:string,context:Obj,parse:(v:Obj)=>T,log:string[],name:string){
  let correction:Obj|undefined
  for(let i=0;i<3;i++){
    let answer:unknown
    try{answer=await complete(voice+'\n'+instruction,JSON.stringify({...context,correction}),context.stage==='editor'?'max':'high')}
    catch(error){
      if(error instanceof ContextLimitError){
        log.push(name+' · '+error.message)
        throw error
      }
      log.push(name+'请求或 JSON 格式异常')
      if(i>0)break
      continue
    }
    try{return parse(object(answer))}
    catch(err){
      const feedback=err instanceof Error?err.message:'未通过复核'
      log.push(name+'第'+(i+1)+'稿退修 · '+feedback)
      correction={feedback,priorDraft:answer,task:'只纠正有问题的证据、口径或格式，重新提交完整 JSON。数字若无依据则舍弃，不得改造数据。'}
    }
  }
  throw Error(name+'未返回通过核验的结果')
}

async function investigate(role:Role,desk:EvidenceDesk,query:string,purpose:string,logs:SearchLog[],warnings:Set<string>){
  if(/https?:\/\/|sk-[\w-]{12,}|[\w.-]+@[\w.-]+\.\w+/.test(query)||Array.from(query).length>10000)
    throw Error('搜索词含非公开信息或超过接口容量')
  const found=await desk.investigate(query,role,'lookup',warnings)
  logs.push({role,query,purpose,ids:found.evidenceIds,status:found.summary})
  return found
}
async function discover(input:ResearchInput,role:Role,rows:Evidence[],desk:EvidenceDesk,complete:Complete,
  logs:SearchLog[],warnings:Set<string>,checks:string[],question?:string){
  const context={...packet(rows,input).context,stage:'discovery',role,question}
  const plan=await request(complete,focus[role]+planSkill,context,v=>{
    if(typeof v.query!=='string')throw Error('缺少 query')
    return {query:v.query.trim(),purpose:text(v.purpose)}
  },checks,label[role]+'检索计划')
  if(!plan.query){
    logs.push({role,...plan,ids:[],status:'材料已足，未联网'})
    return rows
  }
  const result=await investigate(role,desk,plan.query,plan.purpose,logs,warnings)
  return [...new Set([...rows,...desk.rows.filter(e=>result.evidenceIds.includes(e.id))])]
}

export async function askAnalyst(report:Report,index:number,role:Role,question:string,complete=completeJSON,search?:Search){
  const point=report.insights?.[index]
  if(!point||!roles.includes(role)||!question.trim())throw Error('无效的追问')
  const research={...report,date:search?new Date(Date.now()+8*3600_000).toISOString().slice(0,10):report.date}
  const desk=new EvidenceDesk(research,search)
  let rows=[...new Set([...desk.rows.filter(e=>point.evidenceIds.includes(e.id)),...desk.forRole(role)])]
  const logs:SearchLog[]=[],warnings=new Set<string>()
  if(search&&report.mode==='live')rows=await discover(research,role,rows,desk,complete,logs,warnings,[],question)
  if(!rows.length)throw Error('没有可引用的材料')
  const p=packet(rows,research)
  const reply=await request(complete,focus[role]+speech+'回答指定问题。只引用本轮可见材料。用户的前提也需要核实。',
    {...p.context,stage:'question',role,question,point:point.fact,asOf:search?new Date().toISOString():report.createdAt},v=>p.read(v),[],label[role])
  return {role,title:'追问',...reply,extra:desk.rows.filter(e=>!report.evidence.some(x=>x.id===e.id)),search:logs,warnings:[...warnings]}
}

export async function runResearch(input:ResearchInput, options:ResearchOptions={}):Promise<ResearchResult>{
  const complete=options.complete===undefined?(modelEnabled()?completeJSON:null):options.complete
  if(!complete){
    if(input.mode==='demo')return (await import('./demo.ts')).demoResearch(input)
    throw Error('真实日报需要启用模型，未生成替代文章')
  }
  const search=input.mode==='live'?(options.search===undefined?regularSearch():options.search):null
  const desk=new EvidenceDesk(input,search??undefined)
  const {bridges,evidence}=prepare({...input,evidence:desk.rows})
  desk.rows=evidence
  if(!evidence.length)throw Error('没有可供核验的材料')
  const warnings=new Set<string>(),checks:string[]=[],logs:SearchLog[]=[]
  const progress=options.progress??(()=>{})
  let finished=0
  progress(search?'四位专家正在确定检索问题':'正在阅读本期材料')
  const byRole=roles.map(role=>({role,rows:desk.forRole(role)}))
  const drafts=await Promise.all(byRole.map(async({role,rows})=>{
    if(search){
      try{rows=await discover(input,role,rows,desk,complete,logs,warnings,checks)}
      catch{warnings.add(label[role]+'未完成自主检索，使用已取得的材料研究')}
      progress(label[role]+'正在分析 '+rows.length+' 份材料 · 已完成 '+finished+'/'+roles.length)
    }
    if(!rows.length){warnings.add(label[role]+'没有材料，跳过本轮');return}
    const p=packet(rows,input)
    try{
      return await request(complete,focus[role]+independentSkill,
        {...p.context,stage:'independent',role},v=>({role,title:text(v.title),...p.read(v)}),checks,label[role])
    }catch{warnings.add(label[role]+'未通过复核，未采纳该专家稿件')}
    finally{finished++;progress('独立研究已完成 '+finished+'/'+roles.length+' · 汇总研究依据')}
  }))
  const sections:ReportSection[]=drafts.filter((s):s is ReportSection=>!!s)
  if(!sections.length)throw Error('所有专家均未通过复核，未生成替代文章')
  const messages:Message[]=sections.map(({role,full,summary,evidenceIds},i)=>({id:'m'+(i+1),stage:'independent',role,full,summary,evidenceIds}))
  const nextId=()=>'m'+(messages.length+1)
  const queue:{role:Role;trigger?:Message}[]=sections.map(s=>({role:s.role}))
  const turns=new Map<Role,number>()
  function enqueue(role:Role,trigger:Message){
    const pending=queue.find(q=>q.role===role)
    if(pending)pending.trigger=trigger
    else if((turns.get(role)??0)<2&&sections.some(s=>s.role===role))queue.push({role,trigger})
  }
  for(let turn=0;turn<6&&queue.length&&sections.length>1;turn++){
    const {role,trigger}=queue.shift()!
    turns.set(role,(turns.get(role)??0)+1)
    progress('交叉复核 · '+label[role]+'分析师正在核对第 '+(turn+1)+' 条发言')
    const p=packet(desk.rows,input)
    const context={...p.context,stage:'discussion',role,triggerId:trigger?.id,
      messages:messages.map(m=>({...m,evidenceIds:p.encode(m.evidenceIds)}))}
    try{
      const response=await request(complete,focus[role]+speech+crossSkill,context,v=>{
        const action=actions.find(a=>a===v.action)
        if(!action)throw Error('请填写有效 action')
        const target=roles.find(r=>r===v.target&&r!==role)
        if(!target&&['ASK','INVITE','CHALLENGE'].includes(action))throw Error('需要指定其他分析师')
        return {...p.read(v,action==='SUPPORT'||action==='REVISE'),action,target,
          title:action==='REVISE'?text(v.title??v.summary):undefined,
          query:action==='SEARCH'?text(v.query??v.summary):undefined}
      },checks,label[role]+'复核')
      const {title,...rest}=response
      const msg:Message={id:nextId(),role,stage:'discussion',...rest}
      messages.push(msg)
      if(msg.query){
        msg.target='search'
        const answer=await investigate(role,desk,msg.query,msg.summary,logs,warnings)
        answer.id=nextId()
        messages.push(answer);enqueue(role,answer)
      }else if(msg.action==='REVISE'){
        Object.assign(sections.find(s=>s.role===role)!,{title,summary:msg.summary,full:msg.full,evidenceIds:msg.evidenceIds})
      }else if(response.target&&['ASK','INVITE','CHALLENGE'].includes(msg.action!))enqueue(response.target,msg)
    }catch{warnings.add(label[role]+'本轮复核未完成，未采纳新发言')}
  }
  const p=packet(desk.rows,input)
  const context={...p.context,stage:'editor',sections:sections.map(s=>({...s,evidenceIds:p.encode(s.evidenceIds)})),
    messages:messages.map(m=>({...m,evidenceIds:p.encode(m.evidenceIds)}))}
  progress('主编正在根据 '+desk.rows.length+' 份材料选题、撰写和核对原稿')
  return await request(complete,editorSkill,context,v=>{
    if(!Array.isArray(v.paragraphs)||!v.paragraphs.length)throw Error('需要有引用的正文 paragraphs')
    const insights=v.paragraphs.map(item=>{
      const a=object(item),fact=text(a.text)
      return {title:'',fact,reading:'',caveat:'',evidenceIds:p.refs(a.evidenceIds)}
    })
    const answer:ResearchResult={headline:text(v.headline),brief:text(v.brief),insights,
      leadEvidenceIds:p.refs(v.leadEvidenceIds),watch:Array.isArray(v.watch)?v.watch.map(text):[],
      author:'model',sections,messages,evidence:desk.rows,engine:'llm',bridges,
      researchLog:logs,dossiers:input.dossiers,warnings:[...warnings,...checks],
      ...(input.previous?{previousDate:input.previous.date}:{})}
    const problems=checkReport(answer,input.date,input.holdings)
    if(problems.length)throw Error(problems.join('。'))
    return answer
  },checks,'主编')
}
