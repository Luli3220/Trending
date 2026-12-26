import React,{useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ArrowLeft,ArrowUpRight,ChevronDown,ChevronRight,FileText,LoaderCircle,Plus,UsersRound} from 'lucide-react'
import type {AppState,Evidence,Report} from '../contracts.ts'
import {currentResult,names,stripMentions,contextOf,type Anchor,type Artifact,type TopicMeta,type Topic,type Origin} from '../studio.ts'
import {request} from './request.ts'
import {roles,when} from './Shared.tsx'
import {SourceModal} from './Daily.tsx'
import {ArtifactDialog,Card,Inline,type Review,type Cite} from './Artifact.tsx'
import {Composer,type Draft} from './Composer.tsx'

const examples=['这轮存储涨价，谁最有能力转嫁成本？','我持有的公司有没有共同面临的潜在风险？','帮我研究一下博通和英伟达的竞争关系。']
const samples=['设备涨价 15%，采购额原本是 100 亿，需要追加多少预算？','远帆科技的出货量增长，为什么市场份额反而缩小？','供应商交货延期，会影响远帆本季交付吗？']
const status={working:'研究中',paused:'已暂停',error:'未完成',ready:'已完成'}
function Recent(){
  const [items,setItems]=useState<TopicMeta[]>()
  const [error,setError]=useState('')
  useEffect(()=>{
    let alive=true
    const refresh=()=>request<TopicMeta[]>('topics').then(r=>{if(alive){setItems(r);setError('')}}).catch(e=>{if(alive)setError(e.message)})
    void refresh()
    const timer=setInterval(()=>{if(!document.hidden)void refresh()},5500)
    return ()=>{alive=false;clearInterval(timer)}
  },[])
  return <div className="lab-recent">
    <h2>最近研究</h2>
    {error&&<p role="alert">{error}</p>}
    {!items?.length&&<small>{items?'发起专题后，可以从这里回来继续讨论。':'正在读取…'}</small>}
    {items?.map(t=><a href={'#lab/'+t.id} key={t.id}>
      <span><strong>{t.title}</strong><small>{t.authors.length===1?names[t.authors[0]]+' · 独立研究':t.authors.length?t.authors.length+' 位成员':'投研团队'}{t.revisions?' · '+t.revisions+' 次修订':''}{t.status!=='ready'?' · '+status[t.status]:''}</small></span>
      <small>{when(t.updatedAt)}</small><ChevronRight size={16}/>
    </a>)}
  </div>
}
function Quote({origin,cite}:{origin:Origin;cite?:Cite}){
  return <details className="lab-quote" open>
    <summary>{origin.date} 研究日报 · {origin.title}<ChevronDown size={14}/></summary>
    <p>{origin.text}</p>
    {cite&&origin.evidenceIds.map((id,i)=><button key={id} className="inline-source" onClick={()=>cite(id,origin.text)}>[{i+1}]</button>)}
  </details>
}
function Journal({topic,open,ask,cite}:{ask:(i:number,review:boolean)=>void;topic:Topic;open:(item:Artifact)=>void;cite:Cite}){
  const log=useRef<HTMLDivElement>(null)
  const following=useRef(true)
  useLayoutEffect(()=>{
    if(log.current&&following.current)log.current.scrollTop=log.current.scrollHeight
  },[topic.serial])
  const items=new Map(topic.artifacts.map(a=>[a.id,a]))
  return <div className="lab-log" ref={log} role="log" aria-label="研究讨论" onScroll={e=>{
    const el=e.currentTarget
    following.current=el.scrollHeight-el.scrollTop-el.clientHeight<80
  }}>
    {topic.origin&&<Quote origin={topic.origin} cite={cite}/>}
    {topic.entries.map((entry,i)=>{
      const {author,at,text,tools,attachment}=entry
      const reply=entry.replyTo===undefined?undefined:topic.entries[entry.replyTo]
      const doc=items.get(entry.artifact??entry.reuse??'')
      const ref=items.get(entry.review??'')
      const file=attachment&&<button className="link" onClick={()=>cite(attachment)}><FileText size={14}/>{topic.materials[attachment]}</button>
      if(author==='system')return <div className="lab-system" key={i}>{text} {file}
        {!!tools?.length&&<details><summary>已完成 {tools.length} 次检索与阅读</summary>
          {tools.map((tool,n)=><p key={n}>{tool.purpose} {tool.query} · {tool.status}</p>)}</details>}</div>
      const mine=author==='user'
      const Icon=mine?UsersRound:roles[author].icon
      return <div key={i} id={'speech-'+i} className={'lab-message '+author}>
        {!mine&&<span className="lab-avatar"><Icon size={18} strokeWidth={1.7}/></span>}
        <div className="lab-speech">
          <header><b>{mine?'我':names[author]}</b>{mine&&entry.audience&&<span>发给{names[entry.audience]}</span>}
            {entry.target&&entry.target!==author&&<span>{reply?'回复':'@'}{names[entry.target]}</span>}<time>{when(at,'time')}</time></header>
          {ref&&<button className="link" onClick={()=>open(ref)}>复核《{ref.title}》V{ref.version}</button>}
          {file}
          {reply&&<button className="lab-reply" onClick={()=>document.getElementById('speech-'+entry.replyTo)?.scrollIntoView({block:'center'})}>{entry.quote||reply.text}</button>}
          {!entry.assignments?.length&&<p><Inline ids={entry.evidenceIds??doc?.evidenceIds} text={text} cite={cite}/></p>}
          {!!entry.assignments?.length&&<details className="lab-tools">
            <summary>{entry.assignments.map(j=>names[j.role]).join('、')}参与调查 <ChevronDown size={13}/></summary>
            <p>{text}</p>
            {entry.assignments.map(j=><div key={j.role}><b>{names[j.role]}</b>　{j.task}</div>)}
          </details>}
          {!!tools?.length&&<details className="lab-tools"><summary>检索与阅读 · {tools.length} 次 <ChevronDown size={13}/></summary>
            {tools.map((t,j)=><div key={j}><small>{t.purpose} {t.query} · {t.status}</small>
              {t.ids.map((id,k)=><button key={id} className="inline-source" onClick={()=>cite(id,t.query)}>[{k+1}]</button>)}</div>)}
          </details>}
          {!mine&&!entry.assignments?.length&&<div className="speech-actions">
            {doc&&<button onClick={()=>open(doc)}><FileText size={13}/>{doc.series.startsWith('draft')?'专家底稿':entry.reuse?'沿用成果':'查看成果'} · V{doc.version}</button>}
            <button onClick={()=>ask(i,false)}>追问</button>
            <button onClick={()=>ask(i,true)}>请团队核实</button>
          </div>}
        </div>
      </div>
    })}
    {topic.status==='working'&&!!topic.pendingTools?.length&&<details className="lab-tools">
      <summary>正在调查 · 已查阅 {topic.pendingTools.length} 次 <ChevronDown size={13}/></summary>
      {topic.pendingTools.map((tool,i)=><div key={i}>{tool.purpose} {tool.query} · {tool.status}</div>)}
    </details>}
    {topic.status==='working'&&<div role="status" className="lab-progress"><LoaderCircle className="spin" size={15}/>{topic.progress}</div>}
  </div>
}

