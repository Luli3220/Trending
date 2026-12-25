import React, { useState } from 'react'
import {
  ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, ChevronDown, Clock3, Download, FileText,
  CalendarClock, Settings2, FileSearch, MessageCircleMore, MessagesSquare, List, Search, Check,
} from 'lucide-react'
import {articleGroups,citedSources,emptyChapter,type Evidence,type Message,type Report,type ReportSection,type ResearchTrace,type SearchLog} from '../contracts.ts'
import {excerpt} from './excerpt.ts'
import { Coast } from './Illustration.tsx'
import { actionNames, Modal, RoleIcon, roles, when } from './Shared.tsx'

interface References {
  report: ResearchTrace
  openSource: (index: number, context?:string) => void
}

// 摘要如果已经是原文首句，展开时只补充后文。保留给其他专家的全文不变。
function additionalText(item: { summary: string; full: string }) {
  return item.full.startsWith(item.summary) ? item.full.slice(item.summary.length).trimStart() : item.full
}

function Citations({ ids, report, openSource, context }: References & { ids: string[];context?:string }) {
  const list = [...new Set(ids)].map(id => report.evidence.findIndex(e => e.id === id)).filter(i => i >= 0)
  if (!list.length) return null
  return <span className="citations">
    <span>引用</span>
    {list.map(n =>
      <button key={n} title={report.evidence[n].title} aria-label={`引用 ${n + 1}，${report.evidence[n].title}`} aria-haspopup="dialog" onClick={() => openSource(n,context)}>[{n + 1}]</button>)}
  </span>
}

function SourceModal({ report, selected, close,context='' }: {
  report: ResearchTrace; selected: number; close: () => void; context?:string
}) {
  // 生成中材料会随主编定稿重新排序，始终锁定点击时的原件。
  const [item]=useState(()=>report.evidence[selected])
  const passage=React.useMemo(()=>item?excerpt(item.body?.text||item.text,context,item.title):'',[item,context])
  if(!item)return null
  const url=item.mode==='live'&&item.url&&/^https?:\/\//i.test(item.url)?item.url:undefined
  return <Modal title={item.title} close={close} variant="source">
    <p className="source-passage">{passage||'未取得原文内容。'}</p>
    <div className="source-footer">
      <small>{item.source.split(' · 搜索正文')[0]} · {when(item.publishedAt,'calendar').split(' · ')[0]}</small>
      {url&&<a className="link" href={url} target="_blank" rel="noreferrer">查看原文 <ArrowUpRight size={16}/></a>}
    </div>
  </Modal>
}

function ChatBubble({ msg, report, openSource }: References & { msg: Message }) {
  const [open,setOpen]=useState(false)
  const speaker=roles[msg.role].label+(msg.role==='search'?'':'专家')
  const reply=report.messages.find(m=>msg.triggerIds?.includes(m.id)&&m.role!==msg.role)
  const to=msg.target??reply?.role
  const detail=additionalText(msg)
  const short=!!detail&&detail.length<145&&!detail.includes(msg.summary)
  const revision=msg.action==='REVISE'
  const hasMore=detail&&!short||msg.evidenceIds.length>0
  return <article className={'message '+msg.role}>
    <RoleIcon role={msg.role}/>
    <div className="message-text">
      <div className="speaker"><strong>{speaker}</strong></div>
      <div className="bubble">
        {to&&!/^[@＠]/.test(msg.summary)&&<span className={'mention '+to}>@{roles[to].label}{to==='search'?'':'专家'} </span>}
        {msg.summary}{short&&<> {detail}</>}
        {msg.request&&<p>{msg.request}</p>}
        {open&&detail&&!short&&<span className="full-text">{detail}</span>}
        {open&&<Citations context={msg.full} ids={msg.evidenceIds} report={report} openSource={openSource}/>}
      </div>
      <div className="message-controls">
        {revision?<span className="revision-tag"><Check size={13}/>修订独立研究报告</span>:msg.action&&<small>{actionNames[msg.action]}</small>}
        {hasMore&&<button className="link" onClick={()=>setOpen(!open)} aria-expanded={open}>
          {open?'收起':detail&&!short?'完整发言':'查看依据'}<ChevronDown size={13} className={open?'rotate':''}/>
        </button>}
      </div>
    </div>
  </article>
}

