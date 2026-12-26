import {randomUUID} from 'node:crypto'
import {experts,type Evidence,type Security,type Expert} from '../contracts.ts'
import {names,mentioned,type Study,type Author,type Artifact,type Topic,type Entry} from '../studio.ts'
import {Harness, Session, object, text, type Options, type Obj} from './harness.ts'
import {Discussion,followups,prose,similar,speech,tasks,type Job} from './studio-flow.ts'
import {EditorialError,reviewDraft} from './editor-check.ts'
import {instruction} from './studio-prompts.ts'
import {demoResearch} from './demo.ts'
import {demoTurn} from './studio-demo.ts'
import {CapacityError} from '../server/model.ts'
import {publicPage} from '../server/search.ts'

export interface Room extends Topic {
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
  const clean=(raw:unknown)=>text(raw).replace(/\[(E?\d+)\]/gi,(_,code)=>{
    const [id]=s.refs([code])
    if(!refs.includes(id))refs.push(id)
    return '['+(refs.indexOf(id)+1)+']'
  })
  const markdown=required||v.markdown?clean(v.markdown):''
  const message=speech(clean(v.message))
  const chart=Array.isArray(v.chart)?v.chart.flatMap(p=>p&&typeof p.label==='string'&&Number.isFinite(p.percent)?
    [{label:p.label.slice(0,50),percent:p.percent as number}]:[]).slice(0,10):[]
  return {title:markdown?prose(v.title).slice(0,120):'',markdown,revision:prose(v.revision||message),message,chart,
    evidenceIds:refs,state:study(v,previous)}
}
function visibleOutputs(room:Room) {
  // 即使一条研究线已经多轮没有被要求更新，也保留其最近的成果。
  const latest=new Map(room.artifacts.map(a=>[a.series,a]))
  return [...latest.values()]
}
function renderPacket(room:Room,session:Session,review?:Artifact){
  const code=(id:string)=>session.rows.some(x=>x.id===id)?session.code(id):undefined
  const ids=(a:string[])=>a.map(code).filter(Boolean)
  const recent=visibleOutputs(room)
  const encode=(a:Artifact)=>({title:a.title,author:a.author,
    markdown:a.markdown.replace(/\[(\d+)\]/g,(_,n)=>'['+(code(a.evidenceIds[Number(n)-1])??'历史材料')+']').slice(0,review===a?18000:4200),
    evidenceIds:ids(a.evidenceIds),chart:a.chart})
  const {origin,background}=room
  return {study:room.study,review:review&&encode(review),portfolioAtPublication:background?.portfolio,
    origin:origin&&{...origin,evidenceIds:ids(origin.evidenceIds)},
    daily:background?.entries.map(e=>({...e,evidenceIds:ids(e.evidenceIds)})),
    conversation:room.entries.slice(-16).map(e=>({author:e.author,target:e.target,text:e.author==='user'?e.text:e.text.replace(/\[E?\d+\]/gi,''),evidenceIds:ids(e.evidenceIds??[]),
      attachment:e.attachment&&code(e.attachment)})),
    priorOutputs:recent.filter(a=>a!==review).map(encode),
    supplied:session.rows.filter(e=>e.supplied).map(e=>({id:code(e.id),note:'用户提供，日期为提交时间，发布日未知。核对原文，禁止视为独立佐证。',content:(e.body?.text??e.text).slice(0,3500)}))}
}

