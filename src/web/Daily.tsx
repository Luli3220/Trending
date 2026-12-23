import React, { useState } from 'react'
import {
  ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, ChevronDown, Clock3, Download, FileText,
  Layers3, MessageCircleMore, NotebookPen, TriangleAlert,
} from 'lucide-react'
import type { Message, Report } from '../contracts.ts'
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

export function Daily({ report, manage, goBack, backToToday }: {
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
        <div className="edition"><span>持仓日报</span><span>{when(report.date, 'calendar')}</span></div>
        <h1>{report.headline}</h1>
        <p>{report.brief}</p>
        <div className="hero-bottom">
          <span><Clock3 size={14}/>{when(report.createdAt, 'time')} 生成</span>
          <span>{engine}</span>
          {report.mode === 'demo' && <span>模拟数据</span>}
          <a href={'/api/reports/' + encodeURIComponent(report.id) + '/export'} download><Download size={14}/>导出日报</a>
        </div>
      </div>
    </article>
    {!!report.warnings.length && <details className="warning">
      <summary><TriangleAlert size={16}/>本期有 {report.warnings.length} 项提示 <ChevronDown size={15}/></summary>
      {report.warnings.map((t,i) => <p key={i}>{t}</p>)}
    </details>}
    <div className="reading-grid">
      <div className="reading-main">
        <Perspectives report={report} openSource={setSource} />
        {report.watch.length > 0 && <section className="sheet watch-list">
          <h2><NotebookPen size={19}/>后续关注</h2>
          <ol>{report.watch.map((w,i) => <li key={i}><span>{String(i+1).padStart(2,'0')}</span>{w}</li>)}</ol>
        </section>}
      </div>
      <aside className="reading-aside">
        <section className="review">
          <div className="section-head">
            <h2><MessageCircleMore size={20}/>研究过程</h2>
            <span>{report.messages.length} 条发言</span>
          </div>
          <div className="participants">
            <div>{members.map(role => <RoleIcon role={role} key={role} small/>)}</div>
            <span>{report.sections.length} 位专家{members.includes('search') ? '与情报研究员' : '参与'}</span>
          </div>
          <button disabled={!report.messages.length} onClick={() => setDiscussion(true)}>查看讨论回放 <ArrowRight size={17}/></button>
        </section>
        {report.usage && <details className="sheet usage">
          <summary>本期用量　{report.usage.estimate===null?'费用未知':'约 ¥'+report.usage.estimate.toFixed(4)}<ChevronDown size={15}/></summary>
          <p>模型 {report.usage.modelCalls} 次，联网补查 {report.usage.searchCalls} 次。已返回的用量为输入 {report.usage.input}、输出 {report.usage.output} tokens，其中缓存命中 {report.usage.cached}。</p>
          <small>按旧版预算单价估算，实际费用以服务商账单为准。</small>
        </details>}
        <section className="sheet report-stocks">
          <div className="section-head">
            <h2><Layers3 size={18}/>本期持仓</h2>
            <button className="link" onClick={manage}>管理 <ArrowRight size={14}/></button>
          </div>
          <ul>{report.holdings.map(h => <li key={h.symbol}>
            {report.searches?.some(s=>s.issuer===h.issuerId)?
              <a className="link" title="查看本期检索快照" href={'#search/'+report.searches.find(s=>s.issuer===h.issuerId)!.id}>{h.name} ↗</a>:
              <strong>{h.name}</strong>}<span>{h.symbol}</span>
          </li>)}</ul>
        </section>
        <section className="sheet report-sources">
          <div className="section-head">
            <h2><FileText size={18}/>本期资料</h2><small>{report.evidence.length} 条</small>
          </div>
          {report.evidence.slice(0,3).map((e,i) => <button key={e.id} onClick={() => setSource(i)}>
            <span className="index">{i+1}</span><span>{e.title}</span>
          </button>)}
          {report.evidence.length ? <button className="link" onClick={() => setSource(-1)}>查看全部资料 <ArrowRight size={14}/></button> :
            <p className="muted note">暂无可核对的资料。</p>}
        </section>
      </aside>
    </div>
    {discussion && <Discussion report={report} openSource={setSource} close={() => setDiscussion(false)}/>}
    {source !== null && <EvidenceDrawer report={report} selected={source} close={() => setSource(null)}/>}
  </>
}
