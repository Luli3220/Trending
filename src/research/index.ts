import {chapters,experts, type Action, type Decision, type Expert, type Message, type Report, type ReportSection, type ResearchInput, type ResearchResult, type Role} from '../contracts.ts'
import {modelEnabled} from '../server/model.ts'
import {Harness, Session, labels, text, object, type Options} from './harness.ts'
import {checkReport,review} from './check.ts'

type Draft=ReportSection & {role:Expert}
type Event={role:Expert;triggerIds:string[]}
const actions:Action[]=['ASK','INVITE','CHALLENGE','SUPPORT','REVISE']
const targeted=(action:Action)=>['ASK','INVITE','CHALLENGE'].includes(action)

export async function independent(h:Harness,role:Expert):Promise<Draft|undefined>{
  const session=new Session(h,role,'independent',h.initial)
  return session.run({},v=>{
    if(v.action==='PASS'&&!v.title){
      h.warnings.push(labels[role]+' · '+text(v.summary))
      return
    }
    return {role,title:text(v.title),...session.copy(v)}
  })
}

async function morning(h:Harness,sections:Draft[],messages:Message[]){
  const strategy=h.options.strategy??'dynamic'
  const decisions:Decision[]=[]
  const queue:Event[]=[]
  const open=new Set<string>()
  const participants=sections.map(s=>s.role)
  const max=6
  const enqueue=(role:Expert,id:string)=>{
    const waiting=queue.find(q=>q.role===role)
    if(waiting)waiting.triggerIds.push(id)
    else queue.push({role,triggerIds:[id]})
  }
  async function respond({role,triggerIds}:Event){
    const session=new Session(h,role,'discussion',h.rows)
    try{
      const response=await session.run({triggerIds,sections:sections.map(session.encode),messages:messages.map(session.encode)},v=>{
        if(v.action==='PASS')return
        const action=actions.find(a=>a===v.action)
        if(!action)throw Error('请指定讨论动作')
        const request=typeof v.request==='string'&&v.request.trim()?text(v.request):undefined
        const target=targeted(action)||request?participants.find(r=>r===v.target&&r!==role):undefined
        if(!target&&targeted(action))throw Error('请指定在场的另一位专家')
        const title=action==='REVISE'?text(v.title):undefined
        return {action,target,title,request,...session.copy(v,!targeted(action))}
      })
      return {role,triggerIds,response}
    }catch{
      h.warnings.push(labels[role]+'本次复核未完成')
      return {role,triggerIds,failed:true}
    }
  }
  function accept({role,triggerIds,response,failed}:Awaited<ReturnType<typeof respond>>){
    const decision:Decision={role,triggerIds,outcome:failed?'复核失败':response?'已回应':'无补充'}
    decisions.push(decision)
    if(!response)return
    const id='m'+(messages.length+1)
    decision.messageId=id
    const msg:Message={id,role,triggerIds,stage:'discussion',sequence:h.nextSequence(),...response}
    messages.push(msg)
    const {action,target,title,request,...copy}=response
    if(action==='REVISE'){
      Object.assign(sections.find(s=>s.role===role)!,{title,...copy,messageId:id})
      decision.outcome='修订原稿'
    }
    if(target){
      enqueue(target,id)
      open.add(id)
    }
    if(!targeted(action)){
      // 接到补证后，最初提问的人有机会重新评估自己的稿件。
      for(const trigger of triggerIds){
        const request=messages.find(m=>m.id===trigger)!
        if(open.delete(trigger)&&request.role!==target&&request.action&&targeted(request.action)){
          enqueue(request.role as Expert,id)
        }
      }
    }
  }
  let stop='仅一份可用研究，跳过晨会'
  if(participants.length>1){
    h.options.progress?.('研究晨会 · 交叉阅读独立研究')
    if(strategy==='dynamic'){
      // 所有人读取同一批原稿，静默退出不生成发言。随后只调度有触发事件的人。
      await Promise.all(participants.map(role=>respond({role,triggerIds:[]}).then(accept)))
    }
    while(decisions.length<max&&(strategy==='round-robin'||queue.length)){
      const i=strategy==='round-robin'?participants[decisions.length%participants.length]:queue[0].role
      const event=queue.find(e=>e.role===i)
      if(event)queue.splice(queue.indexOf(event),1)
      h.options.progress?.('研究晨会 · '+labels[i]+'正在复核'+(event?'其他专家提出的问题':'研究成果'))
      accept(await respond(event??{role:i,triggerIds:[]}))
    }
    stop=strategy==='round-robin'?'固定轮询结束':queue.length?'达到讨论上限':open.size?'暂无新增回应，保留待核实问题':'没有新的调查请求'
  }
  const pending=[...new Set([...open,...queue.flatMap(e=>e.triggerIds)])]
  if(pending.length)h.warnings.push('晨会仍有待复核内容，见 '+pending.join('、'))
  return {strategy,decisions,stop,pending}
}