type MeetingEntry={message:Message}|{logs:SearchLog[]}
function meetingEntries(report:ResearchTrace){
  const messages=report.messages.filter(m=>m.stage==='discussion')
  const searches=(report.researchLog??[]).filter(log=>log.stage==='discussion'&&log.sequence!=null&&log.purpose)
  const events=[...messages.map(m=>({message:m,sequence:m.sequence??0})),
    ...searches.map(log=>({log,sequence:log.sequence!}))].sort((a,b)=>a.sequence-b.sequence)
  const entries:MeetingEntry[]=[]
  for(const event of events){
    if('message' in event){entries.push(event);continue}
    const last=entries.at(-1)
    if(last&&'logs' in last)last.logs.push(event.log)
    else entries.push({logs:[event.log]})
  }
  return entries
}

function Meeting({report,openSource,status}:References&{status?:string}){
  const events=meetingEntries(report)
  return <section className="meeting-transcript">
    <h3><MessagesSquare size={19}/>第二阶段 · 研究晨会</h3>
    {events.map(entry=>{
      if('message' in entry)return <ChatBubble key={entry.message.id} msg={entry.message} report={report} openSource={openSource}/>
      const [first]=entry.logs
      const contributors=new Set(entry.logs.map(l=>l.role))
      const label=contributors.size>1?contributors.size+' 位专家交叉检索 · '+entry.logs.length+' 项记录':
        roles[first.role].label+'专家 · '+first.purpose+(entry.logs.length>1?' 等 '+entry.logs.length+' 项补查':'')
      return <details className="research-action" key={'t'+first.sequence}>
        <summary><Search size={14}/><span>{label}</span><ChevronDown size={14}/></summary>
        {entry.logs.map(log=><div key={log.sequence}>
          <p><strong>{roles[log.role].label}</strong> · {log.purpose}</p><small>{log.query}　{log.status}</small>
          <Citations report={report} ids={log.ids} openSource={openSource} context={log.query}/>
        </div>)}
      </details>
    })}
    {!events.length&&<p className="muted">{status?'还没有公开发言，可先查看已提交的专家报告和搜索记录。':'本期没有新的讨论。'}</p>}
  </section>
}