export function Studio({app,hash}:{app:AppState;hash:string}){
  const [,path,reportId,createdAt,kind,index]=hash.split('/')
  const id=path==='from'?'':path
  const [topic,setTopic]=useState<Topic>()
  const [origin,setOrigin]=useState<Origin>()
  const [error,setError]=useState('')
  const [offline,setOffline]=useState('')
  const [busy,setBusy]=useState(false)
  const [focus,setFocus]=useState(0)
  const [draft,set]=useState<Draft>({text:'',audience:'team'})
  const [item,open]=useState<Artifact>()
  const [source,show]=useState<{row:Evidence;context?:string}>()
  const [panel,showPanel]=useState(false)
  const demo=app.mode==='demo'
  const working=topic?.status==='working'
  const serial=useRef(0)
  const accept=useCallback((t:Topic)=>{
    if(t.serial<=serial.current)return
    if(!serial.current)set(d=>({...d,audience:t.audience}))
    serial.current=t.serial
    setTopic(t)
  },[])
  useEffect(()=>{
    if(!path)return
    let alive=true
    let timer:number
    async function poll(){
      let delay=3500
      try{
        if(path==='from'){
          const r=await request<Report>('reports/'+encodeURIComponent(reportId))
          if(!alive)return
          const context=contextOf(r,{reportId,createdAt,kind:kind as Anchor['kind'],index:Number(index)})
          if(!context)throw Error('原日报已更新，请重新选择段落。')
          setOrigin(context)
          return
        }
        const result=await request<Topic|{unchanged:true}>('topics/'+id+'?since='+serial.current)
        if(!alive)return
        if(!('unchanged' in result))accept(result)
        setOffline('')
        delay=document.hidden?7000:working?1100:4400
      }catch(e){if(alive)setOffline((e as Error).message)}
      if(alive&&id)timer=window.setTimeout(poll,delay)
    }
    void poll()
    return ()=>{alive=false;clearTimeout(timer)}
  },[id,path,reportId,createdAt,kind,index,accept,working])
  const cite:Cite=(key,context)=>{
    void request<Evidence>('topics/'+id+'/sources/'+encodeURIComponent(key)).then(row=>show({row,context})).catch(e=>setError(e.message))
  }
  const review:Review=(a,who)=>{
    open(undefined)
    showPanel(false)
    const selection=window.getSelection()?.toString().trim()
    set(d=>({...d,audience:who,review:a,quote:selection&&a.markdown.includes(selection)?selection:undefined,replyTo:undefined,text:stripMentions(d.text)||'请复核这份成果的关键假设和依据，指出分歧并给出修订版。'}))
    setFocus(n=>n+1)
  }
  function ask(i:number,verify:boolean){
    const e=topic!.entries[i]
    const selection=window.getSelection()?.toString().trim()
    set(d=>({...d,audience:verify?'team':draft.audience,replyTo:i,review:undefined,
      quote:selection&&e.text.includes(selection)?selection:e.text,text:d.text||(verify?'请核对这条发言的依据，说明判断是否需要修正。':'')}))
    showPanel(false)
    setFocus(n=>n+1)
  }
  async function submit(stop=false){
    if(busy)return
    setBusy(true);setError('')
    const anchor=origin&&{reportId:origin.reportId,createdAt:origin.createdAt,index:origin.index,kind:origin.kind}
    try{
      const t=await request<Topic>(id?'topics/'+id+(stop?'/stop':'/messages'):'topics','POST',stop?{}:{
        text:draft.text,file:draft.file,audience:draft.audience,review:draft.review?.id,replyTo:draft.replyTo,quote:draft.quote,anchor})
      if(!id){if(location.hash.slice(1)===hash)location.hash='lab/'+t.id;return}
      accept(t)
      if(!stop){set({text:'',audience:t.audience});setFocus(n=>n+1)}
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  const composer=<>
    {(error||offline)&&<p className="lab-error" role="alert">{error||offline}</p>}
    <Composer {...{draft,set,busy,working,demo,focusKey:focus}} available={demo||app.modelEnabled} home={!id} send={()=>void submit()} stop={()=>void submit(true)}/>
  </>
  if(path&&!topic&&!origin)return <div className="sheet empty"><p>{offline||'正在读取…'}</p><a className="link" href="#lab">返回研究室</a></div>
  if(!topic){
    const held=app.holdings.filter(h=>h.group!=='watch').length
    return <section className="sheet lab-home">
      <div className="lab-welcome">
        {origin&&<a className="link" href="#lab"><ArrowLeft size={15}/>研究室</a>}
        <h1>{origin?'继续讨论这期日报':'今天想研究什么？'}</h1>
        <p>已关联 <a href="#manage">{held} 家持仓公司</a> 和 <a href="#manage">{app.holdings.length-held} 家关注公司</a></p>
        {origin&&<Quote origin={origin}/>}
        {composer}
        <section className="lab-examples">
          <small>{origin?'接着问':'试试这些问题'}</small>
          {(origin?['这个判断依赖哪些假设？如果其中一个被推翻，结果会怎样？','请找到最可能改变这个结论的反面证据。']:demo?samples:examples).map(q=>
            <button key={q} onClick={()=>{set(d=>({...d,text:q}));setFocus(n=>n+1)}}><ArrowUpRight size={15}/>{q}</button>)}
        </section>
        <Recent/>
      </div>
    </section>
  }
  const outputs=topic.artifacts.filter((a,i,all)=>!all.slice(i+1).some(b=>b.series===a.series)).reverse()
  const main=currentResult(topic)
  const drafts=outputs.filter(a=>a.series.startsWith('draft'))
  const runs=topic.runs??[]
  const totals=runs.reduce((t,r)=>({calls:t.calls+r.calls,tools:t.tools+r.tools,tokens:t.tokens+r.usage.input+r.usage.output}),{calls:0,tools:0,tokens:0})
  const states={active:'进行中',answered:'已回应',queued:'排队中',open:'待核实',cancelled:'已暂停',merged:'合并处理',skipped:'未重复调查'}
  const jump=(i:number)=>{showPanel(false);requestAnimationFrame(()=>document.getElementById('speech-'+i)?.scrollIntoView({block:'center'}))}
  return <section className="lab-room">
    <header className="lab-header">
      <a href="#lab" aria-label="返回研究室"><ArrowLeft size={18}/></a>
      <div><h1>{topic.title}</h1><small>{demo?'虚构演示 · ':''}{names[topic.audience]} · {status[topic.status]}</small></div>
      <button className="toggle-task link" onClick={()=>showPanel(!panel)}>{panel?'返回群聊':'结论与依据'}</button>
      <a className="link" href="#lab"><Plus size={15}/>新专题</a>
    </header>
    <section className={'lab-chat'+(panel?' fold':'')}>
      <Journal {...{topic,open,ask,cite}}/>
      {composer}
    </section>
    <aside className={'lab-side'+(panel?' reveal':'')}>
      <h2>{main?.scenario?'假设情景':main?'当前结论':working?'正在研究':'当前对话'}</h2>
      {main?<section className="current-result">
        <small>{main.author==='editor'&&main.check?'主编交付':names[main.author]+' · 独立研究'}　V{main.version}{working?' · 当前仍在研究':''}</small>
        <p><Inline text={main.conclusion??topic.entries.find(e=>e.artifact===main.id)?.text??main.title} ids={main.evidenceIds} cite={cite}/></p>
        <Card item={main} open={()=>open(main)} review={review}/>
        {main.scenario&&topic.artifacts.some(a=>a.series==='main')&&<button className="link" onClick={()=>{
          showPanel(false);set({text:'回到原来的基准情景',audience:'team'});setFocus(n=>n+1)
        }}>回到基准情景</button>}
      </section>:<p className="lab-summary">{working?topic.study.goal:topic.entries.findLast(e=>e.author!=='system'&&e.author!=='user')?.text??topic.study.goal}</p>}
      {!!topic.study.changes.length&&<section className="summary-notes"><h3>判断有何变化</h3>{topic.study.changes.map((s,i)=><p key={i}>{s}</p>)}</section>}
      {!!topic.study.open.length&&<section className="summary-notes"><h3>待核实</h3>{topic.study.open.map((s,i)=><p key={i}>{s}</p>)}</section>}
      {!!topic.study.constraints.length&&<details className="lab-materials"><summary>研究条件<ChevronDown size={14}/></summary>
        {topic.study.constraints.map((s,i)=><p key={i}>{s}</p>)}</details>}
      {!!drafts.length&&<details className="lab-materials"><summary>专家底稿 · {drafts.length}<ChevronDown size={14}/></summary>
        {drafts.map(a=><button key={a.id} onClick={()=>open(a)}>{names[a.author]} · {a.title}</button>)}</details>}
      {!!runs.length&&<details className="lab-materials lab-runs"><summary>讨论与核对记录<ChevronDown size={14}/></summary>
        <small>{demo?'离线演示':'累计'} · {totals.calls} 次{demo?'模拟':'模型'}请求 · {totals.tools} 次工具调用{!demo&&' · '+totals.tokens.toLocaleString()+' tokens'}</small>
        {[...runs].reverse().map(r=><details key={r.start}><summary>{r.strategy==='dynamic'?'按需协作':'固定轮询'} · {when(r.startedAt)}</summary>
          <button onClick={()=>jump(r.start)}>{topic.entries[r.start]?.text}</button>
          <small>{r.reason??'研究中'} · {r.calls} 次请求 · {r.tools} 次工具 · {r.usage.input+r.usage.output} tokens</small>
          {r.steps.map((s,i)=><div className="step" key={i}>
            <small>{names[s.role]} · {states[s.state]}</small>
            <p>{s.task}</p>
            {s.explanation&&<p>{s.explanation}</p>}
            {s.targetEntry!==undefined&&<button onClick={()=>jump(s.targetEntry!)}>被质疑的发言</button>}
            {s.source!==undefined&&<button onClick={()=>jump(s.source!)}>起因</button>}
            {s.response!==undefined&&<button onClick={()=>jump(s.response!)}>回应</button>}
            {s.targetVersion&&<button onClick={()=>open(topic.artifacts.find(a=>a.id===s.targetVersion))}>对应版本</button>}
            {s.evidenceIds?.map((id,i)=><button key={id} onClick={()=>cite(id,s.explanation)}>[{i+1}]</button>)}
          </div>)}
        </details>)}
      </details>}
      <details className="lab-materials"><summary>研究材料 · {Object.keys(topic.materials).length} 份<ChevronDown size={14}/></summary>
        {Object.entries(topic.materials).map(([key,title])=><button key={key} onClick={()=>cite(key)}>{title}</button>)}
      </details>
      {!runs.length&&!demo&&topic.usage&&<small>本轮调用模型 {topic.usage.modelCalls} 次，检索 {topic.usage.searchCalls} 次</small>}
    </aside>
    {item&&<ArtifactDialog {...{topic,cite,review}} initial={item} close={()=>open(undefined)}/>}
    {source&&<SourceModal report={{evidence:[source.row]}} selected={0} context={source.context} close={()=>show(undefined)}/>}
  </section>
}