export async function runResearch(input:ResearchInput,options:Options={}):Promise<ResearchResult>{
  if(options.complete===null||(!options.complete&&!options.chat&&(input.mode==='demo'||!modelEnabled()))){
    if(input.mode==='demo')return (await import('./demo.ts')).demoResearch(input)
    throw Error('真实日报需要启用模型，未生成替代文章')
  }
  const h=new Harness(input,options)
  options.audit?.(h)
  if(!h.initial.length&&!h.search)throw Error('没有可供核验的材料')
  let finished=0
  options.progress?.('三位专家正在独立研究持有与关注的公司')
  const drafts=await Promise.all(experts.map(async role=>{
    try{
      const draft=await independent(h,role)
      if(draft)h.findings.sections.push(draft)
      return draft
    }
    catch{h.warnings.push(labels[role]+'未通过复核，未采纳其稿件')}
    finally{options.progress?.('独立研究 · 已完成 '+(++finished)+' / '+experts.length)}
  }))
  const sections=drafts.filter((s):s is Draft=>!!s)
  if(!sections.length)throw Error('所有专家均未通过复核或未找到可引用的发现')
  const messages:Message[]=sections.map((s,i)=>{
    s.messageId='m'+(i+1)
    return {...s,id:s.messageId,stage:'independent',sequence:h.nextSequence()}
  })
  const originals=structuredClone(sections)
  h.findings={originals,sections,messages}
  const meeting=await morning(h,sections,messages)
  h.findings.meeting=meeting
  options.progress?.('主编正在选题、补证与核对原稿')
  return editReport(h,originals,sections,messages,meeting)
}

