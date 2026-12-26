import {randomUUID} from 'node:crypto'
import {experts,type Evidence,type Security,type Expert} from '../contracts.ts'
import {names,mentioned,type Study,type Author,type Artifact,type Topic,type Entry,type Run,type Step} from '../studio.ts'
import {Harness, Session, object, text, type Options, type Obj} from './harness.ts'
import {Discussion,followups,prose,similar,speech,tasks,type Job} from './studio-flow.ts'
import {EditorialError,reviewDraft} from './editor-check.ts'
import {studioProtocol} from './studio-protocol.ts'
import {instruction} from './studio-prompts.ts'
import {changed,shortTitle,returnToBase,sourceReply} from './studio-context.ts'
import {demoResearch} from './demo.ts'
import {demoTurn} from './studio-demo.ts'
import {CapacityError} from '../server/model.ts'
import {publicPage} from '../server/search.ts'

export interface Room extends Topic {
  pendingInput?:number
  mode:'demo'|'live'
  sources:Evidence[]
  background?:{portfolio:Security[]; entries:{author:string;text:string;evidenceIds:string[]}[]}
}
function list(value:unknown):string[] {
  return Array.isArray(value)?value.filter((x):x is string=>typeof x==='string'&&!!x.trim()).slice(0,12).map(x=>prose(x).slice(0,400)):[]
}
function study(v:Obj,prior:Study):Study {
  return {goal:typeof v.goal==='string'&&v.goal.trim()?prose(v.goal).slice(0,300):prior.goal,
    constraints:list(v.constraints??prior.constraints),changes:list(v.changes),open:list(v.open??prior.open)}
}
function output(v:Obj,s:Session,previous:Study,required:boolean) {
  const refs=s.refs(v.evidenceIds,false)
  // 保存成果内的局部编号。后续重新排布检索材料不会改变旧版本的引用。
  const clean=(raw:unknown)=>text(raw).replace(/\[(E?\d+)(?:\s+(第\s*\d+\s*页))?\]/gi,(_,code,page)=>{
    const [id]=s.refs([code])
    if(!refs.includes(id))refs.push(id)
    return (page?'（'+page+'）':'')+'['+(refs.indexOf(id)+1)+']'
  })
  const markdown=required||v.markdown?clean(v.markdown):''
  const message=speech(clean(v.message))
  const chart=Array.isArray(v.chart)?v.chart.flatMap(p=>p&&typeof p.label==='string'&&Number.isFinite(p.percent)?
    [{label:p.label.slice(0,50),percent:p.percent as number}]:[]).slice(0,10):[]
  return {title:markdown?prose(v.title).slice(0,120):'',markdown,revision:prose(v.revision||message),message,chart,
    evidenceIds:refs,state:study(v,previous),unchanged:v.unchanged===true,unresolved:v.unresolved===true}
}
function visibleOutputs(room:Room) {
  // 即使一条研究线已经多轮没有被要求更新，也保留其最近的成果。
  const latest=new Map(room.artifacts.map(a=>[a.series,a]))
  return [...latest.values()]
}
function renderPacket(room:Room,session:Session,review?:Artifact){
  const codes=new Map(session.rows.map((e,i)=>[e.id,'E'+(i+1)]))
  const code=(id:string)=>codes.get(id)
  const ids=(a:string[])=>a.map(code).filter(Boolean)
  const recent=visibleOutputs(room)
  const disputed=new Set(room.runs?.flatMap(r=>r.steps.filter(s=>s.kind==='challenge'&&s.state!=='answered').map(s=>s.targetVersion??(s.targetEntry===undefined?undefined:room.entries[s.targetEntry]?.artifact))))
  const encode=(a:Artifact)=>({output:a.id,title:a.title,author:a.author,status:disputed.has(a.id)?'有待核实的质疑':a.series.startsWith('draft')?'专家意见，非事实来源':'已交付',version:a.version,scenario:a.scenario,conditions:a.study?.constraints,
    markdown:a.markdown.replace(/\[(\d+)\]/g,(_,n)=>'['+(code(a.evidenceIds[Number(n)-1])??'历史材料')+']').slice(0,review===a?18000:4200),
    evidenceIds:ids(a.evidenceIds),chart:a.chart})
  const {origin,background}=room
  return {study:room.study,review:review&&encode(review),portfolioAtPublication:background?.portfolio,
    origin:origin&&{...origin,evidenceIds:ids(origin.evidenceIds)},
    daily:background?.entries.map(e=>({...e,evidenceIds:ids(e.evidenceIds)})),
    conversation:room.entries.map((e,entry)=>({entry,intent:e.intent,replyTo:e.replyTo,author:e.author,target:e.target,text:e.author==='user'?e.text:e.text.replace(/\[E?\d+\]/gi,''),evidenceIds:ids(e.evidenceIds??[]),
      attachment:e.attachment&&code(e.attachment)})).filter(e=>e.entry>=room.entries.length-16||room.entries.at(-1)?.replyTo===e.entry),
    priorOutputs:recent.filter(a=>a!==review).map(encode),
    supplied:session.rows.filter(e=>e.supplied).map(e=>({id:code(e.id),note:'用户提供，日期为提交时间，发布日未知。核对原文，禁止视为独立佐证。',content:(e.body?.text??e.text).slice(0,3500)}))}
}

