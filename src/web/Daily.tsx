import React, { useState } from 'react'
import {
  ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, ChevronDown, Clock3, Download, FileText,
  CalendarClock, Settings2, FileSearch, MessageCircleMore, MessagesSquare, List, Search, Check,
} from 'lucide-react'
import {articleGroups,citedSources,emptyChapter,type Evidence,type Message,type Report,type ReportSection,type ResearchTrace,type SearchLog} from '../contracts.ts'
import {excerpt} from './excerpt.ts'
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
      <small>{host(item)}，{when(item.publishedAt,'calendar').split(' · ')[0]}</small>
      {url&&<a className="link" href={url} target="_blank" rel="noreferrer">查看原文</a>}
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

const warnPattern=/^第(\d+)段 · 建议核对原文中的 (.+)$/
function checks(report:Report){
  const byParagraph=new Map<number,string[]>()
  const lead:string[]=[]
  for(const w of report.warnings??[]){
    const m=warnPattern.exec(w)
    if(m){byParagraph.set(Number(m[1])-1,m[2].split('、').map(s=>s.trim()).filter(Boolean));continue}
    const h=/^标题或导语 · 引用中未核到“(.+?)”/.exec(w)
    if(h&&!lead.includes(h[1]))lead.push(h[1])
  }
  return {byParagraph,lead}
}

function marked(text:string,terms:string[]){
  const hits=terms.map(t=>({t,at:text.indexOf(t)})).filter(x=>x.at>=0).sort((a,b)=>a.at-b.at)
  if(!hits.length)return text
  const parts:React.ReactNode[]=[]
  let from=0
  hits.forEach(({t,at},k)=>{
    if(at<from)return
    parts.push(text.slice(from,at),<mark key={k}>{t}</mark>)
    from=at+t.length
  })
  parts.push(text.slice(from))
  return parts
}

function host(e:Evidence){
  try{return new URL(e.url??'').hostname.replace(/^(www|m)\./,'')}catch{return e.source.split(' · ')[0]}
}
const shortDay=(iso:string)=>when(iso,'calendar').split(' · ')[0].replace(/^\d{4}年/,'')

function Sup({ids,report,openSource,context}:References&{ids:string[];context?:string}){
  const list=[...new Set(ids)].map(id=>report.evidence.findIndex(e=>e.id===id)).filter(i=>i>=0)
  if(!list.length)return null
  return <sup className="cite">{list.map(n=><button key={n} title={report.evidence[n].title}
    aria-label={`引用 ${n+1}，${report.evidence[n].title}`} aria-haspopup="dialog" onClick={()=>openSource(n,context)}>{n+1}</button>)}</sup>
}

function SourceNotes({ids,report,openSource,context}:References&{ids:string[];context?:string}){
  const list=[...new Set(ids)].map(id=>report.evidence.findIndex(e=>e.id===id)).filter(i=>i>=0)
  if(!list.length)return null
  return <ol className="note-sources">{list.map(n=>{
    const e=report.evidence[n]
    return <li key={n}><button aria-haspopup="dialog" onClick={()=>openSource(n,context)}>
      <b>{n+1}</b><span>{e.title}<small>{host(e)}，{shortDay(e.publishedAt)}</small></span></button></li>
  })}</ol>
}

function adopted(report:Report,ids?:string[]){
  if(!ids)return undefined
  const names=[...new Set(ids.flatMap(id=>{
    const role=report.messages.find(m=>m.id===id)?.role
    return role&&role!=='search'?[roles[role].label]:[]
  }))]
  return names.length?'采纳'+names.join('、'):'主编独立补证'
}

function meetingLine(report:Report){
  if(!report.meeting)return undefined
  const asks=report.messages.filter(m=>m.stage==='discussion'&&m.action&&['ASK','CHALLENGE','INVITE'].includes(m.action)).length
  const revisions=report.messages.filter(m=>m.action==='REVISE').length
  return `晨会${revisions?`修订 ${revisions} 次`:'没有修订'}，${asks?`提出 ${asks} 个问题或质疑`:'没有人提出质疑'}。`
}