export async function editReport(h:Harness,originals:ReportSection[],sections:ReportSection[],messages:Message[],meeting:NonNullable<ResearchResult['meeting']>){
  const input=h.input
  const session=new Session(h,'editor','editor',h.rows)
  const latest=sections.map(s=>s.messageId)
  const context={validMessageIds:messages.filter(m=>latest.includes(m.id)||m.stage==='discussion'&&m.action!=='REVISE').map(m=>m.id),
    originals:originals.map(session.encode),messages:messages.map(m=>{
      // 原稿和当前稿已有全文。按 id 关联，避免传输两份内容，保留所有中间发言。
      if(m.stage==='independent'||latest.includes(m.id))return {id:m.id,role:m.role,stage:m.stage,action:m.action,triggerIds:m.triggerIds,target:m.target,request:m.request}
      return session.encode(m)
    }),
    sections:sections.map(session.encode),meeting}
  const result=await session.run(context,v=>{
    if(!Array.isArray(v.paragraphs)||!v.paragraphs.length)throw Error('需要有引用的正文 paragraphs')
    const notes:string[]=[]
    // 每个段落保留模型首选的原文。只有长正文逐字相同才合并转载，避免误合并同题报道。
    const byId=new Map<string,string>()
    const selected=new Map<string,string>()
    function uniqueSources(ids:string[]){
      return [...new Set(ids.map(id=>{
        const key=byId.get(id)
        if(!key)return id
        if(!selected.has(key))selected.set(key,id)
        return selected.get(key)!
      }))]
    }
    const insights=v.paragraphs.map((item,index)=>{
      const p=object(item),evidenceIds=session.refs(p.evidenceIds)
      const value=String(p.chapter??'').trim().toLowerCase()
      const chapter=chapters.find(c=>[c.id,c.title,c.number,Number(c.number).toString(),c.number+' '+c.title].includes(value))?.id
      if(!chapter)throw Error('第'+(index+1)+'段请选择 chapter：business、macro 或 fundamental')
      const fact=session.prose(p.text,evidenceIds)
      const messageIds=Array.isArray(p.messageIds)?p.messageIds.filter((id):id is string=>context.validMessageIds.includes(id)):[]
      if(Array.isArray(p.messageIds)&&messageIds.length!==p.messageIds.length)
        notes.push('已略去失效的发言链接，原发言仍可在讨论中查看。')
      let rates
      if(Array.isArray(p.rates)&&p.rates.length>=2){
        try{
          rates=p.rates.slice(0,6).map(raw=>{
            const rate=object(raw),label=text(rate.label),percent=rate.percent,ids=session.refs(rate.evidenceIds)
            if(typeof percent!=='number'||!Number.isFinite(percent)||label.length>60||!ids.every(id=>evidenceIds.includes(id))||
              review(label+' '+percent+'%',h.rows.filter(e=>ids.includes(e.id)),input.date,input.holdings).length)throw Error()
            return {label,percent,evidenceIds:ids}
          })
        }catch{h.warnings.push('一组对照数据未通过数值或引用核验，已省略图表。')}
      }
      return {chapter,title:p.title?text(p.title):'',fact,reading:'',caveat:'',evidenceIds,messageIds,rates}
    })
    insights.sort((a,b)=>chapters.findIndex(c=>c.id===a.chapter)-chapters.findIndex(c=>c.id===b.chapter))
    const leadEvidenceIds=session.refs(v.leadEvidenceIds)
    for(const e of h.rows){
      const content=(e.body?.text??e.text).replace(/\s+/g,'')
      if(!e.excerptOnly&&content.length>=180&&content.length<80000)byId.set(e.id,content)
    }
    const brief=session.prose(v.brief,leadEvidenceIds)
    const lead=uniqueSources(leadEvidenceIds)
    for(const p of insights){
      p.evidenceIds=uniqueSources(p.evidenceIds)
      for(const row of p.rates??[])row.evidenceIds=uniqueSources(row.evidenceIds)
    }
    const answer:ResearchResult={headline:text(v.headline),brief,insights,
      leadEvidenceIds:lead,
      author:'model',sections,originals,messages,meeting,evidence:h.rows,engine:'llm',
      researchLog:h.logs,warnings:h.warnings}
    // 模糊匹配只提醒阅读者，不能以此退掉一份有原文依据的日报。
    h.warnings.push(...new Set([...notes,...checkReport(answer,input.date,input.holdings)]))
    return answer
  })
  // 展示编号按阅读顺序排列，不受并行搜索完成顺序影响。
  const order=new Set([...(result.leadEvidenceIds??[]),...result.insights!.flatMap(p=>p.evidenceIds),...h.rows.map(r=>r.id)])
  const lookup=new Map(h.rows.map(e=>[e.id,e]))
  result.evidence=[...order].map(id=>lookup.get(id)!)
  return result
}

export async function askAnalyst(report:Report,index:number,role:Role,question:string,complete?:Options['complete'],search?:Options['search'],chat?:Options['chat']){
  const point=report.insights?.[index]
  if(!point||!question.trim())throw Error('无效的追问')
  const input={...report,date:search?new Date(Date.now()+28800000).toISOString().slice(0,10):report.date}
  const h=new Harness(input,{complete,search:search??null,chat})
  const session=new Session(h,role==='market'||role==='sentiment'?'business':role,'question',h.rows)
  const answer=await session.run({question,point:session.encode(point),reportDate:report.date},v=>session.copy(v))
  return {role,title:'追问',...answer,extra:h.rows.filter(e=>!report.evidence.some(x=>x.id===e.id)),search:h.logs,warnings:h.warnings}
}