export async function conduct(room:Room,options:Options,now:()=>string,save:()=>void) {
  const signal=options.signal!
  const current=room.entries.findLast(e=>e.author==='user')!
  const review=room.artifacts.find(a=>a.id===current.review)??room.artifacts.findLast(a=>a.series==='main')
  const demo=room.mode==='demo'
  const asOf=now()
  const input={date:new Date(Date.parse(asOf)+28800000).toISOString().slice(0,10),asOf,holdings:room.holdings,
    evidence:[] as Evidence[],mode:room.mode}
  if(demo&&!room.sources.some(e=>e.id==='company'))room.sources.push(...(await demoResearch(input)).evidence)
  signal.throwIfAborted()
  const reusable=room.entries.filter(e=>Date.parse(asOf)-Date.parse(e.at)<30*60000)
    .flatMap(e=>e.tools??[]).filter(t=>t.query&&t.ids.length&&!t.status.startsWith('复用')).slice(-12)
  const priority=new Set([...reusable.flatMap(t=>t.ids),...(review?.evidenceIds??[]),...(room.origin?.evidenceIds??[]),
    ...(room.background?.entries.flatMap(e=>e.evidenceIds)??[]),...visibleOutputs(room).flatMap(a=>a.evidenceIds),...room.entries.slice(-12).flatMap(e=>e.attachment?[e.attachment]:[])])
  input.evidence=room.sources.filter((s,i)=>priority.has(s.id)||i>=room.sources.length-32).map(e=>({...e,symbols:[]}))
  const h=new Harness(input,{...options,onTool:()=>{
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
    if(!h.search||!URL.canParse(url)||!publicPage(new URL(url))){
      post({author:'system',text:'当前无法读取此链接，请粘贴关键原文或上传附件。'})
      continue
    }
    const row:Evidence={id:randomUUID(),source:'用户链接',supplied:true,mode:'live',kind:'news',symbols:[],url,
      text:'原文尚未核实',title:new URL(url).hostname,publishedAt:asOf,fetchedAt:asOf,excerptOnly:true}
    const found=h.rows.find(e=>e.url===url)
    if(!found)h.rows.push(row)
    room.progress='正在读取 '+row.title
    flush()
    try{await h.page(found??row)}catch{/* 保留未读取标记 */}
    post({author:'system',text:row.title+((found??row).excerptOnly?' 暂时无法读取，已标为待核实。':' 已读取原文。'),attachment:(found??row).id})
  }
  const team=room.audience==='team'
  const requested=mentioned(current.text).filter((r):r is Expert=>experts.includes(r as Expert))
  const flow=new Discussion()
  const roundStart=room.entries.length

  async function turn(author:Author,phase:'plan'|'solo'|'work'|'final',job?:Job){
    const task=job?.task??current.text
    const finished=phase==='solo'||phase==='final'
    const online=phase!=='plan'&&!job?.returning&&phase!=='final'
    room.progress=names[author]+(phase==='plan'?'正在读你的问题':phase==='final'?'正在整理结论':job?.returning?'正在回应同事的疑问':'正在查证')
    flush()
    const session=new Session(h,author,'question',h.rows,online)
    const packet={...renderPacket(room,session,review),phase,assignment:task,from:job?.from,
      pending:flow.pending.map(({role,task})=>({role,task})),requested,
      unresolved:[...flow.unresolved],alreadySearched:room.entries.flatMap(e=>e.tools?.map(t=>t.query||t.purpose)??[]).filter(Boolean).slice(-18)}
    const prompt=instruction(author,phase,online&&!!h.search,job?.returning)
    if(demo)h.options.complete=async(_,packet)=>demoTurn(room,session,JSON.parse(packet).phase,signal)
    if(phase==='plan'){
      const result=await session.run(packet,v=>{
        const work=tasks(v.jobs)
        if(!Array.isArray(v.jobs)||(!work.length&&(v.jobs.length||(!review&&!room.origin&&!room.artifacts.length&&!requested.length))))throw Error('请安排能回答这个问题的专家')
        return {message:speech(v.message),work,state:study(v,room.study)}
      },prompt)
      room.study=result.state
      room.title=room.study.goal.slice(0,55)
      if(current.review&&review&&review.author!=='editor'&&/复核|审查|核对|验证/.test(current.text)){
        const reviewers=result.work.filter(j=>j.role!==review.author)
        flow.plan(reviewers.length?reviewers:[{role:review.author==='business'?'fundamental':'business',task:current.text}])
      }else flow.plan(result.work)
      for(const role of requested)if(!flow.pending.some(j=>j.role===role))flow.plan([{role,task:current.text}])
      post({author:'editor',text:result.message,assignments:flow.pending.map(({role,task})=>({role,task})),study:room.study})
      return
    }

    const parse=(v:Obj)=>{
      if(!finished&&v.pass===true)return null
      const result=output(v,session,room.study,finished)
      return {...result,questions:finished||job?.returning?[]:followups(v,room.artifacts)}
    }
    const response=await session.run(packet,parse,prompt)
    if(!response){
      if(logStart<h.logs.length)post({author:'system',text:names[author]+'查阅了资料，没有新的补充。'})
      return
    }
    let result:NonNullable<ReturnType<typeof parse>>=response
    let check:Artifact['check']
    if(author==='editor'){
      // 候选稿在终审通过前不入库、不显示在群聊中。校对和修订均禁用联网工具。
      const context={question:current.text,originalQuestion:room.entries.find(e=>e.author==='user')?.text,
        conditions:room.study.constraints,goal:room.study.goal,unresolved:[...flow.unresolved]}
      for(let attempt=0;attempt<2;attempt++){
        room.progress=attempt?'主编正在复算修订后的结果':'主编正在核对计算和前后结论'
        flush()
        const {title,message,markdown,chart,revision}=result
        let decision
        try{
          decision=await reviewDraft(session,{title,message,markdown,chart,revision},context,attempt>0)
        }catch(error){
          signal.throwIfAborted()
          if(error instanceof CapacityError)throw error
          throw new EditorialError('主编未能完成计算和逻辑核对。本轮终稿暂未发布，已有成果已保留。')
        }
        if(!decision.issues.length){check=decision.check;break}
        if(attempt)throw new EditorialError('修订后仍有疑点，主编暂未发布终稿。'+decision.issues[0].slice(0,140))
        room.progress='主编正在修正有分歧的结论'
        flush()
        const revise=new Session(h,'editor','question',session.rows,false)
        const original={title,revision,chart,message,markdown,evidenceIds:result.evidenceIds.map(id=>session.code(id))}
        function recode(s:string){
          return s.replace(/\[(\d+)\]/g,(_,n)=>'['+original.evidenceIds[Number(n)-1]+']')
        }
        const repaired=await revise.run({...packet,phase:'revise',issues:decision.issues,
          draft:{...original,markdown:recode(markdown),message:recode(message)}},parse,
          instruction(author,'final',false)+'\n按终审问题逐项修正，不确定的删去或标明缺口。交付全文，不在群里谈校对流程。')
        if(!repaired)throw new EditorialError('主编未能完成修订，已有成果已保留。')
        result=repaired
      }
    }
    signal.throwIfAborted()
    if(finished){
      room.study={...result.state,changes:result.state.changes.length?result.state.changes:room.study.changes,
        open:[...new Set([...result.state.open,...flow.unresolved])]}
      room.title=room.study.goal.slice(0,55)
    }else room.study={...room.study,open:[...new Set([...room.study.open,...result.state.open])]}

    const series=finished?review?.series??'main':'draft-'+author+(review?.series==='draft-'+author?'-review':'')
    const previous=room.artifacts.filter(a=>a.series===series)
    const parent=finished?review:previous.at(-1)
    let artifact:Artifact|undefined
    if(result.markdown&&(finished||!parent||result.markdown!==parent.markdown||result.evidenceIds.join()!==parent.evidenceIds.join())){
      artifact={id:randomUUID(),series,version:previous.length+1,parent:parent?.id,author,check,
        title:result.title,markdown:result.markdown,revision:result.revision,chart:result.chart,createdAt:now(),evidenceIds:result.evidenceIds}
      room.artifacts.push(artifact)
      if(artifact.version>1)room.revisions++
    }
    const duplicate=!finished&&!artifact&&room.entries.slice(roundStart).some(e=>e.author===author&&similar(e.text,result.message))
    if(!duplicate)post({author,text:result.message,target:job?.replyTo!==undefined?job.from:undefined,replyTo:job?.replyTo,
      artifact:artifact?.id,evidenceIds:result.evidenceIds,study:finished?room.study:undefined})
    if(finished||author==='editor')return
    for(const question of result.questions){
      const last=room.entries.at(-1)
      const same=last?.author===author&&!last.target&&similar(last.text,question.task)
      if(!flow.invite(author,question,room.entries.length-(same?1:0),room.artifacts))continue
      if(question.role==='editor')room.study={...room.study,open:[...room.study.open,question.task]}
      if(same){last.target=question.role;flush()}
      else post({author,target:question.role,text:question.task})
    }
  }
  if(!team)return turn(room.audience as Author,'solo')
  await turn('editor','plan')
  // 每位专家一次独立贡献，最多一次由同事新发现触发的短答。
  let job:Job|undefined
  while((job=flow.next())){
    try{await turn(job.role,'work',job)}
    catch(error){
      signal.throwIfAborted()
      if(error instanceof CapacityError)throw error
      flow.unresolved.add(job.task)
      post({author:'system',text:names[job.role]+'未能交付，本项保留为待核实。'})
    }
  }
  room.study={...room.study,open:[...new Set([...room.study.open,...flow.unresolved])]}
  await turn('editor','final')
}