function Rates({rates,report,openSource}:References&{rates:NonNullable<Report['insights']>[number]['rates']}){
  if(!rates||rates.length<2)return null
  const signed=rates.some(x=>x.percent<0)
  const limit=Math.max(1,...rates.map(x=>Math.abs(x.percent)))
  return <figure className="rate-figure">{rates.map((r,j)=><div className="rate-row" key={j}>
    <span>{r.label}</span>
    <div className={'change-track'+(signed?'':' unsigned')}><i className={r.percent<0?'loss':''}
      style={{width:Math.abs(r.percent)*(signed?50:100)/limit+'%',[r.percent<0?'right':'left']:signed?'50%':0}}/></div>
    <strong>{r.percent}%</strong><Sup ids={r.evidenceIds} report={report} openSource={openSource}/>
  </div>)}</figure>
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
  const [asking,setAsking]=useState<number|null>(null)
  const [source, show] = useState<{index:number;context?:string}>()
  const setSource=(index:number,context?:string)=>show({index,context})
  const points=report.insights??[]
  const minutes=Math.max(1,Math.round((report.brief.length+points.reduce((n,p)=>n+p.title.length+p.fact.length,0))/380))
  const cited=citedSources(report)
  const groups=articleGroups(points)
  const {byParagraph,lead}=checks(report)
  const meeting=meetingLine(report)
  const [date,weekday]=when(report.date,'calendar').split(' · ')
  const refs={report,openSource:setSource}
  const holdings=report.holdings.map(h=>h.name+(h.symbol.startsWith('@')?'':' '+h.symbol)+(h.group==='watch'?'（关注）':'')).join('、')
  return <>
    {goBack && <div className="return-row"><button className="link" onClick={goBack}>返回往期</button>
      <button className="link" onClick={backToToday}>最新一期</button></div>}
    <article className="edition-sheet">
      <div className="ed-grid">
        <div className="ed-meta">
          <span>{date.replace(/^\d{4}年/,'')}</span>
          <span>{weekday} {when(report.createdAt,'time')}</span>
          <span>约 {minutes} 分钟读完</span>
          {!!cited.length&&<span>{cited.length} 份引用</span>}
          <span className="ed-actions">
            <button className="link" aria-haspopup="dialog" onClick={()=>setDiscussion(true)}>晨会记录</button>
            {report.author==='model'&&<a className="link" href={'/api/reports/'+encodeURIComponent(report.id)+'/original'} download>下载原稿</a>}
            <a className="link" href={'/api/reports/'+encodeURIComponent(report.id)+'/export'} download>导出日报</a>
          </span>
        </div>
        <header className="ed-lead">
          {report.mode==='demo'&&<p className="ed-demo">虚构样稿，只演示阅读方式</p>}
          <h1>{report.headline}</h1>
          <p className="ed-brief">{marked(report.brief,lead)}<Sup {...refs} context={report.brief} ids={report.leadEvidenceIds??[]}/></p>
          {groups.length>1&&<nav className="ed-toc" aria-label="本期目录">{groups.map((g,i)=>
            <button key={g.heading} onClick={()=>document.getElementById('chapter-'+i)?.scrollIntoView({block:'start'})}>{g.heading.slice(3)}</button>)}</nav>}
        </header>
        <aside className="ed-note">
          {meeting&&<p className="ed-kai">本期依据 {cited.length} 份材料。{meeting}</p>}
          {!!lead.length&&<p className="ed-kai">待核：{lead.join('、')} 未在原文逐字匹配。</p>}
          {report.originalHeadline&&<p className="ed-kai">标题经编辑调整，原题《{report.originalHeadline}》。</p>}
          <SourceNotes {...refs} context={report.brief} ids={report.leadEvidenceIds??[]}/>
        </aside>
        {groups.map((group,n)=>{
          const label=group.heading.slice(3)
          return <React.Fragment key={group.heading||n}>
            <hr/>
            {!group.items.length&&<>
              <div className="ed-sec" id={'chapter-'+n}>{label}</div>
              <section className="ed-para"><p className="ed-empty">{emptyChapter}</p></section>
              <div/>
            </>}
            {group.items.map((p,i)=>{
              const index=points.indexOf(p)
              const terms=byParagraph.get(index)??[]
              const by=adopted(report,p.messageIds)
              const text=[p.fact,p.reading,p.caveat].filter(Boolean).join('')
              return <React.Fragment key={i}>
                {i===0?<div className="ed-sec" id={'chapter-'+n}>{label}
                  {canAsk&&<button className="link" onClick={()=>setAsking(index)}>追问</button>}</div>:<div/>}
                <section className="ed-para">
                  {p.title&&<h3>{p.title}</h3>}
                  <p>{marked(text,terms)}<Sup {...refs} context={p.fact} ids={p.evidenceIds}/></p>
                  <Rates {...refs} rates={p.rates}/>
                </section>
                <aside className="ed-note">
                  {!!terms.length&&<p className="ed-kai">待核：{terms.join('、')} 未在原文逐字匹配，请点编号对照。</p>}
                  {by&&<p className="ed-kai">{by}</p>}
                  <SourceNotes {...refs} context={p.fact} ids={p.evidenceIds}/>
                </aside>
              </React.Fragment>
            })}
          </React.Fragment>
        })}
        <div className="ed-end">
          {!!cited.length&&<details className="ed-biblio" open>
            <summary>全部引用材料<small>{cited.length} 份，按编号</small></summary>
            <ol>{cited.map(e=>{
              const index=report.evidence.indexOf(e)
              const context=points.find(p=>p.evidenceIds.includes(e.id))?.fact??report.brief
              return <li key={e.id}><button aria-haspopup="dialog" onClick={()=>setSource(index,context)}>
                <b>{index+1}</b><span>{e.title}<small>{host(e)}，{shortDay(e.publishedAt)}</small></span></button></li>
            })}</ol>
          </details>}
          <div className="ed-foot">
            <span>组合：{holdings||'暂无公司'}{report.mode==='demo'&&'。离线样稿未对这些公司开展真实研究'}</span>
            <span><button className="link" onClick={manage}>管理公司</button>
              {schedule&&<button className="link" onClick={manage}>{schedule.enabled?`每天 ${schedule.time} 生成`:'设置日报时间'}</button>}</span>
          </div>
        </div>
      </div>
    </article>
    {asking!==null&&<Question canSearch={canSearch} report={report} openSource={setSource} index={asking} close={()=>setAsking(null)}/>}
    {discussion&&<ResearchProcess report={report} close={()=>setDiscussion(false)}/>}
    {source&&<SourceModal report={report} selected={source.index} context={source.context} close={()=>show(undefined)}/>}
  </>
}