export function ResearchProcess({report,close,status}:{report:ResearchTrace;close:()=>void;status?:string}){
  const [tab,setTab]=useState<'讨论'|'专家报告'|'搜索记录'|'主编'>('讨论')
  const [source,show]=useState<{index:number;context?:string}>()
  const openSource=(index:number,context?:string)=>show({index,context})
  const logs=report.researchLog??[]
  const published='headline' in report?report as Report:undefined
  return <Modal title="日报生成过程" close={close} variant="meeting">
    <div className="chat-filter process-tabs">
      <div className="segmented">
        {(['讨论','专家报告','搜索记录','主编'] as const).map(t=><button key={t} aria-pressed={tab===t} onClick={e=>{
          setTab(t)
          e.currentTarget.closest('.dialog-body')?.scrollTo(0,0)
        }}>{t==='讨论'?'晨会群聊':t}</button>)}
      </div>
    </div>
    {status&&<p className="notice" role="status">{status}</p>}
    {published?.mode==='demo'&&<p className="demo-caption">虚构案例 · 离线演示</p>}
    {tab==='讨论'&&<>
      <Meeting report={report} openSource={openSource} status={status}/>
      {report.meeting&&<details className="routing">
        <summary>调度记录 · {report.meeting.strategy==='dynamic'?'动态调度':'固定轮询'}</summary>
        {report.meeting.decisions.map((d,i)=><p key={i}>{d.triggerIds.map(id=>report.messages.find(m=>m.id===id)?.summary).join('、')||'阅读原稿'} → {roles[d.role].label} · {d.outcome}</p>)}
        {report.meeting.pending.map(id=><p key={id}>待核实 · {report.messages.find(m=>m.id===id)?.summary}</p>)}
      </details>}
      {report.meeting&&<div className="chat-end">{report.meeting.stop}</div>}
    </>}
    {tab==='专家报告'&&<>
      {report.sections.length?<Perspectives report={report} openSource={openSource}/>:<p className="muted">暂未提交独立报告。</p>}
      {!report.originals&&report.messages.filter(m=>m.stage==='independent').map(m=><ChatBubble key={m.id} msg={m} report={report} openSource={openSource}/>)}
    </>}
    {tab==='搜索记录'&&<>
      <details className="materials"><summary>全部研究材料 · {report.evidence.length} 份</summary>
        {report.evidence.map((e,i)=><button className="ev-line" key={e.id} onClick={()=>openSource(i)}>
          <span className="index">[{i+1}]</span><span>{e.title}</span><ArrowRight size={14}/>
        </button>)}
      </details>
      {!logs.length&&<p className="muted">暂无搜索记录。</p>}
      {logs.map((log,i)=><details className="search-audit" key={i}>
        <summary><strong>{roles[log.role].label}</strong> {log.stage&&<small> · {{independent:'独立研究',discussion:'晨会',editor:'编稿',question:'追问'}[log.stage]}</small>}
          <p>{log.query||log.purpose||'工具调用'}</p><small>{log.status} · 展开详情</small></summary>
        {log.query&&<p>{log.purpose}</p>}
        <Citations ids={log.ids} report={report} openSource={openSource}/>
      </details>)}
    </>}
    {tab==='主编'&&<>
      <h3 className="stage-label">选题与成稿</h3>
      {published?<><h3>{published.headline}</h3>
        {published.insights?.map((p,i)=><details key={i} className="search-audit">
          <summary>{p.title||p.fact.slice(0,38)+'…'}</summary>
          <p>{p.fact}</p>
          <Citations report={report} openSource={openSource} context={p.fact} ids={p.evidenceIds}/>
          {report.messages.filter(m=>p.messageIds?.includes(m.id)).map(m=><p key={m.id}><strong>{roles[m.role].label}</strong>　{m.summary}</p>)}
        </details>)}
      </>:<p className="muted">主编交稿后，这里会显示每段采用的发言和来源。</p>}
      {!!report.warnings.length&&<details className="routing"><summary>复核记录 · {report.warnings.length}</summary>
        {report.warnings.map((w,i)=><p key={i}>{w}</p>)}</details>}
      {published?.mode==='live'&&published.usage&&<details className="routing"><summary>本期用量</summary>
        <p>模型 {published.usage.modelCalls} 次，联网请求 {published.usage.searchCalls} 次。输入 {published.usage.input}、输出 {published.usage.output} tokens。</p>
      </details>}
    </>}
    {source&&<SourceModal report={report} selected={source.index} context={source.context} close={()=>show(undefined)}/>}
  </Modal>
}

