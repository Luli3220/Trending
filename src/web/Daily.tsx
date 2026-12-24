import React, { useState } from 'react'
import {
  ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, ChevronDown, Clock3, Download, FileText,
  CalendarClock, Settings2, FileSearch, Layers3, MessageCircleMore, NotebookPen, TriangleAlert,
} from 'lucide-react'
import type { Evidence, Message, Report, ReportSection, SearchLog } from '../contracts.ts'
import { Coast } from './Illustration.tsx'
import { actionNames, kindNames, Modal, RoleIcon, roles, when } from './Shared.tsx'

interface References {
  report: Report
  openSource: (index: number) => void
}

// 摘要如果已经是原文首句，展开时只补充后文。保留给其他专家的全文不变。
function additionalText(item: { summary: string; full: string }) {
  return item.full.startsWith(item.summary) ? item.full.slice(item.summary.length).trimStart() : item.full
}

function evidenceLabel(e: Report['evidence'][number]) {
  if (e.body) return { pdf:'公告正文', policy:'政策正文', post:'股吧主题帖' }[e.body.kind]
  if (e.mode==='live' && (e.kind==='policy'||e.kind==='filing')) return '仅索引'
  if (e.kind==='community' && e.mode==='live') return '人气排名'
  return kindNames[e.kind]
}

function Citations({ ids, report, openSource }: References & { ids: string[] }) {
  const list = [...new Set(ids)].map(id => report.evidence.findIndex(e => e.id === id)).filter(i => i >= 0)
  if (!list.length) return null
  return <span className="citations">
    <span>引用</span>
    {list.map(n =>
      <button key={n} title={report.evidence[n].title} aria-label={`引用 ${n + 1}，${report.evidence[n].title}`} onClick={() => openSource(n)}>{n + 1}</button>)}
  </span>
}

function EvidenceDrawer({ report, selected, close }: {
  report: Report; selected: number; close: () => void
}) {
  const [active, setActive] = useState<number | null>(selected >= 0 ? selected : null)
  const item = active == null ? null : report.evidence[active]
  return <Modal title={item ? '引用详情' : '本期资料'} close={close} drawer>
    {item && active !== null ?
      <div className="source-detail">
        <button className="link" onClick={() => setActive(null)}><ArrowLeft size={15}/>所有资料</button>
        <div className="source-kind">[{active + 1}]　{evidenceLabel(item)} · {item.source}</div>
        <h3>{item.title}</h3>
        <div className="meta">
          {item.mode === 'demo' && <span className="sample">模拟资料</span>}
          <span>{item.publishedAt ? when(item.publishedAt, 'calendar')+' '+when(item.publishedAt, 'time')+' 北京时间' : '发布时间未知'}</span>
        </div>
        <p className="source-text">{item.text || '暂无正文，仅供线索参考。'}</p>
        {item.body && <details className="original" key={item.id}>
          <summary>查看已提取正文 · {item.body.text.length.toLocaleString('zh-CN')} 字符 <ChevronDown size={16}/></summary>
          <p className="locator">{item.body.locator}{item.body.originalLength>item.body.text.length?' · 内容已截断':''}</p>
          <p className="document-text">{item.body.text}</p>
        </details>}
        <dl className="fields">
          <div><dt>关联范围</dt><dd>{item.symbols.length ? item.symbols.join('、') : '公共行业资料'}</dd></div>
          <div><dt>资料采集</dt><dd>{when(item.fetchedAt)} 北京时间</dd></div>
        </dl>
        {item.mode === 'live' && item.url && /^https?:\/\//i.test(item.url)
          ? <a className="primary" href={item.url} target="_blank" rel="noreferrer">在来源网站查看 <ArrowUpRight size={16}/></a>
          : <p className="muted note">{item.mode === 'demo' ? '演示资料用于回放，不代表真实事件。' : '此条记录暂无可访问的原文链接。'}</p>}
      </div> :
      <div>{report.evidence.map((e,i)=>
        <button className="ev-line" key={e.id} onClick={() => setActive(i)}>
          <span className="index">{i + 1}</span>
          <span><strong>{e.title}</strong><small>{evidenceLabel(e)} · {e.source}　{when(e.publishedAt)}</small></span>
          <ArrowRight size={15}/>
        </button>)}
        {!report.evidence.length && <p className="muted">这期没有可核对的资料。</p>}
      </div>}
  </Modal>
}