export async function conduct(room:Room,options:Options,now:()=>string,save:()=>void) {
  const signal=options.signal!
  const run=room.runs!.at(-1)!
  const current=room.entries[run.start]
  const quick=sourceReply(room,current)
  if(quick){room.entries.push(quick);run.reason='已定位原始材料';return}
  const linked=current.replyTo===undefined?undefined:room.entries[current.replyTo]
  const back=returnToBase(current.text)
  const review=room.artifacts.find(a=>a.id===(current.review??linked?.artifact??(back?undefined:room.current)))??room.artifacts.findLast(a=>a.series==='main')
  if(back&&review?.study&&review.series==='main'){
    room.current=review.id;room.study=review.study
    postBase()
    return
  }
  function postBase(){
    room.entries.push({author:'editor',text:'已回到基准情景。'+(review?.conclusion??''),reuse:review?.id,at:now(),evidenceIds:review?.evidenceIds})
    run.reason='回到基准情景'
  }
  const maxCalls=options.studioBudget?.calls??36
  const maxTools=options.studioBudget?.tools??24
  const remaining=()=>Math.max(0,maxTools-run.tools)
  const strategy=run.strategy
  const demo=room.mode==='demo'
  const asOf=now()
  const input={date:new Date(Date.parse(asOf)+28800000).toISOString().slice(0,10),asOf,holdings:room.holdings,
    evidence:[] as Evidence[],mode:room.mode}
  if(demo&&!room.sources.some(e=>e.id==='company'))room.sources.push(...(await demoResearch(input)).evidence)
  signal.throwIfAborted()
  const reusable=room.entries.filter(e=>Date.parse(asOf)-Date.parse(e.at)<30*60000)
    .flatMap(e=>e.tools??[]).filter(t=>t.query&&t.ids.length&&!t.status.startsWith('复用')).slice(-12)
  const priority=new Set([...reusable.flatMap(t=>t.ids),...(review?.evidenceIds??[]),...(room.origin?.evidenceIds??[]),
    ...(room.background?.entries.flatMap(e=>e.evidenceIds)??[]),...(linked?.evidenceIds??[]),...room.entries.slice(-16).flatMap(e=>e.evidenceIds??[]),...visibleOutputs(room).flatMap(a=>a.evidenceIds),...room.entries.slice(-12).flatMap(e=>e.attachment?[e.attachment]:[])])
  input.evidence=room.sources.filter((s,i)=>priority.has(s.id)||i>=room.sources.length-32).map(e=>({...e,symbols:[]}))
  const localOnly=/不(?:要|做|需|用)?(?:额外|再)?(?:联网|搜索|检索)|只(?:用|看|依据|根据|使用)(?:已有|现有|附件|这些材料)/.test(current.text)
  const h=new Harness(input,{...options,search:localOnly?null:options.search,strategy,toolsRemaining:remaining,beforeRequest:phase=>{
    if(run.calls>=maxCalls||phase==='work'&&run.calls>=maxCalls-4)throw new EditorialError('本轮研究已用完可用预算，未完成的工作已保留。')
    run.calls++
    save()
  },onTool:()=>{
    run.tools++
    const log=h.logs.at(-1)!
    room.progress=names[log.role as Author]+' · '+(log.purpose||log.query||log.status)
    flush()
  }})
  if(!/刷新|重新搜索|重新检索|最新消息/.test(current.text)){
    for(const t of reusable)h.reuse(t.query,t.ids)
  }
  let logStart=0
  function flush(){
    signal.throwIfAborted()
    for(const row of h.rows){
      const i=room.sources.findIndex(e=>e.id===row.id)
      if(i>=0)room.sources[i]=row
      else room.sources.push(row)
      room.materials[row.id]=row.title
    }
    room.pendingTools=h.logs.slice(logStart).map(({query,purpose,status,ids})=>({query,purpose,status,ids}))
    save()
  }
  function post(e:Omit<Entry,'at'>) {
    signal.throwIfAborted()
    const tools=h.logs.slice(logStart).map(({query,purpose,status,ids})=>({query,purpose,status,ids}))
    logStart=h.logs.length
    room.entries.push({...e,at:now(),tools})
    if(e.author!=='system'&&e.author!=='user'&&!room.authors.includes(e.author))room.authors.push(e.author)
    flush()
  }
  const links=[...current.text.matchAll(/https:\/\/[^\s，。；！、【】《》“”<>"]+/gi)].slice(0,3)
  for(const [url] of links){
    signal.throwIfAborted()
    if(!remaining()||!h.search||!URL.canParse(url)||!publicPage(new URL(url))){
      post({author:'system',text:'当前无法读取此链接，请粘贴关键原文或上传附件。'})
      continue
    }
    const row:Evidence={id:randomUUID(),source:'用户链接',supplied:true,mode:'live',kind:'news',symbols:[],url,
      text:'原文尚未核实',title:new URL(url).hostname,publishedAt:asOf,fetchedAt:asOf,excerptOnly:true}
    const found=h.rows.find(e=>e.url===url)
    if(!found)h.rows.push(row)
    room.progress='正在读取 '+row.title
    flush()
    run.tools++
    try{await h.page(found??row)}catch{/* 保留未读取标记 */}
    post({author:'system',text:row.title+((found??row).excerptOnly?' 暂时无法读取，已标为待核实。':' 已读取原文。'),attachment:(found??row).id})
  }
  const team=room.audience==='team'
  const requested=mentioned(current.text).filter((r):r is Expert=>experts.includes(r as Expert))
  const flow=new Discussion(run)
  const roundStart=room.entries.length
  let scenario=current.intent==='scenario'||!back&&!!review?.scenario
  let state=returnToBase(current.text)?room.baseStudy??room.study:room.study
  const original=state
  const scope=(v:Obj)=>{
    if(v.intent==='scenario')scenario=true
    if(v.intent==='research'&&current.intent==='scenario'&&!review?.scenario&&!/假设|假如|如果|若是/.test(current.text))scenario=false
    if(current.intent!=='scenario'&&v.intent==='lead')current.intent='lead'
    if(scenario)current.intent='scenario'
  }
  function trace(role:Author,kind:Step['kind'],task:string):Step{
    const step:Step={role,kind,task,state:'active',source:run.start}
    run.steps.push(step)
    return step
  }
  function reply(author:Author,v:Obj,s:Session,step:Step){
    const r=output(v,s,state,false)
    step.state='answered';step.response=room.entries.length;step.evidenceIds=r.evidenceIds
    post({author,text:r.message,replyTo:current.replyTo,evidenceIds:r.evidenceIds})
    run.reason='已有材料可以直接回答'
  }
  function prepare(author:Author,phase:string,job?:Job){
    signal.throwIfAborted()
    const online=phase!=='plan'&&phase!=='revise'&&phase!=='final'&&remaining()>0
    room.progress=names[author]+(phase==='plan'?'正在读你的问题':phase==='final'?'正在整理结论':phase==='revise'?'正在修订':job?.priority?'正在回应同事':'正在查证')
    flush()
    const session=new Session(h,author,'question',h.rows,online)
    const packet={...renderPacket(room,session,review),phase,responseFormat:studioProtocol(phase),study:state,assignment:job?.task??current.text,from:job?.from,
      userIntent:current.intent,quote:current.quote,replyTo:current.replyTo,requests:job?.steps,
      priorGaps:room.runs?.at(-2)?.steps.filter(t=>t.state==='open'||t.state==='cancelled').map(t=>t.task),
      pending:flow.pending.map(({role,task})=>({role,task})),requested,
      unresolved:[...flow.unresolved],discussion:run.steps.filter(t=>t.kind==='challenge'||t.kind==='question'),
      alreadySearched:room.entries.flatMap(e=>e.tools?.map(t=>t.query||t.purpose)??[]).filter(Boolean).slice(-18)}
    const prompt=instruction(author,phase,online&&!!h.search)
    if(demo)h.options.complete=async(_,raw)=>demoTurn(room,session,JSON.parse(raw).phase,signal)
    return {session,packet,prompt}
  }
  if(team){
    const step=trace('editor','plan',current.text)
    const {session,packet,prompt}=prepare('editor','plan')
    const plan=await session.run(packet,v=>{
      const direct=v.intent==='question'||v.direct===true||!v.jobs&&v.answer
      const work=tasks(v.jobs)
      const value=v.answer?{...v,message:v.answer}:v
      if(direct)output(value,session,state,false)
      else if(!Array.isArray(v.jobs))throw Error('需要分工列表或直接回答')
      return {raw:value,work,direct,message:speech(value.message),state:study(value,state)}
    },prompt)
    signal.throwIfAborted()
    if(plan.direct&&!requested.length&&current.intent!=='review')return reply('editor',plan.raw,session,step)
    scope(plan.raw)
    state=plan.state
    step.state='answered'
    const originalAuthor=current.review?review?.author:linked?.author
    if(originalAuthor&&originalAuthor!=='editor'&&originalAuthor!=='user'&&originalAuthor!=='system'&&current.intent==='review'){
      const reviewers=plan.work.filter(j=>j.role!==originalAuthor)
      flow.plan(reviewers.length?reviewers:[{role:originalAuthor==='business'?'fundamental':'business',task:current.text}],run.start)
    }else flow.plan(plan.work,run.start)
    for(const role of requested)if(!flow.pending.some(j=>j.role===role))flow.plan([{role,task:current.text}],run.start)
    if(run.strategy==='round-robin'&&flow.pending.length){
      for(const role of experts)if(!flow.pending.some(j=>j.role===role))
        flow.plan([{role,task:'从你的专长检查是否遗漏重要信息。'}],run.start)
    }
    if(flow.pending.length){
      step.response=room.entries.length
      post({author:'editor',text:plan.message,assignments:flow.pending.map(({role,task})=>({role,task})),replyTo:current.replyTo})
    }
  }
  function publish(author:Author,r:ReturnType<typeof output>,finished:boolean,job?:Job,check?:Artifact['check']){
    signal.throwIfAborted()
    const series=finished?(scenario?'scenario':'main'):'draft-'+author+(scenario?'-scenario':'')
    const previous=room.artifacts.filter(a=>a.series===series)
    const parent=finished&&review&&(review.series===series||scenario&&!previous.length)?review:previous.at(-1)
    const version=finished?room.artifacts.filter(a=>['main','scenario'].includes(a.series)).length+1:previous.length+1
    const doc:Artifact={id:randomUUID(),series,scenario,version,parent:parent?.id,author,check,study:r.state,conclusion:r.message,
      title:r.title,markdown:r.markdown,revision:r.revision,chart:r.chart,createdAt:now(),evidenceIds:r.evidenceIds}
    const base=previous.at(-1)
    const fresh=r.markdown&&changed(base,doc,original,r.unchanged)
    if(fresh){
      room.artifacts.push(doc)
      if(doc.version>1)room.revisions++
    }
    if(finished){
      if(scenario)room.baseStudy??=room.artifacts.findLast(a=>a.series==='main')?.study??original
      else room.baseStudy=r.state
      room.study={...r.state,open:[...new Set([...r.state.open,...flow.unresolved])]}
      if(!fresh)room.study.changes=[]
      room.current=fresh?doc.id:base?.id
      if(!scenario||!room.artifacts.some(a=>a.series==='main'))room.title=shortTitle(room.study.goal)
    }
    const trigger=job?.steps.find(t=>t.source!==undefined&&t.source!==run.start)
    const replyTo=trigger?.source??(finished?current.replyTo:undefined)
    const target=replyTo===undefined?undefined:room.entries[replyTo]?.author
    const index=room.entries.length
    post({author,text:r.message,target:target==='user'||target==='system'||target===author?undefined:target,replyTo,
      artifact:fresh?doc.id:undefined,reuse:!fresh&&r.markdown?base?.id:undefined,evidenceIds:r.evidenceIds,study:finished?room.study:undefined})
    return index
  }
  let noProgress=0
  async function research(){
    while(flow.pending.length){
      if(room.pendingInput!==undefined)return
      if(run.calls>=maxCalls-4||noProgress>=experts.length){
        run.reason=noProgress>=experts.length?'没有新增信息':'研究预算已用完，保留交付和终审额度'
        flow.stop(run.reason)
        break
      }
      const job=flow.next()!
      try{
        const {session,packet,prompt}=prepare(job.role,'work',job)
        const result=await session.run(packet,v=>v.pass===true?null:{
          ...output(v,session,state,false),questions:followups(v,room.artifacts,room.entries)
        },prompt)
        signal.throwIfAborted()
        if(!result){
          noProgress++
          flow.finish(job,undefined,[],'本次未补充新的依据')
          if(logStart<h.logs.length)post({author:'system',text:names[job.role]+'查阅了资料，没有新的补充。'})
          continue
        }
        const oldIndex=room.entries.findLastIndex((e,i)=>i>=roundStart&&e.author===job.role&&similar(e.text,result.message)&&
          JSON.stringify(e.evidenceIds)===JSON.stringify(result.evidenceIds))
        const duplicate=oldIndex>=0&&(!result.markdown||room.artifacts.find(a=>a.id===room.entries[oldIndex].artifact)?.markdown===result.markdown)
        const idx=duplicate?oldIndex:publish(job.role,result,false,job)
        const entry=room.entries[idx]
        flow.finish(job,idx,result.evidenceIds,result.message,result.unresolved)
        state={...state,open:[...new Set([...state.open,...result.state.open])]}
        let progress=(!duplicate&&!entry.reuse)||!!entry.artifact
        for(const q of result.questions){
          const same=!duplicate&&!entry.target&&similar(entry.text,q.task)
          const trigger=same?idx:room.entries.length
          const accepted=flow.add(job.role,q,trigger,'question',result.evidenceIds.slice().sort().join(','))
          if(!accepted){
            const step=run.steps.at(-1)!
            step.source=idx
            if(step.state==='open')state={...state,open:[...new Set([...state.open,q.task])]}
            continue
          }
          if(q.role==='editor')state={...state,open:[...state.open,q.task]}
          if(same)entry.target=q.role
          else post({author:job.role,target:q.role,text:q.task,replyTo:q.entry,review:q.review?.id,evidenceIds:result.evidenceIds})
          progress=true
        }
        noProgress=progress?0:noProgress+1
        flush()
      }catch(error){
        signal.throwIfAborted()
        if(error instanceof CapacityError)throw error
        flow.finish(job,undefined,[],'没有得到可核对的答复',true)
        post({author:'system',text:names[job.role]+'未能交付，本项保留为待核实。'})
      }
    }
  }
  const author=team?'editor':room.audience as Author
  const phase=team?'final':'solo'
  let final:ReturnType<typeof output>|undefined
  let lastSession:Session
  let finalStep:Step
  for(;;){
    await research()
    signal.throwIfAborted()
    if(room.pendingInput!==undefined)return
    finalStep=trace(author,phase,current.text)
    const {session,packet,prompt}=prepare(author,phase)
    lastSession=session
    const result=await session.run(packet,v=>{
      if(v.intent==='question'&&!current.review){output(v,session,state,false);return {type:'reply' as const,v}}
      const jobs=team?tasks(v.jobs):[]
      if(jobs.length&&!v.markdown)return {type:'assign' as const,jobs,message:speech(v.message)}
      return {type:'doc' as const,doc:output(v,session,state,true),v}
    },prompt)
    signal.throwIfAborted()
    if(result.type==='reply')return reply(author,result.v,session,finalStep)
    if(result.type==='doc'){
      scope(result.v)
      final=result.doc
      break
    }
    finalStep.state='answered'
    flow.plan(result.jobs,run.start,'followup')
    if(!flow.pending.length||run.calls>=maxCalls-5){
      flow.stop('补查未完成')
      for(const j of result.jobs)flow.unresolved.add(j.task)
      const last=prepare(author,'revise')
      lastSession=last.session
      final=await last.session.run(last.packet,v=>output(v,last.session,state,true),last.prompt)
      break
    }
    for(const j of flow.pending)for(const step of j.steps)step.source=room.entries.length
    post({author,text:result.message,assignments:result.jobs})
  }
  let check:Artifact['check']
  if(author==='editor'){
    for(let attempt=0;attempt<2;attempt++){
      room.progress=attempt?'主编正在复查修订稿':'主编正在对照原文和计算'
      const auditStep=trace('editor','audit','核对原文、条件与计算')
      flush()
      let decision
      try{
        decision=await reviewDraft(lastSession,final,{question:current.text,originalQuestion:room.entries.find(e=>e.author==='user')?.text,
          conditions:final.state.constraints,goal:state.goal,scenario,quote:current.quote,discussion:run.steps.filter(t=>t.kind==='challenge'||t.state==='open'),
          unresolved:[...flow.unresolved]},attempt>0)
      }catch(error){
        signal.throwIfAborted()
        if(error instanceof CapacityError)throw error
        throw new EditorialError('主编未能完成证据与逻辑核对，已有成果已保留。')
      }
      auditStep.evidenceIds=final.evidenceIds
      auditStep.explanation=decision.issues.length?'发现需要修正的结论':decision.check.note
      auditStep.state=decision.issues.length?'open':'answered'
      if(!decision.issues.length){check=decision.check;break}
      if(attempt)throw new EditorialError('修订后仍有疑点，主编暂未发布终稿。'+decision.issues[0].slice(0,140))
      if(team&&decision.jobs.length){
        post({author,text:'这部分还需要补证，我请同事对照原文再看一下。',assignments:decision.jobs})
        flow.plan(decision.jobs,room.entries.length-1,'audit')
        await research()
      }
      const fix=trace('editor','revise','根据核对结果修订')
      if(room.pendingInput!==undefined)return
      const {session,packet,prompt}=prepare(author,'revise')
      const codes=final.evidenceIds.map(id=>session.code(id))
      const recode=(s:string)=>s.replace(/\[(\d+)\]/g,(_,n)=>'['+codes[Number(n)-1]+']')
      const {title,revision,chart,message,markdown}:ReturnType<typeof output>=final
      const draft:Obj={title,revision,chart,message:recode(message),markdown:recode(markdown),evidenceIds:codes}
      final=await session.run({...packet,issues:decision.issues,draft},v=>output(v,session,state,true),prompt+'\n逐项修正后交付完整成果。证据不足时缩小结论并留下待核实问题。')
      lastSession=session
      fix.state='answered';auditStep.state='answered';auditStep.explanation='候选稿已退回修订'
    }
  }
  finalStep.response=room.entries.length;finalStep.state='answered';finalStep.evidenceIds=final.evidenceIds
  for(const step of run.steps.filter(t=>t.state==='queued'&&t.role==='editor')){
    step.response=room.entries.length;step.state='answered';step.explanation=final.message;step.evidenceIds=final.evidenceIds
  }
  publish(author,final,true,undefined,check)
  run.reason??=flow.unresolved.size?'仍有待核实问题':'研究完成，暂无新增任务'
}