function Perspectives({report, openSource}: References) {
  const [expanded, setExpanded] = useState<string[]>([])
  const all = report.sections.every(s => expanded.includes(s.role))
  return <section className="sheet perspectives">
    <div className="section-head">
      <h2><BookOpen size={19}/>专家观点</h2>
      {!!report.sections.length && <button className="link" onClick={() => setExpanded(all ? [] : report.sections.map(s => s.role))}>
        {all ? '全部收起' : '全部展开'}<ChevronDown size={14} className={all ? 'rotate' : ''}/>
      </button>}
    </div>
    {report.sections.map(section => {
      const original=report.originals?.find(s=>s.role===section.role)
      const isOpen = expanded.includes(section.role)
      const extra = additionalText(section)
      const toggle = () => setExpanded(prev => isOpen ? prev.filter(id => id !== section.role) : [...prev,section.role])
      return <article className={'perspective ' + section.role} key={section.role}>
        <RoleIcon role={section.role}/>
        <div className="perspective-copy">
          <button aria-expanded={isOpen} className="section-toggle" onClick={toggle}>
            <span className="expert-name">{roles[section.role].label}</span>
            <span className="section-title">{section.title}</span>
            <ChevronDown className={isOpen ? 'rotate' : ''} size={19}/>
          </button>
          <p>{section.summary}</p>
          {original&&section.messageId&&original.messageId!==section.messageId&&<details className="revision">
            <summary>已修订 · 对照独立原稿</summary><strong>{original.title}</strong><p>{original.summary}</p><p>{additionalText(original)}</p>
            <Citations ids={original.evidenceIds} report={report} openSource={openSource}/>
          </details>}
          {isOpen && extra && <p className="full-text">{extra}</p>}
          <div className="section-tools">
            <Citations ids={section.evidenceIds} report={report} openSource={openSource}/>
            <button className="link" onClick={toggle} aria-expanded={isOpen}>{isOpen ? '收起分析' : '查看分析'}</button>
          </div>
        </div>
      </article>
    })}
  </section>
}

function Question({report,index:initial,close,canSearch}:References&{report:Report;index:number;close:()=>void;canSearch?:boolean}){
  const [index,setIndex]=useState(initial)
  const point=report.insights![index]
  const suggested=report.sections.find(s=>point.messageIds?.includes(s.messageId??''))?.role??'fundamental'
  const [role,setRole]=useState(report.sections.find(s=>s.role===suggested)?.role??report.sections[0]?.role??suggested)
  const [web,setWeb]=useState(false)
  const [ref,setRef]=useState<number|null>(null)
  const [question,setQuestion]=useState('这个判断最容易被误读的地方是什么？什么新数据会改变它？')
  const [answer,setAnswer]=useState<ReportSection & {extra:Evidence[];search:SearchLog[];warnings:string[]}>()
  const [tokens,setTokens]=useState(0)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const context=answer?.extra?.length?{...report,evidence:report.evidence.concat(answer.extra)}:report
  return <Modal title="追问本期分析师" close={close} drawer>
    <select aria-label="选择要追问的段落" className="pick-passage" value={index} disabled={busy} onChange={e=>{setIndex(Number(e.target.value));setAnswer(undefined);setError('')}}>
      {report.insights!.map((p,i)=><option key={i} value={i}>{p.fact.slice(0,25)}{p.fact.length>25?'…':''}</option>)}
    </select>
    <p className="question-topic">{point.fact}</p>
    <form className="question" onSubmit={async event=>{
      event.preventDefault()
      if(busy)return
      setBusy(true);setError('');setAnswer(undefined)
      try{
        const response=await fetch('/api/reports/'+report.id+'/ask',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({index,role,question,web,createdAt:report.createdAt})})
        const data=await response.json()
        if(!response.ok)throw Error(data.error)
        setAnswer(data.answer);setTokens(data.usage.input+data.usage.output)
      }catch(e){setError((e as Error).message)}finally{setBusy(false)}
    }}>
      <div className="question-roles">{report.sections.map(s=><button className="secondary" key={s.role} disabled={busy} aria-pressed={s.role===role}
        type="button" onClick={()=>{setRole(s.role);setAnswer(undefined)}}>{roles[s.role].label}</button>)}</div>
      <label>想让分析师核对什么？<textarea rows={4} value={question} disabled={busy} onChange={e=>{setQuestion(e.target.value);setAnswer(undefined)}}/></label>
      {canSearch&&<label><input type="checkbox" checked={web} disabled={busy} onChange={e=>setWeb(e.target.checked)}/> 允许这位分析师联网补查</label>}
      <small>{web?'模型可生成公开检索词并查看新材料，请勿输入隐私信息。':'本次只读归档材料。'}问题和相关材料会发给模型，可能产生费用，回答不改写日报。</small>
      <button className="primary" disabled={busy||!question.trim()}>{busy?'正在核对…':'提交追问'}<ArrowRight size={15}/></button>
    </form>
    {error&&<p role="alert">{error}</p>}
    {answer&&<article className="question-result"><h3>{answer.summary}</h3><p>{additionalText(answer)}</p>
      {answer.search?.map((x,i)=><p key={i}><small>{x.query} · {x.status}</small></p>)}
      {answer.warnings?.map((w,i)=><small key={i}>{w}</small>)}
      <div className="section-tools"><Citations report={context} openSource={setRef} ids={answer.evidenceIds}/><small>{tokens} tokens</small></div></article>}
    {ref!==null&&<SourceModal report={context} selected={ref} close={()=>setRef(null)}/>}
  </Modal>
}