function ChatBubble({ msg, report, openSource }: References & { msg: Message }) {
  const [open, setOpen] = useState(false)
  const speaker = roles[msg.role].label + (msg.role === 'search' ? '' : '专家')
  const extra = additionalText(msg)
  const action = msg.role === 'search' ? '调查反馈' : msg.action && actionNames[msg.action]
  return <article className={'message ' + msg.role}>
    <RoleIcon role={msg.role}/>
    <div className="message-text">
      <div className="speaker"><strong>{speaker}</strong>
        {action && <span className="action-label">{action}</span>}
        {msg.usedRules && <small>规则回退</small>}
        {msg.target && <span className="target">→ {roles[msg.target].label}</span>}
      </div>
      {extra ? <button className="bubble" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>{msg.summary}</span>
        {open && <span className="full-text">{msg.query && <b>检索词　{msg.query}{'\n\n'}</b>}{extra}</span>}
        <small>{open ? '收起' : '完整发言'}<ChevronDown size={14} className={open ? 'rotate' : ''}/></small>
      </button> : <p className="bubble">{msg.summary}</p>}
      <Citations ids={msg.evidenceIds} report={report} openSource={openSource} />
    </div>
  </article>
}

function Discussion({ report, openSource, close }: References & { close: () => void }) {
  const [stage, setStage] = useState<'all' | Message['stage']>('all')
  const groups = [
    { id: 'independent', label: '独立研究' },
    { id: 'discussion', label: '交叉讨论' },
  ] as const
  return <Modal title="专家讨论回放" close={close} drawer>
    <div className="chat-filter">
      <div className="segmented">
        {([{ id: 'all', label: '全部' }, ...groups] as const).map(g =>
          <button key={g.id} aria-pressed={stage === g.id} onClick={() => setStage(g.id)}>{g.label}</button>)}
      </div>
      <small>{report.messages.filter(m => stage === 'all' || m.stage === stage).length} 条发言</small>
    </div>
    {groups.filter(g => stage === 'all' || stage === g.id).map(g => {
      const list = report.messages.filter(m => m.stage === g.id)
      return <section key={g.id}>
        <h3 className="stage-label">{g.label}</h3>
        {list.map(m => <ChatBubble key={m.id} msg={m} report={report} openSource={openSource}/>)}
        {!list.length && <p className="muted note">本期没有这个阶段的发言。</p>}
      </section>
    })}
    <div className="chat-end">本期讨论结束</div>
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

function Question({report,index:initial,close,canSearch}:References&{index:number;close:()=>void;canSearch?:boolean}){
  const [index,setIndex]=useState(initial)
  const point=report.insights![index]
  const suggested=/政策|补贴/.test(point.fact)?'macro':/股价|行情/.test(point.fact)?'market':'fundamental'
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
    {ref!==null&&<EvidenceDrawer report={context} selected={ref} close={()=>setRef(null)}/>}
  </Modal>
}

function ResearchStory({report,openSource,canAsk,canSearch}:References&{canAsk?:boolean;canSearch?:boolean}){
  const [asking,setAsking]=useState<number|null>(null)
  const points=report.insights??[]
  const bridges=report.bridges??[]
  if(!points.length&&!bridges.length)return null
  const chart=(b:typeof bridges[number])=>{
    const max=Math.max(1,...b.rows.map(x=>Math.abs(x.delta)))
    const company=report.holdings.find(h=>report.evidence.find(e=>e.id===b.id)?.symbols.includes(h.symbol))
    return <div className="bridge" key={b.id}>
      <div className="section-head"><h3>{company?.name} · {b.period}销量拆解</h3>
        <Citations ids={[b.id]} report={report} openSource={openSource}/></div>
      <div className="metric-line">
        <span>单月同比 <b>{b.yoy>0?'+':''}{b.yoy}%</b></span>
        <span>年内累计同比 <b>{b.cumulative>0?'+':''}{b.cumulative}%</b></span>
        <small>单位 · 辆</small>
      </div>
      <table><thead><tr><th>车型</th><th>上年同月</th><th>本月</th><th>同比增减</th><th aria-label="同比增减图"/></tr></thead>
        <tbody>{b.rows.map(x=><tr key={x.label}>
          <td>{x.label}</td><td>{x.prior.toLocaleString('zh-CN')}</td><td>{x.current.toLocaleString('zh-CN')}</td>
          <td className={x.delta<0?'negative':'positive'}>{x.delta>0?'+':''}{x.delta.toLocaleString('zh-CN')}</td>
          <td><div className="change-track"><i style={{width:Math.abs(x.delta)*50/max+'%', [x.delta<0?'right':'left']:'50%'}} className={x.delta<0?'loss':''}/></div></td>
        </tr>)}</tbody>
      </table>
      <small>按产销快报的销量列复算。同比增减为本月减去上年同月，数据以最终披露为准。</small>
    </div>
  }
  return <section className="sheet storybook">
    <div className="section-head"><h2><BookOpen size={19}/>本期解读</h2>
      {canAsk&&!!points.length&&<button className="link" onClick={()=>setAsking(0)}><MessageCircleMore size={15}/>追问分析师</button>}
    </div>
    {report.leadEvidenceIds?.length?<div className="section-tools"><small>导语依据</small><Citations ids={report.leadEvidenceIds} report={report} openSource={openSource}/></div>:null}
    <article className="story-prose">
      {points.map((p,i)=><p key={i}>{[p.fact,p.reading,p.caveat].filter(Boolean).join('')}<Citations ids={p.evidenceIds} report={report} openSource={openSource}/></p>)}
    </article>
    {asking!==null&&<Question canSearch={canSearch} report={report} openSource={openSource} index={asking} close={()=>setAsking(null)}/>}
    {bridges.map(chart)}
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
  const [source, setSource] = useState<number | null>(null)
  const engine = { rules: '规则分析', llm: '模型分析', mixed: '混合分析' }[report.engine]
  const members = [...new Set(report.messages.map(m => m.role))]
  return <>
    {goBack && <div className="return-row"><button className="link" onClick={goBack}><ArrowLeft size={16}/>返回历史日报</button>
      <button className="link" onClick={backToToday}>最新一期<ArrowRight size={16}/></button></div>}
    <article className="report-hero">
      <Coast/>
      <div className="hero-copy">
        <div className="edition"><span>{when(report.createdAt,"time")<"10:00"?"持仓早报":"持仓日报"}</span><span>{when(report.date, 'calendar')}</span></div>
        <h1>{report.headline}</h1>
        <p>{report.brief}</p>
        <div className="hero-bottom">
          <span><Clock3 size={14}/>{when(report.createdAt, 'time')} 生成</span>
          <span>{report.holdings.length} 只持仓 · {report.originalHeadline?'编辑改题 · 模型正文':report.author==='model'?'模型原稿':engine}</span>
          {!!report.usage?.thinkingConfirmed&&<span>深度思考已验证</span>}
          {report.mode === 'demo' && <span>模拟数据</span>}
          {report.author==='model'&&<a href={'/api/reports/'+encodeURIComponent(report.id)+'/original'} download><FileText size={14}/>下载原稿</a>}
          <a href={'/api/reports/' + encodeURIComponent(report.id) + '/export'} download><Download size={14}/>导出日报</a>
        </div>
      </div>
    </article>
    <div className="reading-grid">
      <div className="reading-main">
        <ResearchStory canSearch={canSearch} canAsk={canAsk} report={report} openSource={setSource} />
        {report.watch.length>0&&<details className="analyst-fold">
          <summary><NotebookPen size={18}/>下期跟踪的问题<ChevronDown size={16}/></summary>
          <section className="sheet">{report.watch.map((w,i)=><p key={i}>{w}</p>)}</section>
        </details>}
        <details className="analyst-fold" open={!report.insights?.length}>
          <summary><Layers3 size={18}/>展开分析师附注与引用<ChevronDown size={16}/></summary>
          <Perspectives report={report} openSource={setSource}/>
        </details>
      </div>
      <aside className="reading-aside">
        <section className="sheet shortcuts">
          <div className="section-head"><h2><Settings2 size={18}/>我的日报</h2><button className="link" onClick={manage}>管理持仓 <ArrowRight size={14}/></button></div>
          <p>添加持仓后，望潮会汇总公告、政策与市场讨论，生成一份带原文的研究报告。</p>
          <div className="holding-list">{report.holdings.map(h=>{
            const run=report.searches?.find(s=>s.issuer===h.issuerId)
            return <a key={h.symbol} href={run?'#search/'+run.id:'#search'}>
              <strong>{h.name}</strong><small>{h.symbol}</small><span>查档案 <ArrowUpRight size={14}/></span></a>
          })}</div>
          {schedule&&<button className="scheduleJump" onClick={manage}><CalendarClock size={16}/>{schedule.enabled?'每天 '+schedule.time+' 生成':'设置早报时间'}<ArrowRight size={14}/></button>}
        </section>
        <section className="sheet coverage">
          <h2><FileSearch size={18}/>报告依据</h2>
          <button className="source-total" onClick={()=>setSource(-1)}>查看全部 {report.evidence.length} 份材料 <ArrowRight size={15}/></button>
          <div className="breakdown">{(['filing','policy','community','news','quote','industry'] as const).map(k=>{
            const n=report.evidence.filter(e=>e.kind===k).length
            return n?<span key={k}>{kindNames[k]} {n}</span>:null
          })}</div>
          {!!report.warnings.length && <details className="coverage-notes">
            <summary><TriangleAlert size={15}/>数据缺口与复核提示 · {report.warnings.length} <ChevronDown size={14}/></summary>
            {report.warnings.map((t,i)=><p key={i}>{t}</p>)}
          </details>}
        </section>
        <section className="review">
          <div className="section-head">
            <h2><MessageCircleMore size={20}/>专家如何得出结论</h2>
            <span>{report.messages.length} 条发言</span>
          </div>
          <div className="participants">
            <div>{members.map(role => <RoleIcon role={role} key={role} small/>)}</div>
            <span>{report.sections.length} 位专家{members.includes('search') ? '与情报研究员' : '参与'}</span>
          </div>
          <button disabled={!report.messages.length} onClick={() => setDiscussion(true)}>查看讨论回放 <ArrowRight size={17}/></button>
        </section>
        {!!report.researchLog?.length&&<details className="sheet usage">
          <summary>专家检索记录 · {report.researchLog.length}<ChevronDown size={15}/></summary>
          {report.researchLog.map((log,i)=><div className="search-audit" key={i}>
            <strong>{roles[log.role].label}</strong>
            <p>{log.purpose}</p>{log.query&&<p>检索词　{log.query}</p>}<small>{log.status}</small>
            <Citations ids={log.ids} report={report} openSource={setSource}/>
          </div>)}
        </details>}
        {report.usage && <details className="sheet usage">
          <summary>本期用量　{report.usage.estimate===null?'费用未知':'约 ¥'+report.usage.estimate.toFixed(4)}<ChevronDown size={15}/></summary>
          <p>模型 {report.usage.modelCalls} 次，联网补查 {report.usage.searchCalls} 次。已返回的用量为输入 {report.usage.input}、输出 {report.usage.output} tokens，其中缓存命中 {report.usage.cached}。</p>
          {!!report.usage.thinkingCalls&&<p>思考模式请求 {report.usage.thinkingCalls} 次，确认返回推理的调用 {report.usage.thinkingConfirmed??0} 次。{report.usage.reasoningTokens!=null?'其中推理 '+report.usage.reasoningTokens+' tokens，已包含在输出内。':'接口未单列推理用量。'}</p>}
          <small>按旧版预算单价估算，实际费用以服务商账单为准。</small>
        </details>}
      </aside>
    </div>
    {discussion && <Discussion report={report} openSource={setSource} close={() => setDiscussion(false)}/>}
    {source !== null && <EvidenceDrawer report={report} selected={source} close={() => setSource(null)}/>}
  </>
}