function ResearchStory({report,openSource,canAsk,canSearch}:References&{report:Report;canAsk?:boolean;canSearch?:boolean}){
  const [asking,setAsking]=useState<number|null>(null)
  const points=report.insights??[]
  if(!points.length)return null
  return <section className="sheet storybook">
    <article className="story-prose">
      {articleGroups(points).map((group,n)=><section key={group.heading} id={'chapter-'+n} className="chapter">
        <div className="section-head">
          <h2>{group.heading?<><span>{group.heading.slice(0,2)}</span>{group.heading.slice(3)}</>:'本期解读'}</h2>
          {canAsk&&group.items.length>0&&<button className="link" onClick={()=>setAsking(points.indexOf(group.items[0]))}><MessageCircleMore size={15}/>追问</button>}
        </div>
        {!group.items.length&&<p className="muted">{emptyChapter}</p>}
        {group.items.map((p,i)=><React.Fragment key={i}>
        {p.title&&<h3>{p.title}</h3>}
        <p>{[p.fact,p.reading,p.caveat].filter(Boolean).join('')}<Citations context={p.fact} ids={p.evidenceIds} report={report} openSource={openSource}/></p>
        {p.rates&&p.rates.length>1&&<figure className="rate-figure">
          {p.rates.map((r,j)=>{
            const signed=p.rates!.some(x=>x.percent<0)
            const limit=Math.max(1,...p.rates!.map(x=>Math.abs(x.percent)))
            return <div className="rate-row" key={j}>
              <span>{r.label}</span>
              <div className={'change-track'+(signed?'':' unsigned')}><i className={r.percent<0?'loss':''}
                style={{width:Math.abs(r.percent)*(signed?50:100)/limit+'%',[r.percent<0?'right':'left']:signed?'50%':0}}/></div>
              <strong>{r.percent}%</strong><Citations ids={r.evidenceIds} report={report} openSource={openSource}/>
            </div>
          })}
        </figure>}
        </React.Fragment>)}
      </section>)}
    </article>
    {asking!==null&&<Question canSearch={canSearch} report={report} openSource={openSource} index={asking} close={()=>setAsking(null)}/>}
  </section>
}

export function Daily({ report, manage, goBack, backToToday, schedule, canAsk, canSearch }: {
  canSearch?:boolean
  canAsk?:boolean
  schedule?:{enabled:boolean;time:string}
  report: Report
  manage: () => void
  goBack?: () => void
  backToToday: () => void
}) {
  const [discussion, setDiscussion] = useState(false)
  const [source, show] = useState<{index:number;context?:string}>()
  const setSource=(index:number,context?:string)=>show({index,context})
  const minutes=Math.max(1,Math.round((report.brief.length+(report.insights??[]).reduce((n,p)=>n+p.title.length+p.fact.length,0))/380))
  const cited=citedSources(report)
  const groups=articleGroups(report.insights??[])
  return <>
    {goBack && <div className="return-row"><button className="link" onClick={goBack}><ArrowLeft size={16}/>返回历史日报</button>
      <button className="link" onClick={backToToday}>最新一期<ArrowRight size={16}/></button></div>}
    <article className="report-hero">
      <Coast/>
      <div className="hero-copy">
        <div className="edition"><span>{report.mode==="demo"?"虚构样稿":"研究日报"}</span><span>{when(report.date, 'calendar')}</span></div>
        <button className="process-open" aria-haspopup="dialog" onClick={()=>setDiscussion(true)}><MessagesSquare size={16}/>晨会群聊</button>
        <h1>{report.headline}</h1>
        <h2 className="summary-label">今日摘要</h2>
        <p>{report.brief}<Citations context={report.brief} ids={report.leadEvidenceIds??[]} report={report} openSource={setSource}/></p>
        <div className="hero-bottom">
          <span><Clock3 size={14}/>{when(report.createdAt, 'time')} 生成</span>
          <span>约 {minutes} 分钟读完</span>
          {!!cited.length&&<span>{cited.length} 份引用</span>}
          {report.originalHeadline&&<span>编辑改题</span>}
          {report.author==='model'&&<a href={'/api/reports/'+encodeURIComponent(report.id)+'/original'} download><FileText size={14}/>下载原稿</a>}
          <a href={'/api/reports/' + encodeURIComponent(report.id) + '/export'} download><Download size={14}/>导出日报</a>
        </div>
      </div>
    </article>
    <div className="reading-grid">
      <div className="reading-main">
        <ResearchStory canSearch={canSearch} canAsk={canAsk} report={report} openSource={setSource} />
      </div>
      <aside className="reading-aside">
        {!!groups[0].heading&&<nav className="sheet contents" aria-label="本期目录">
          <h2><List size={18}/>本期目录</h2>
          {groups.map((g,i)=><button key={g.heading} onClick={()=>document.getElementById('chapter-'+i)?.scrollIntoView({block:'start'})}>
            <small>{g.heading.slice(0,2)}</small>{g.heading.slice(3)}<ArrowRight size={14}/>
          </button>)}
        </nav>}
        <details className="sheet bibliography">
          <summary><FileSearch size={18}/>消息来源与引用 <small>{cited.length} 份</small><ChevronDown size={17}/></summary>
          {cited.map(e=>{
            const index=report.evidence.indexOf(e)
            const context=report.insights?.find(p=>p.evidenceIds.includes(e.id))?.fact??report.brief
            return <button className="ev-line" key={e.id} onClick={()=>setSource(index,context)}>
              <span className="index">[{index+1}]</span>
              <span><strong>{e.title}</strong><small>{e.source}　{when(e.publishedAt,'calendar')}</small></span>
              <ArrowRight size={15}/>
            </button>
          })}
        </details>
        <section className="sheet shortcuts">
          <div className="section-head"><h2><Settings2 size={18}/>本期组合</h2><button className="link" onClick={manage}>我的公司 <ArrowRight size={14}/></button></div>
          {report.mode==='demo'&&<p>离线样稿仅说明阅读方式，未对以下公司开展真实研究。</p>}
          <div className="portfolio-list">{report.holdings.map(h=>{
            return <div key={h.symbol}>
              <strong>{h.name}</strong>
              {!h.symbol.startsWith('@')&&<small>{h.symbol}</small>}
              <span className={h.group==='watch'?'watch':''}>{h.group==='watch'?'关注':'持有'}</span></div>
          })}</div>
          {schedule&&<button className="scheduleJump" onClick={manage}><CalendarClock size={16}/>{schedule.enabled?'每天 '+schedule.time+' 生成':'设置日报时间'}<ArrowRight size={14}/></button>}
        </section>
      </aside>
    </div>
    {discussion&&<ResearchProcess report={report} close={()=>setDiscussion(false)}/>}
    {source&&<SourceModal report={report} selected={source.index} context={source.context} close={()=>show(undefined)}/>}
  </>
}
